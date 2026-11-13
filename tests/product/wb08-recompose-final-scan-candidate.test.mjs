import test from 'node:test';
import assert from 'node:assert/strict';
import fs, { mkdtempSync, writeFileSync, readFileSync, existsSync, linkSync, symlinkSync, renameSync,
  openSync, closeSync, writeSync, statSync, mkdirSync, copyFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { crc32 } from '../../tools/portable/zip-write.mjs';
import { spawnSync } from 'node:child_process';
import { readCentralDirectory, readEntry } from '../../tools/portable/zip-read.mjs';

const root = 'WB08终测-20261112';
const repairRoot = 'WB08扫描修复-20261113';
const paths = ['软件/法律文书脱敏助手-便携版/references/mineru/ocr-policy.json',
  '软件/法律文书脱敏助手-便携版/便携清单.json', '软件/法律文书脱敏助手-便携版/使用说明.txt',
  '工具/授权负例/probe-main.cjs', '版本与素材清单.json'];
const oldSha = ['a31356d5a034ae732074a6e086319a4122213510d0e828f0631bd5995e0fb7b3',
  'cfd79f35299dab470e990ffb69e958ac75f3ce225a9650e82d214f43a26ea52c',
  '120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828'];
const scanSha = 'b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba';
const sha = (data) => createHash('sha256').update(data).digest('hex');
const pin = (data) => ({ bytes: data.length, sha256: sha(data) });
const json = (value) => Buffer.from(JSON.stringify(value));

// Independent tiny fixture writer: every entry is a real deflated classic ZIP file.
function zip(entries) {
  const chunks = [], central = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const bytes = Buffer.from(name), packed = deflateRawSync(data), crc = crc32(data);
    const header = Buffer.alloc(30), directory = Buffer.alloc(46);
    header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x800, 6); header.writeUInt16LE(8, 8);
    header.writeUInt32LE(crc, 14); header.writeUInt32LE(packed.length, 18);
    header.writeUInt32LE(data.length, 22); header.writeUInt16LE(bytes.length, 26);
    directory.writeUInt32LE(0x02014b50); directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6); directory.writeUInt16LE(0x800, 8);
    directory.writeUInt16LE(8, 10); directory.writeUInt32LE(crc, 16);
    directory.writeUInt32LE(packed.length, 20); directory.writeUInt32LE(data.length, 24);
    directory.writeUInt16LE(bytes.length, 28); directory.writeUInt32LE(0x20, 38);
    directory.writeUInt32LE(offset, 42);
    chunks.push(header, bytes, packed); central.push(directory, bytes);
    offset += header.length + bytes.length + packed.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, directory, end]);
}

function fixture({ policyAfter, extraBase = [], extraRepair = [], beforePayload, afterPayload } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'wb08-recompose-'));
  const before = new Map(paths.map((path, i) => [path, Buffer.from(`before-${i}`)]));
  const after = new Map(paths.map((path, i) => [path, Buffer.from(`after-${i}`)]));
  before.set(paths[0], json({ schemaVersion: 1, scope: 'synthetic-ocr-only', productionReady: false, allowedSourceSha256: oldSha }));
  after.set(paths[0], json(policyAfter ?? { schemaVersion: 1, scope: 'synthetic-ocr-only', productionReady: false, allowedSourceSha256: [...oldSha, scanSha] }));
  const entries = paths.map((path) => ({ path, before: pin(before.get(path)), after: pin(after.get(path)), payload: path }));
  const manifest = json({ schemaVersion: 1, task: 'WB08-FINAL-OCR-POLICY-FIX-20261113', entries });
  const baseEntries = [...before].map(([path, data]) => [`${root}/${path}`, beforePayload?.get(path) ?? data]);
  baseEntries.push([`${root}/软件/法律文书脱敏助手-便携版/unchanged.bin`, Buffer.from('untouched binary\0value')], ...extraBase);
  const repairEntries = [...after].map(([path, data]) => [`${repairRoot}/payload/${path}`, afterPayload?.get(path) ?? data]);
  repairEntries.push([`${repairRoot}/repair-manifest.json`, manifest], ...['00-使用说明.txt', '01-修复扫描配置.cmd', 'final-ocr-policy-repair.ps1'].map((path) => [`${repairRoot}/${path}`, Buffer.from(path)]), ...extraRepair);
  const base = zip(baseEntries), repair = zip(repairEntries);
  const baseZip = join(dir, 'base.zip'), repairZip = join(dir, 'repair.zip'), outputZip = join(dir, 'new.zip');
  writeFileSync(baseZip, base); writeFileSync(repairZip, repair);
  return { dir, baseZip, repairZip, outputZip, before, after, baseEntries,
    contract: { base: { ...pin(base), entries: 6 }, repair: { ...pin(repair), entries: 9 }, repairManifest: pin(manifest), entries },
  };
}

test('full candidate recomposition exposes a bounded, fixed-scope builder', async () => {
  const module = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
  assert.equal(typeof module.recomposeCandidate, 'function');
  assert.equal(module.FIXED_CONTRACT.base.sha256, 'a4fe930a5a6374fb5a2f4f547302660b579814cd6aeb521a7d5bc0c41962578a');
});

test('real ZIP carrier changes exactly the five audited payloads and preserves input files', async () => {
  const { recomposeCandidate } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
  const f = fixture(), baseBefore = sha(readFileSync(f.baseZip)), repairBefore = sha(readFileSync(f.repairZip));
  const receipt = recomposeCandidate(f);
  assert.equal(receipt.changedEntries.length, 5);
  assert.equal(receipt.unchangedEntries, 1);
  assert.equal(receipt.candidate.after.sha256, sha(readFileSync(f.outputZip)));
  assert.equal(receipt.productionReady, false);
  assert.ok(existsSync(`${f.outputZip}.receipt.json`));
  assert.equal(receipt.publicationSourcesRetained, true);
  const outputStat = statSync(f.outputZip, { bigint: true }), partialStat = statSync(`${f.outputZip}.partial`, { bigint: true });
  const reportStat = statSync(`${f.outputZip}.receipt.json`, { bigint: true }), reportPartialStat = statSync(`${f.outputZip}.receipt.json.partial`, { bigint: true });
  assert.equal(`${outputStat.dev}:${outputStat.ino}`, `${partialStat.dev}:${partialStat.ino}`);
  assert.equal(`${reportStat.dev}:${reportStat.ino}`, `${reportPartialStat.dev}:${reportPartialStat.ino}`);
  assert.deepEqual(JSON.parse(readFileSync(`${f.outputZip}.receipt.json`, 'utf8')), receipt);
  assert.equal(sha(readFileSync(f.baseZip)), baseBefore);
  assert.equal(sha(readFileSync(f.repairZip)), repairBefore);
  assert.deepEqual(readCentralDirectory(f.outputZip).map((entry) => entry.name), f.baseEntries.map(([name]) => name));
  for (const [name, original] of f.baseEntries) {
    const relative = name.slice(root.length + 1), expected = f.after.get(relative) ?? original;
    assert.deepEqual(readEntry(f.outputZip, name).data, expected, name);
  }
  // A separate native .NET ZIP implementation must inflate every output member.
  const script = `[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); Add-Type -AssemblyName System.IO.Compression.FileSystem; $z=[IO.Compression.ZipFile]::OpenRead($env:WB08_ZIP_FIXTURE); try { $rows=@(foreach($e in $z.Entries) { $s=$e.Open(); $h=[Security.Cryptography.SHA256]::Create(); try { [pscustomobject]@{name=$e.FullName; bytes=$e.Length; sha256=([BitConverter]::ToString($h.ComputeHash($s))).Replace('-','').ToLowerInvariant()} } finally {$h.Dispose();$s.Dispose()} }); ConvertTo-Json -InputObject $rows -Compress } finally {$z.Dispose()}`;
  const native = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8', env: { ...process.env, WB08_ZIP_FIXTURE: f.outputZip }, timeout: 30000,
  });
  assert.equal(native.status, 0, native.stderr);
  const independent = JSON.parse(native.stdout.replace(/^\uFEFF/u, ''));
  assert.deepEqual(independent, f.baseEntries.map(([name, data]) => {
    const expected = f.after.get(name.slice(root.length + 1)) ?? data;
    return { name, ...pin(expected) };
  }));
  const oldEntries = readCentralDirectory(f.baseZip), newEntries = readCentralDirectory(f.outputZip);
  const oldZip = readFileSync(f.baseZip), newZip = readFileSync(f.outputZip);
  const untouchedName = `${root}/软件/法律文书脱敏助手-便携版/unchanged.bin`;
  const oldEntry = oldEntries.find((entry) => entry.name === untouchedName), newEntry = newEntries.find((entry) => entry.name === untouchedName);
  const record = (data, entry) => data.subarray(entry.localOffset, entry.localOffset + 30 + Buffer.byteLength(entry.name) + entry.compressedBytes);
  assert.deepEqual(record(newZip, newEntry), record(oldZip, oldEntry));
  assert.equal(receipt.binarySourceCommit, '5c1108ac230d6e3c8e6edec9a8ff2bd92559b485');
  assert.equal(receipt.policySourceCommit, '6198d27791c2227a76ec73244a928d80972f00d3');
  assert.deepEqual(receipt.softwareManifest, { before: f.contract.entries[1].before, after: f.contract.entries[1].after });
});

test('policy semantic gate refuses a pinned payload that adds an unrelated source', async () => {
  const { recomposeCandidate } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
  const f = fixture({ policyAfter: { schemaVersion: 1, scope: 'synthetic-ocr-only', productionReady: false, allowedSourceSha256: [...oldSha, scanSha, 'f'.repeat(64)] } });
  assert.throws(() => recomposeCandidate(f), /POLICY_SCOPE_DRIFT/);
  assert.equal(existsSync(f.outputZip), false);
});

for (const [label, patch] of [
  ['scope', { scope: 'all-files' }], ['productionReady', { productionReady: true }],
  ['old source removed', { allowedSourceSha256: [...oldSha.slice(1), scanSha] }],
  ['new source absent', { allowedSourceSha256: oldSha }],
  ['unregistered field', { override: true }],
]) {
  test(`policy rejects ${label} even with matching archive/manifest fixture pins`, async () => {
    const { recomposeCandidate } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
    const f = fixture({ policyAfter: { schemaVersion: 1, scope: 'synthetic-ocr-only', productionReady: false, allowedSourceSha256: [...oldSha, scanSha], ...patch } });
    assert.throws(() => recomposeCandidate(f), /POLICY_SCOPE_DRIFT/);
    assert.equal(existsSync(f.outputZip), false);
    assert.equal(existsSync(`${f.outputZip}.receipt.json`), false);
  });
}

for (const suffix of ['', '.partial', '.receipt.json', '.receipt.json.partial']) {
  test(`never overwrites an existing output ${suffix || 'ZIP'}`, async () => {
    const { recomposeCandidate } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
    const f = fixture(), path = `${f.outputZip}${suffix}`;
    writeFileSync(path, 'prior evidence');
    assert.throws(() => recomposeCandidate(f), /NEW_OUTPUT_REQUIRED/);
    assert.equal(readFileSync(path, 'utf8'), 'prior evidence');
  });
}

test('input/output overlap and aliased inputs are rejected', async () => {
  const { recomposeCandidate } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
  const f = fixture();
  assert.throws(() => recomposeCandidate({ ...f, outputZip: f.baseZip }), /INPUT_OUTPUT_OVERLAP/);
  assert.throws(() => recomposeCandidate({ ...f, repairZip: f.baseZip }), /INPUT_ALIAS/);
  const alias = join(f.dir, 'base-hardlink.zip'); linkSync(f.baseZip, alias);
  assert.throws(() => recomposeCandidate({ ...f, repairZip: alias }), /INPUT_ALIAS/);
});

test('output through a directory junction is rejected before any write', async () => {
  const { recomposeCandidate } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
  const f = fixture(), alias = join(mkdtempSync(join(tmpdir(), 'wb08-alias-')), 'junction');
  symlinkSync(f.dir, alias, 'junction');
  assert.throws(() => recomposeCandidate({ ...f, outputZip: join(alias, 'new.zip') }), /OUTPUT_REPARSE_POINT/);
  assert.equal(existsSync(f.outputZip), false);
});

for (const [label, field] of [['base', 'base'], ['repair', 'repair'], ['manifest', 'repairManifest']]) {
  test(`${label} SHA pin drift cannot publish success`, async () => {
    const { recomposeCandidate } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
    const f = fixture();
    f.contract[field].sha256 = '0'.repeat(64);
    assert.throws(() => recomposeCandidate(f), /PIN_MISMATCH/);
    assert.equal(existsSync(f.outputZip), false);
    assert.equal(existsSync(`${f.outputZip}.receipt.json`), false);
  });
}

for (const [label, name] of [
  ['traversal', `${root}/../escape`], ['backslash', `${root}/folder\\escape`],
  ['ADS', `${root}/file:stream`], ['absolute', '/absolute'],
  ['reserved device', `${root}/NUL.txt`], ['trailing dot', `${root}/name.`],
  ['case duplicate', `${root}/软件/法律文书脱敏助手-便携版/UNCHANGED.BIN`],
  ['file-child collision', `${root}/软件/法律文书脱敏助手-便携版/unchanged.bin/child`],
]) {
  test(`rejects ZIP ${label}`, async () => {
    const { recomposeCandidate } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
    const f = fixture({ extraBase: [[name, Buffer.from('bad')]] });
    f.contract.base.entries++;
    assert.throws(() => recomposeCandidate(f), /ZIP_(UNSAFE_PATH|ROOT_MISMATCH|DUPLICATE_PATH|FILE_DIRECTORY_COLLISION)/);
    assert.equal(existsSync(f.outputZip), false);
  });
}

test('extra base or repair members are rejected by count pins', async () => {
  const { recomposeCandidate } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
  for (const option of ['extraBase', 'extraRepair']) {
    const prefix = option === 'extraBase' ? root : repairRoot;
    const f = fixture({ [option]: [[`${prefix}/unexpected.txt`, Buffer.from('bad')]] });
    assert.throws(() => recomposeCandidate(f), /ZIP_DIRECTORY_PIN_MISMATCH/);
  }
  const f = fixture({ extraRepair: [[`${repairRoot}/unexpected.txt`, Buffer.from('bad')]] });
  f.contract.repair.entries++;
  assert.throws(() => recomposeCandidate(f), /REPAIR_MEMBER_SET_MISMATCH/);
});

function mutateBase(f, modify) {
  const bytes = readFileSync(f.baseZip); modify(bytes); writeFileSync(f.baseZip, bytes);
  Object.assign(f.contract.base, pin(bytes));
}
for (const [label, modify] of [
  ['local CRC differs', (data) => data.writeUInt32LE(0, 14)],
  ['local name differs', (data) => { data[30] ^= 1; }],
  ['data descriptor', (data) => { data.writeUInt16LE(0x808, 6); const at = data.readUInt32LE(data.length - 6); data.writeUInt16LE(0x808, at + 8); }],
  ['overlapping locals', (data) => { const at = data.readUInt32LE(data.length - 6); const second = at + 46 + data.readUInt16LE(at + 28); data.writeUInt32LE(0, second + 42); }],
  ['multi-disk', (data) => data.writeUInt16LE(1, data.length - 18)],
  ['ZIP64', (data) => data.writeUInt32LE(0xffffffff, data.length - 6)],
  ['symlink', (data) => { const at = data.readUInt32LE(data.length - 6); data.writeUInt32LE(0xa0000000, at + 38); }],
  ['DOS directory', (data) => { const at = data.readUInt32LE(data.length - 6); data.writeUInt32LE(0x30, at + 38); }],
  ['unsupported version', (data) => { const at = data.readUInt32LE(data.length - 6); data.writeUInt16LE(45, at + 6); }],
]) {
  test(`fails closed on ${label} despite recalculated whole archive fixture pin`, async () => {
    const { recomposeCandidate } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
    const f = fixture(); mutateBase(f, modify);
    assert.throws(() => recomposeCandidate(f), /ZIP_/);
    assert.equal(existsSync(f.outputZip), false);
  });
}

test('before and after payload pins and manifest scope are independently checked', async () => {
  const { recomposeCandidate } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
  for (const direction of ['before', 'after']) {
    const actual = fixture({ [`${direction}Payload`]: new Map([[paths[2], Buffer.from('unreviewed replacement')]]) });
    assert.throws(() => recomposeCandidate(actual), new RegExp(`${direction.toUpperCase()}_PAYLOAD_PIN_MISMATCH`));
    assert.equal(existsSync(actual.outputZip), false);
    assert.equal(existsSync(`${actual.outputZip}.receipt.json`), false);
    const f = fixture();
    f.contract.entries[2][direction].sha256 = '0'.repeat(64);
    assert.throws(() => recomposeCandidate(f), /REPAIR_MANIFEST_SCOPE_DRIFT/);
  }
  const f = fixture(); f.contract.entries[0].payload = 'other';
  assert.throws(() => recomposeCandidate(f), /FIXED_REPAIR_SCOPE/);
});

test('source mutation during the actual copy leaves partial evidence without success', async () => {
  const { recomposeCandidate } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
  const f = fixture(); let mutated = false;
  assert.throws(() => recomposeCandidate({ ...f, onProgress: () => {
    if (!mutated) {
      const bytes = readFileSync(f.baseZip), entry = readCentralDirectory(f.baseZip).at(-1);
      bytes[entry.localOffset + 30 + Buffer.byteLength(entry.name)] ^= 1;
      writeFileSync(f.baseZip, bytes); mutated = true;
    }
  } }), /BASE_ARCHIVE_PIN_MISMATCH|INPUT_CHANGED_DURING_RECOMPOSITION/);
  assert.equal(existsSync(f.outputZip), false);
  assert.equal(existsSync(`${f.outputZip}.receipt.json`), false);
  assert.equal(existsSync(`${f.outputZip}.partial`), true);
});

test('a concurrent output arrival is preserved and publication fails without success receipt', async () => {
  const { recomposeCandidate } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
  const f = fixture(); let arrived = false;
  assert.throws(() => recomposeCandidate({ ...f, onProgress: () => {
    if (!arrived) { writeFileSync(f.outputZip, 'arrived evidence', { flag: 'wx' }); arrived = true; }
  } }), /EEXIST/);
  assert.equal(readFileSync(f.outputZip, 'utf8'), 'arrived evidence');
  assert.equal(existsSync(`${f.outputZip}.receipt.json`), false);
  assert.equal(existsSync(`${f.outputZip}.partial`), true);
});

test('an exchanged partial is never published or deleted as an owned file', async () => {
  const { recomposeCandidate } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
  const f = fixture(), partial = `${f.outputZip}.partial`, moved = `${partial}.owned`;
  assert.throws(() => recomposeCandidate({ ...f, onProgress: ({ entries, total }) => {
    if (entries === total) { renameSync(partial, moved); writeFileSync(partial, 'FOREIGN_PARTIAL'); }
  } }), /OUTPUT_IDENTITY_CHANGED/);
  assert.equal(readFileSync(partial, 'utf8'), 'FOREIGN_PARTIAL');
  assert.equal(existsSync(moved), true);
  assert.equal(existsSync(f.outputZip), false);
  assert.equal(existsSync(`${f.outputZip}.receipt.json`), false);
});

test('a same inode partial edit fails the final archive digest check', async () => {
  const { recomposeCandidate } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
  const f = fixture(), partial = `${f.outputZip}.partial`;
  assert.throws(() => recomposeCandidate({ ...f, onProgress: ({ entries, total }) => {
    if (entries === total) {
      const fd = openSync(partial, 'r+');
      try { writeSync(fd, Buffer.from('BAD!'), 0, 4, 0); } finally { closeSync(fd); }
    }
  } }), /OUTPUT_CONTENT_MISMATCH/);
  assert.equal(readFileSync(partial).subarray(0, 4).toString(), 'BAD!');
  assert.equal(existsSync(`${f.outputZip}.receipt.json`), false);
});

// Inject at the native publication boundary, after any pre-link path check.
// Restore ESM bindings even on failure so the rest of the suite uses real fs.
function atLink(hook, action) {
  const original = fs.linkSync;
  fs.linkSync = (source, target) => hook(source, target, original);
  syncBuiltinESMExports();
  try { return action(); } finally { fs.linkSync = original; syncBuiltinESMExports(); }
}

test('publication swaps after the pre-link check fail without deleting foreign files', async () => {
  const { recomposeCandidate } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
  const f = fixture(), partial = `${f.outputZip}.partial`;
  assert.throws(() => atLink((source, target, original) => {
    if (target === f.outputZip) { renameSync(partial, `${partial}.owned`); writeFileSync(partial, 'FOREIGN_AT_LINK'); }
    return original(source, target);
  }, () => recomposeCandidate(f)), /OUTPUT_IDENTITY_CHANGED/);
  assert.equal(readFileSync(partial, 'utf8'), 'FOREIGN_AT_LINK');
  assert.equal(readFileSync(f.outputZip, 'utf8'), 'FOREIGN_AT_LINK');
  assert.equal(existsSync(`${f.outputZip}.receipt.json`), false);
});

test('receipt race never publishes an unverified receipt as success or deletes foreign paths', async () => {
  const { recomposeCandidate } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
  const f = fixture(), report = `${f.outputZip}.receipt.json`, partial = `${report}.partial`;
  assert.throws(() => atLink((source, target, original) => {
    if (target === report) { renameSync(partial, `${partial}.owned`); writeFileSync(partial, 'FOREIGN_RECEIPT'); }
    return original(source, target);
  }, () => recomposeCandidate(f)), /RECEIPT_IDENTITY_CHANGED/);
  assert.equal(readFileSync(partial, 'utf8'), 'FOREIGN_RECEIPT');
  assert.equal(readFileSync(report, 'utf8'), 'FOREIGN_RECEIPT');
  assert.match(readFileSync(`${partial}.owned`, 'utf8'), /RECOMPOSITION_FAILED/);
});

test('same inode receipt mutation at link is rejected and retained with a failure marker', async () => {
  const { recomposeCandidate } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
  const f = fixture(), report = `${f.outputZip}.receipt.json`, partial = `${report}.partial`;
  assert.throws(() => atLink((source, target, original) => {
    if (target === report) {
      const fd = openSync(partial, 'r+');
      try { writeSync(fd, Buffer.from('BAD!'), 0, 4, 0); } finally { closeSync(fd); }
    }
    return original(source, target);
  }, () => recomposeCandidate(f)), /RECEIPT_CONTENT_MISMATCH/);
  assert.equal(readFileSync(partial).subarray(0, 4).toString(), 'BAD!');
  assert.match(readFileSync(report, 'utf8'), /RECOMPOSITION_FAILED/);
  assert.throws(() => JSON.parse(readFileSync(report, 'utf8')));
});

test('exchange of the final receipt name after linking preserves the foreign receipt', async () => {
  const { recomposeCandidate } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
  const f = fixture(), report = `${f.outputZip}.receipt.json`;
  assert.throws(() => atLink((source, target, original) => {
    const result = original(source, target);
    if (target === report) { renameSync(report, `${report}.owned`); writeFileSync(report, 'FOREIGN_FINAL_RECEIPT'); }
    return result;
  }, () => recomposeCandidate(f)), /RECEIPT_IDENTITY_CHANGED/);
  assert.equal(readFileSync(report, 'utf8'), 'FOREIGN_FINAL_RECEIPT');
  assert.match(readFileSync(`${report}.owned`, 'utf8'), /RECOMPOSITION_FAILED/);
  assert.ok(existsSync(`${report}.partial`));
});

test('archive edit during receipt race invalidates the owned receipt and preserves all files', async () => {
  const { recomposeCandidate } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
  const f = fixture(), report = `${f.outputZip}.receipt.json`;
  assert.throws(() => atLink((source, target, original) => {
    const result = original(source, target);
    if (target === report) {
      const fd = openSync(f.outputZip, 'r+');
      try { writeSync(fd, Buffer.from('BAD!'), 0, 4, 0); } finally { closeSync(fd); }
    }
    return result;
  }, () => recomposeCandidate(f)), /OUTPUT_CHANGED_DURING_PUBLICATION/);
  assert.equal(readFileSync(f.outputZip).subarray(0, 4).toString(), 'BAD!');
  assert.match(readFileSync(report, 'utf8'), /RECOMPOSITION_FAILED/);
  assert.throws(() => JSON.parse(readFileSync(report, 'utf8')));
  assert.ok(existsSync(`${f.outputZip}.partial`));
});

test('public CLI refuses every argument before touching production ZIPs', async () => {
  const { runFixedCli } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
  for (const args of [['--help'], ['--base', 'other.zip'], ['--scope', 'all'], ['--output', 'x'], ['--base', 'x', '--base', 'y']]) {
    assert.throws(() => runFixedCli(args), /NO_CLI_OVERRIDES_ALLOWED/);
  }
});

test('no-argument production CLI is explicitly blocked before resolving any carrier input', () => {
  // Run the real unmodified CLI source in an isolated empty repository. Even a
  // regression of the guard can only stat its absent tiny-fixture base path;
  // the test must never open the actual 2.35 GB base or create its real output.
  const dir = mkdtempSync(join(tmpdir(), 'wb08-cli-blocked-'));
  const scriptDir = join(dir, 'tools', 'wb08'), portableDir = join(dir, 'tools', 'portable');
  mkdirSync(scriptDir, { recursive: true }); mkdirSync(portableDir, { recursive: true });
  const script = join(scriptDir, 'recompose-final-scan-candidate.mjs');
  copyFileSync(new URL('../../tools/wb08/recompose-final-scan-candidate.mjs', import.meta.url), script);
  copyFileSync(new URL('../../tools/portable/zip-write.mjs', import.meta.url), join(portableDir, 'zip-write.mjs'));
  const child = spawnSync(process.execPath, [script], { encoding: 'utf8', cwd: dir, timeout: 10000 });
  assert.equal(child.status, 1, child.stdout);
  assert.equal(child.stdout, '');
  assert.equal(child.stderr.trim(), 'BLOCKED_NATIVE_POLICY_PIN');
  assert.equal(existsSync(join(dir, 'releases')), false);
});

test('known blocked A4 pins cannot bypass the CLI guard through the imported builder', async () => {
  const { recomposeCandidate, FIXED_CONTRACT } = await import('../../tools/wb08/recompose-final-scan-candidate.mjs');
  const absent = { baseZip: 'DO_NOT_RESOLVE_BASE', repairZip: 'DO_NOT_RESOLVE_REPAIR', outputZip: 'DO_NOT_CREATE_OUTPUT' };
  assert.throws(() => recomposeCandidate(absent), /BLOCKED_NATIVE_POLICY_PIN/);
  assert.throws(() => recomposeCandidate({ ...absent, contract: structuredClone(FIXED_CONTRACT) }), /BLOCKED_NATIVE_POLICY_PIN/);
});
