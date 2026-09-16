import assert from 'node:assert/strict';
import test from 'node:test';
import { identifyFile } from '../../desktop/electron/import/file-kind.ts';

function handle(bytes) { return { async read(target, offset, length, position) { const size = Math.min(length, bytes.length - position); bytes.copy(target, offset, position, position + size); return { bytesRead: size }; } }; }
function zip(extra = {}) {
  const locals = []; const central = []; let offset = 0;
  for (const [index, original] of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml'].entries()) {
    const name = Buffer.from(index === 2 ? extra.name ?? original : original);
    const data = Buffer.from('<xml/>'); const flags = index === 2 ? extra.flags ?? 0 : 0;
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt16LE(flags, 6);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
    const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50); cd.writeUInt16LE(flags, 8); cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(index === 2 ? extra.expanded ?? data.length : data.length, 24); cd.writeUInt16LE(name.length, 28);
    cd.writeUInt32LE(index === 2 ? extra.attrs ?? 0 : 0, 38); cd.writeUInt32LE(offset, 42);
    if (extra.localMismatch && index === 2) local.writeUInt16LE(8, 8);
    locals.push(local, name, data); central.push(cd, name); offset += local.length + name.length + data.length;
  }
  const directory = Buffer.concat(central); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(3, 8); end.writeUInt16LE(3, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
test('recognizes supported container signatures without extracting or executing document contents', async () => {
  for (const [extension, data, expected] of [['.docx', zip(), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'], ['.pdf', Buffer.from('%PDF-1.7\nsynthetic\n%%EOF'), 'application/pdf'], ['.html', Buffer.from('<!doctype html><html>合成</html>'), 'text/html']]) {
    assert.equal(await identifyFile(handle(data), extension, data.length), expected);
  }
});
test('DOCX signature checks reject traversal, links, encryption, expansion bombs and mismatched headers', async () => {
  for (const options of [{ name: '../escape' }, { name: 'C:/escape' }, { name: 'word\\document.xml' }, { attrs: (0o120777 * 65536) >>> 0 }, { flags: 1 }, { expanded: 100000 }, { localMismatch: true }, { name: 'word/vbaProject.bin' }]) {
    const data = zip(options); await assert.rejects(identifyFile(handle(data), '.docx', data.length), { code: 'IMPORT_TYPE' });
  }
});
