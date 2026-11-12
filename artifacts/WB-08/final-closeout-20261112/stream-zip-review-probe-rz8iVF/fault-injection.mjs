import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';
import { crc32, inflateRawSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fs.mkdtempSync(join(dirname(fileURLToPath(import.meta.url)), 'fault-run-'));
const originalOpen = fsp.open, originalRead = fs.createReadStream;
const { writeStreamZip } = await import(pathToFileURL(resolve('tools/portable/stream-zip.mjs')));
const metadata = (data) => ({ name: 'synthetic.bin', data, bytes: data.length,
  crc: crc32(data), sha256: createHash('sha256').update(data).digest('hex') });
const results = [];
let mode, count, closed, syncCalled, active, maximumActive, readBytes, payloadWritten, maximumAhead;
fsp.open = async (...args) => {
  const file = await originalOpen(...args);
  return {
    async write(buffer, offset, length, position) {
      count++; active++; maximumActive = Math.max(maximumActive, active);
      try {
        if (mode === 'write-error' && count === 3) throw Error('INJECTED_WRITE_FAILURE');
        if (mode === 'zero-write' && count === 3) return { bytesWritten: 0 };
        if (mode === 'slow-write') await new Promise((done) => setTimeout(done, 5));
        const written = await file.write(buffer, offset, mode === 'short-write' ? Math.min(7, length) : length, position);
        if (mode === 'slow-write' && count > 2) payloadWritten += written.bytesWritten;
        return written;
      } finally { active--; }
    },
    async sync() { syncCalled++; if (mode === 'sync-error') throw Error('INJECTED_SYNC_FAILURE'); await file.sync(); },
    async close() { closed++; await file.close(); if (mode === 'close-error') throw Error('INJECTED_CLOSE_FAILURE'); },
  };
};
fs.createReadStream = (...args) => {
  const source = originalRead(...args);
  source.on('data', (chunk) => {
    readBytes += chunk.length;
    maximumAhead = Math.max(maximumAhead, readBytes - payloadWritten);
    if (mode === 'read-error' && readBytes >= 128 * 1024) source.destroy(Error('INJECTED_READ_FAILURE'));
  });
  return source;
};
syncBuiltinESMExports();

try {
  for (const nextMode of ['short-write', 'write-error', 'zero-write', 'read-error', 'slow-write', 'sync-error', 'close-error']) {
    mode = nextMode; count = closed = syncCalled = active = maximumActive = readBytes = payloadWritten = maximumAhead = 0;
    const data = mode === 'short-write' ? Buffer.from('short write verification') : randomBytes(2 * 1024 * 1024);
    const entry = metadata(data), source = join(root, mode + '.source');
    if (mode === 'read-error' || mode === 'slow-write') {
      fs.writeFileSync(source, data); entry.source = source; delete entry.data;
    }
    const output = join(root, mode + '.zip');
    let result, failure;
    try { result = await writeStreamZip({ output, entries: [entry] }); }
    catch (error) { failure = error.message; }
    const raw = fs.readFileSync(output);
    const hasEOCD = raw.length >= 22 && raw.readUInt32LE(raw.length - 22) === 0x06054b50;
    if (mode === 'short-write' || mode === 'slow-write') {
      assert.ok(result && !failure);
      assert.ok(hasEOCD);
      const nameLength = raw.readUInt16LE(26), compressed = raw.readUInt32LE(18);
      assert.deepEqual(inflateRawSync(raw.subarray(30 + nameLength, 30 + nameLength + compressed)), data);
      assert.equal(raw.readUInt32LE(14), crc32(data));
    } else {
      assert.ok(!result && failure, mode + ' must reject');
      if (mode !== 'sync-error' && mode !== 'close-error') assert.equal(hasEOCD, false);
    }
    assert.equal(closed, 1);
    assert.equal(maximumActive, 1);
    if (mode === 'slow-write') assert.ok(maximumAhead < 1024 * 1024, 'source must stop under slow writes');
    if (entry.source) assert.deepEqual(fs.readFileSync(source), data);
    results.push({ mode, status: failure ? 'rejected' : 'success', failure, outputBytes: raw.length,
      hasEOCD, writeCalls: count, closed, syncCalled, maximumActiveWrites: maximumActive,
      sourceBytes: readBytes, maximumReadAhead: maximumAhead });
  }
} finally {
  fsp.open = originalOpen; fs.createReadStream = originalRead; syncBuiltinESMExports();
}
fs.writeFileSync(join(root, 'results.json'), JSON.stringify({ root, results }, null, 2));
console.log(JSON.stringify({ root, results }, null, 2));
