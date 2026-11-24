import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { crc32 } from 'node:zlib';
import * as zipReader from '../../tools/portable/zip-read.mjs';

const { readCentralDirectory, readEntry } = zipReader;

const writerUrl = new URL('../../tools/portable/stream-zip.mjs', import.meta.url);
const loadWriter = async () => (await import(writerUrl.href)).writeStreamZip;
const sha = (data) => createHash('sha256').update(data).digest('hex');
const metadata = (name, data) => ({ name, data, bytes: data.length, crc: crc32(data), sha256: sha(data) });
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'wb08-stream-zip-'));
  t.after(() => {
    assert.ok(root.startsWith(join(tmpdir(), 'wb08-stream-zip-')));
    rmSync(root, { recursive: true, force: true });
  });
  return root;
}

const pin = path => { const raw = readFileSync(path); return { bytes: raw.length, sha256: sha(raw) }; };

test('streams stored and deflated members and buffers only explicitly bounded metadata', async t => {
  const output = join(fixture(t), 'stream.zip');
  const expected = metadata('目录/清单.json', Buffer.from('{"sample":"多字节"}'.repeat(12000)));
  await (await loadWriter())({ output, entries: [expected, metadata('empty', Buffer.alloc(0))] });
  await zipReader.withPinnedZip(output, pin(output), async zip => {
    assert.equal(zip.entries.length, 2);
    const result = await zip.read(expected.name, expected);
    assert.deepEqual([result.bytes, result.crc, result.sha256], [expected.bytes, expected.crc, expected.sha256]);
    assert.equal(Object.hasOwn(result, 'data'), false);
    await assert.rejects(zip.read(expected.name, { bufferLimit: 8 }), /buffer limit/u);
    assert.deepEqual((await zip.read(expected.name, { bufferLimit: expected.bytes })).data, expected.data);
    assert.equal((await zip.read('empty')).bytes, 0);
    await assert.rejects(zip.read(expected.name, { sha256: 'a'.repeat(64) }), /member SHA-256/u);
    await assert.rejects(zip.read(expected.name, { bytes: expected.bytes - 1 }), /member length/u);
  });
  const { writeArchive, measureBuffer } = await import('../../tools/portable/zip-write.mjs');
  const stored = join(fixture(t), 'stored.zip');
  await writeArchive(stored, [{ name: expected.name, ...measureBuffer(expected.data, 'store'), stored: expected.data }]);
  await zipReader.withPinnedZip(stored, pin(stored), async zip => {
    const result = await zip.read(expected.name, expected);
    assert.deepEqual([result.method, result.bytes, result.crc, result.sha256], [0, expected.bytes, expected.crc, expected.sha256]);
  });
});

test('streaming ZIP validation rejects overruns, truncation, header mismatches and CRC corruption', async t => {
  const output = join(fixture(t), 'mutations.zip');
  await (await loadWriter())({ output, entries: [metadata('payload', Buffer.from('synthetic payload'.repeat(12000)))] });
  const original = readFileSync(output);
  const central = original.readUInt32LE(original.length - 6);
  for (const [modify, error] of [
    [b => b.writeUInt32LE(1, central + 24), /output exceeds/u],
    [b => b.writeUInt32LE(1, central + 16), /CRC-32/u],
    [b => b.writeUInt32LE(b.readUInt32LE(central + 24) + 1, central + 24), /decoded length/u],
    [b => b.writeUInt32LE(5, central + 20), /unexpected end/u],
    [b => b.writeUInt32LE(0x7fffffff, central + 20), /truncated member/u],
    [b => b.writeUInt16LE(0, 8), /local compression method/u],
    [b => b.write('X', 30), /local member name/u],
  ]) {
    const bytes = Buffer.from(original);
    modify(bytes);
    writeFileSync(output, bytes);
    await assert.rejects(zipReader.withPinnedZip(output, pin(output), zip => zip.read('payload')), error);
  }
});

test('local and central ZIP names must match byte for byte even for legacy non-UTF8 archives', async t => {
  const output = join(fixture(t), 'legacy.zip');
  await (await loadWriter())({ output, entries: [metadata('name', Buffer.from('legacy payload'))] });
  const bytes = readFileSync(output);
  const central = bytes.readUInt32LE(bytes.length - 6);
  bytes[30] = bytes[central + 46] = 0xa1;
  writeFileSync(output, bytes);
  assert.equal(readEntry(output, '\ufffdame').data.toString(), 'legacy payload');
  bytes[30] = 0xa2;
  writeFileSync(output, bytes);
  assert.throws(() => readEntry(output, '\ufffdame'), /local member name/u);
});

test('pinned ZIP verification checks the archive SHA before and after member reads', async t => {
  const output = join(fixture(t), 'archive.zip');
  await (await loadWriter())({ output, entries: [metadata('file', Buffer.from('contents'))] });
  const expected = pin(output);
  await assert.rejects(zipReader.withPinnedZip(output, { ...expected, sha256: '0'.repeat(64) }, () => {
    assert.fail('must not read members of an unpinned archive');
  }), /archive SHA-256 mismatch before/u);
  await assert.rejects(zipReader.withPinnedZip(output, expected, async zip => {
    await zip.read('file');
    const raw = readFileSync(output);
    raw[10] ^= 1;
    writeFileSync(output, raw);
  }), /archive SHA-256 mismatch after/u);
});

test('streams a 192 MiB deflated member with bounded allocations and peak RSS', async t => {
  const root = fixture(t), source = join(root, 'large.txt'), output = join(root, 'large.zip');
  const block = Buffer.alloc(64 * 1024, 0x34);
  const bytes = 192 * 1024 * 1024;
  const hash = createHash('sha256');
  let crc = 0;
  const fd = openSync(source, 'wx');
  try {
    for (let offset = 0; offset < bytes; offset += block.length) {
      writeSync(fd, block);
      hash.update(block);
      crc = crc32(block, crc);
    }
  } finally { closeSync(fd); }
  const entry = { name: 'large.txt', source, bytes, crc, sha256: hash.digest('hex') };
  await (await loadWriter())({ output, entries: [entry] });
  const program = `
    import { withPinnedZip } from ${JSON.stringify(new URL('../../tools/portable/zip-read.mjs', import.meta.url).href)};
    const limit = 2 * 1024 * 1024;
    for (const key of ['alloc', 'allocUnsafe', 'allocUnsafeSlow']) {
      const original = Buffer[key];
      Buffer[key] = function(size, ...args) {
        if (size > limit) throw Error('UNBOUNDED_ALLOCATION ' + size);
        return original.call(this, size, ...args);
      };
    }
    const initialRss = process.resourceUsage().maxRSS;
    const result = await withPinnedZip(${JSON.stringify(output)}, ${JSON.stringify(pin(output))}, zip =>
      zip.read('large.txt', ${JSON.stringify({ bytes, sha256: entry.sha256 })}));
    console.log(JSON.stringify({ result, peakGrowthKiB: process.resourceUsage().maxRSS - initialRss }));
  `;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', program], { encoding: 'utf8', timeout: 30000 });
  assert.equal(child.status, 0, child.stderr || child.error?.message);
  const measured = JSON.parse(child.stdout);
  assert.deepEqual(measured.result, { name: entry.name, method: 8, bytes, crc, sha256: entry.sha256 });
  assert.ok(measured.peakGrowthKiB < 96 * 1024, `peak RSS rose by ${measured.peakGrowthKiB} KiB`);
  console.log(`ZIP reader verified ${bytes} bytes, peak RSS growth ${measured.peakGrowthKiB} KiB`);
});

test('writes sorted UTF8, empty and file entries readable by independent ZIP reader', async (t) => {
  const writeStreamZip = await loadWriter();
  const root = fixture(t), source = join(root, 'source.txt'), output = join(root, 'archive.zip');
  const data = Buffer.from('文件内容\r\n123456789');
  writeFileSync(source, data);
  const before = statSync(source);
  const file = { ...metadata('软件/普通.txt', data), source };
  delete file.data;
  const inputs = [file, metadata('empty', Buffer.alloc(0)), metadata('A.txt', Buffer.from('123456789'))];
  const result = await writeStreamZip({ output, entries: inputs });
  assert.deepEqual(result.entries.map((e) => e.name), ['A.txt', 'empty', '软件/普通.txt']);
  assert.equal(result.entryCount, 3);
  assert.equal(result.bytes, statSync(output).size);
  assert.equal(result.uncompressedBytes, 9 + data.length);
  const central = readCentralDirectory(output);
  assert.equal(central.length, 3);
  const raw = readFileSync(output);
  for (const entry of central) {
    const roundtrip = readEntry(output, entry.name);
    const expected = inputs.find((candidate) => candidate.name === entry.name);
    assert.equal(roundtrip.sha256, expected.sha256);
    assert.ok(roundtrip.crcAgrees && roundtrip.sizeAgrees);
    assert.equal(entry.utf8Flag, true);
    assert.equal(entry.externalAttributes, 0x20);
    assert.equal(entry.method, 8);
    assert.equal(raw.readUInt32LE(entry.localOffset + 14), entry.crc, 'local CRC is patched');
    assert.equal(raw.readUInt32LE(entry.localOffset + 18), entry.compressedBytes);
    assert.equal(raw.readUInt32LE(entry.localOffset + 22), entry.bytes);
    assert.equal(raw.readUInt16LE(entry.localOffset + 10), 0);
    assert.equal(raw.readUInt16LE(entry.localOffset + 12), 0x21);
  }
  assert.equal(statSync(source).mtimeMs, before.mtimeMs);
  assert.equal(sha(readFileSync(source)), sha(data));
});

test('is deterministic across entry order and source mtime, including empty archive', async (t) => {
  const writeStreamZip = await loadWriter();
  const root = fixture(t), first = join(root, 'first.zip'), second = join(root, 'second.zip');
  const source = join(root, 'source'), data = Buffer.from('abc'.repeat(3000));
  writeFileSync(source, data);
  const input = { ...metadata('z', data), source };
  delete input.data;
  const inputs = [input, metadata('a', Buffer.alloc(0))];
  await writeStreamZip({ output: first, entries: inputs });
  utimesSync(source, new Date(0), new Date('2001-01-01T00:00:00Z'));
  await writeStreamZip({ output: second, entries: [...inputs].reverse() });
  assert.deepEqual(readFileSync(first), readFileSync(second));
  const empty = join(root, 'empty.zip');
  const result = await writeStreamZip({ output: empty, entries: [] });
  assert.equal(result.bytes, 22);
  assert.deepEqual(readCentralDirectory(empty), []);
});

test('rejects unsafe paths, extraction aliases and case insensitive duplicate names before creating output', async (t) => {
  const writeStreamZip = await loadWriter();
  const root = fixture(t);
  const names = ['../escape', '/absolute', 'C:/drive', 'a\\b', 'a/../b', 'a//b', './a', 'a/', 'a\0b', 'a:b', 'a. ', 'a./b', 'CON.txt'];
  for (const [index, name] of names.entries()) {
    const output = join(root, `${index}.zip`);
    await assert.rejects(writeStreamZip({ output, entries: [metadata(name, Buffer.alloc(0))] }), /ZIP_NAME/);
    assert.equal(existsSync(output), false);
  }
  for (const names of [['A.txt', 'a.TXT'], ['a', 'a/b'], ['Σ.txt', 'ς.txt']]) {
    const output = join(root, `duplicate-${names.length}-${names[0]}.zip`);
    await assert.rejects(writeStreamZip({ output, entries: names.map((name) => metadata(name, Buffer.alloc(0))) }), /ZIP_NAME/);
    assert.equal(existsSync(output), false);
  }
});

test('requires exactly one payload source and well formed measured metadata', async (t) => {
  const writeStreamZip = await loadWriter();
  const root = fixture(t), valid = metadata('a', Buffer.from('123456789'));
  const invalid = [
    { ...valid, data: undefined }, { ...valid, source: join(root, 'source') },
    { ...valid, data: 'text' }, { ...valid, bytes: -1 }, { ...valid, bytes: 0.5 },
    { ...valid, crc: -1 }, { ...valid, crc: 0x100000000 }, { ...valid, sha256: 'x'.repeat(64) },
  ];
  for (const [index, entry] of invalid.entries()) {
    const output = join(root, `invalid-${index}.zip`);
    await assert.rejects(writeStreamZip({ output, entries: [entry] }), /ZIP_(INPUT|METADATA)/);
    assert.equal(existsSync(output), false);
  }
  for (const compressionLevel of [-1, 10, 1.5]) {
    await assert.rejects(writeStreamZip({ output: join(root, 'level.zip'), entries: [], compressionLevel }), /ZIP_INPUT/);
  }
});

test('metadata drift fails with an incomplete retained ZIP and unchanged source', async (t) => {
  const writeStreamZip = await loadWriter();
  const root = fixture(t), source = join(root, 'source');
  const data = Buffer.from('123456789');
  writeFileSync(source, data);
  const before = statSync(source);
  for (const [label, change] of [['bytes', { bytes: 10 }], ['crc', { crc: 0 }], ['sha256', { sha256: '0'.repeat(64) }]]) {
    const entry = { ...metadata('a', data), ...change, source };
    delete entry.data;
    const output = join(root, `${label}.zip`);
    await assert.rejects(writeStreamZip({ output, entries: [entry] }), /ZIP_METADATA_MISMATCH/);
    assert.ok(existsSync(output), 'failure bytes are retained for diagnosis');
    assert.throws(() => readCentralDirectory(output), /ZIP_READER/);
  }
  assert.equal(statSync(source).mtimeMs, before.mtimeMs);
  assert.deepEqual(readFileSync(source), data);
});

test('never overwrites output or an input source and closes failed output handles', async (t) => {
  const writeStreamZip = await loadWriter();
  const root = fixture(t), output = join(root, 'existing');
  const original = Buffer.from('keep original');
  writeFileSync(output, original);
  await assert.rejects(writeStreamZip({ output, entries: [] }), /EEXIST/);
  assert.deepEqual(readFileSync(output), original);
  const entry = { ...metadata('existing', original), source: output };
  delete entry.data;
  await assert.rejects(writeStreamZip({ output, entries: [entry] }), /ZIP_INPUT|EEXIST/);
  assert.deepEqual(readFileSync(output), original);
  const missing = join(root, 'missing.zip');
  await assert.rejects(writeStreamZip({ output: missing, entries: [{ ...entry, source: join(root, 'missing') }] }), /ENOENT/);
  if (existsSync(missing)) rmSync(missing);
});

test('refuses ZIP64 sentinels, total uncompressed overflow, oversized names and entry count', async (t) => {
  const writeStreamZip = await loadWriter();
  const root = fixture(t), small = metadata('a', Buffer.alloc(0));
  for (const [label, entries] of [
    ['size', [{ ...small, bytes: 0xffffffff }]],
    ['total', [{ ...small, bytes: 0x80000000 }, { ...small, name: 'b', bytes: 0x80000000 }]],
    ['name', [{ ...small, name: 'a'.repeat(65536) }]],
    ['count', Array.from({ length: 65535 }, (_, i) => ({ ...small, name: `f${i}` }))],
  ]) {
    const output = join(root, `${label}.zip`);
    await assert.rejects(writeStreamZip({ output, entries }), /ZIP_(NEEDS_ZIP64|NAME)/);
    assert.equal(existsSync(output), false);
  }
});

test('streams synthetic 32MiB incompressible source under an allocation ceiling', async (t) => {
  const root = fixture(t), source = join(root, 'large.bin'), output = join(root, 'large.zip');
  const block = randomBytes(64 * 1024), descriptor = openSync(source, 'wx');
  const hash = createHash('sha256');
  let crc = 0;
  try {
    for (let index = 0; index < 512; index++) {
      writeSync(descriptor, block);
      hash.update(block);
      crc = crc32(block, crc);
    }
  } finally { closeSync(descriptor); }
  const entry = { name: 'large.bin', source, bytes: 32 * 1024 * 1024, crc, sha256: hash.digest('hex') };
  const before = statSync(source);
  const program = `
    import fs from 'node:fs';
    import fsp from 'node:fs/promises';
    import { syncBuiltinESMExports } from 'node:module';
    import { writeStreamZip } from ${JSON.stringify(writerUrl.href)};
    const ceiling = 2 * 1024 * 1024;
    for (const key of ['alloc', 'allocUnsafe', 'allocUnsafeSlow']) {
      const original = Buffer[key];
      Buffer[key] = function(size, ...args) {
        if (size > ceiling) throw Error('UNBOUNDED_ALLOCATION ' + size);
        return original.call(this, size, ...args);
      };
    }
    const concat = Buffer.concat;
    Buffer.concat = function(list, length) {
      if ((length ?? list.reduce((sum, b) => sum + b.length, 0)) > ceiling) throw Error('UNBOUNDED_CONCAT');
      return concat.call(this, list, length);
    };
    fs.readFileSync = fs.readFile = fsp.readFile = () => { throw Error('WHOLE_FILE_READ'); };
    syncBuiltinESMExports();
    const result = await writeStreamZip({ output: ${JSON.stringify(output)}, entries: [${JSON.stringify(entry)}] });
    console.log(JSON.stringify({ bytes: result.bytes, entries: result.entries, rss: process.resourceUsage().maxRSS }));
  `;
  const child = spawnSync(process.execPath, ['--max-old-space-size=64', '--input-type=module', '-e', program], { encoding: 'utf8', timeout: 120000 });
  assert.equal(child.status, 0, child.stderr || child.error?.message);
  const result = JSON.parse(child.stdout);
  assert.equal(result.entries[0].sha256, entry.sha256);
  assert.equal(result.entries[0].bytes, entry.bytes);
  assert.ok(result.bytes > 30 * 1024 * 1024, 'incompressible input exercises output backpressure');
  assert.equal(statSync(source).mtimeMs, before.mtimeMs);
  const afterHash = createHash('sha256');
  for await (const chunk of createReadStream(source)) afterHash.update(chunk);
  assert.equal(afterHash.digest('hex'), entry.sha256);
});

test('Windows .NET independently extracts Unicode paths, empty file and payload bytes', { skip: process.platform !== 'win32' }, async (t) => {
  const writeStreamZip = await loadWriter();
  const root = fixture(t), output = join(root, 'native.zip');
  const input = [metadata('软件/中文.txt', Buffer.from('123456789')), metadata('空文件', Buffer.alloc(0))];
  await writeStreamZip({ output, entries: input });
  const script = `
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $root = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(root).toString('base64')}'))
    [IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $root 'native.zip'), (Join-Path $root 'extracted'))
    $file = Join-Path $root 'extracted/软件/中文.txt'
    if ([IO.File]::ReadAllText($file) -ne '123456789') { throw 'Incorrect extracted bytes' }
    $empty = Join-Path $root 'extracted/空文件'
    if ((Get-Item -LiteralPath $empty).Length -ne 0) { throw 'Missing empty file' }
    'DOTNET-ROUNDTRIP-OK'
  `;
  const child = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', timeout: 30000 });
  assert.equal(child.status, 0, child.stderr || child.error?.message);
  assert.match(child.stdout, /DOTNET-ROUNDTRIP-OK/);
});
