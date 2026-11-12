import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readEntry } from '../../../tools/portable/zip-read.mjs';

const folder = dirname(fileURLToPath(import.meta.url));
const root = resolve(folder, '../../..');
const receiptPath = join(folder, 'materialize-run-05/materialize-receipt.json');
const receiptRaw = readFileSync(receiptPath);
const receipt = JSON.parse(receiptRaw);
const sha = raw => createHash('sha256').update(raw).digest('hex');
const manifestRaw = readEntry(join(root, 'artifacts/WB-08/readonly-r2-audit-20261112/package/WB08-只读版本核对-20261112.zip'),
  'WB08-ReadOnly-R2-Audit/trusted-r2-manifest.json').data;
assert.equal(sha(manifestRaw), '1bfd4497edeaf5e56acc6f7586f0191152dfab221ef7cb064f2fa4f6da90380b');
const expected = new Map(JSON.parse(manifestRaw).entries.map(row => [row.path, row]));
const seen = new Map();
const groups = new Map();
const logs = [];
for (const path of receipt.perFileLogs) {
  const raw = readFileSync(path);
  logs.push({ path, bytes: raw.length, sha256: sha(raw) });
  for (const line of raw.toString('utf8').trim().split('\n').filter(Boolean)) {
    const row = JSON.parse(line);
    assert.ok(!seen.has(row.path), 'DUPLICATE_FILE_LOG');
    assert.ok(expected.has(row.path), 'EXTRA_FILE_LOG');
    assert.equal(row.bytes, expected.get(row.path).bytes, 'LOG_BYTES');
    assert.equal(row.sha256, expected.get(row.path).sha256, 'LOG_SHA256');
    assert.ok(row.kind === 'main' || row.kind === 'zip', 'LOG_KIND');
    seen.set(row.path, row);
    const key = row.kind === 'main' ? receipt.sourceRoot : row.source;
    if (!groups.has(key)) groups.set(key, { source: key, kind: row.kind, files: 0, bytes: 0, rows: [] });
    const group = groups.get(key);
    group.files++; group.bytes += row.bytes;
    group.rows.push({ path: row.path, bytes: row.bytes, sha256: row.sha256 });
  }
}
assert.equal(seen.size, expected.size);
assert.equal(receipt.files, expected.size + 1);
assert.equal(receipt.bytes, [...seen.values()].reduce((sum, row) => sum + row.bytes, manifestRaw.length));
assert.equal(receipt.sourceCounts.main.files, 25915);
assert.equal(receipt.sourceCounts.zip.files, 4537);
assert.equal(receipt.archives.length, 6);
for (const archive of receipt.archives) {
  assert.equal(archive.unchanged, true);
  assert.deepEqual(archive.before, archive.after);
  if (archive.sha256) assert.equal(archive.sha256, archive.afterSha256);
}
const sources = [...groups.values()].map(({ rows, ...group }) => ({ ...group,
  verifiedRowsDigestSha256: sha(rows.sort((a, b) => a.path.localeCompare(b.path)).map(row => JSON.stringify(row)).join('\n')) }));
sources.push({ kind: 'manifest', source: 'trusted-r2-manifest.json original bytes from trusted audit ZIP',
  files: 1, bytes: manifestRaw.length, sha256: sha(manifestRaw) });
const result = { schemaVersion: 1, status: 'MATERIALIZATION_RECEIPT_AND_ALL_FILE_LOG_PINS_VERIFIED',
  receiptPath, receiptBytes: receiptRaw.length, receiptSha256: sha(receiptRaw), outputRootAtMaterialization: receipt.outputRoot,
  materializationCompletedAt: receipt.completedAt, verifiedManifestEntries: seen.size, totalFilesWithManifest: receipt.files,
  totalBytesWithManifest: receipt.bytes, sources, logs, native: ['out/native/MineruHost.exe', 'out/native/SidecarHost.exe'].map(path => seen.get(path)),
  noCurrentPayloadReread: true, scope: 'Immutable materialization receipt and every streaming file log checked against original trusted manifest. Root may subsequently overlay the clean UI03 renderer; this is not a claim about a later changed tree.',
  modelReread: false, productExecuted: false, sourceWritten: false, passed: true };
writeFileSync(join(folder, 'materialize-completion-verification.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ passed: true, verifiedManifestEntries: seen.size, files: receipt.files, bytes: receipt.bytes, sources: sources.length }));
