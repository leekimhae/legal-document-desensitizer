import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { materializePayload } from '../../../tools/wb08/materialize-final-r2-payload.mjs';
import { measureBuffer, writeArchive } from '../../../tools/portable/zip-write.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const root = mkdtempSync(join(tmpdir(), 'wb08-independent-review-'));
const results = [];
const bytes = Buffer.from('ZIP-ONLY-CONTENT\r\n'.repeat(65540));
function options(name, expected = bytes) {
  const home = join(root, name);
  const sourceRoot = join(home, 'source');
  mkdirSync(sourceRoot, { recursive: true });
  const manifestRaw = Buffer.from(JSON.stringify({ entries: [{ path: 'engine/a.bin', bytes: expected.length, sha256: sha(expected) }] }));
  return { sourceRoot, manifestRaw, manifestSha256: sha(manifestRaw),
    allowedOutputRoot: join(home, 'delivery'), outputRoot: join(home, 'delivery', 'payload'),
    logRoot: join(home, 'logs'), carrierMap: { rows: [] } };
}
async function carrier(f, { duplicate = false, missing = false, crc = undefined } = {}) {
  const archive = join(f.sourceRoot, 'carrier.zip');
  const measured = measureBuffer(bytes, 'deflate');
  const name = 'old-root/engine/a.bin';
  await writeArchive(archive, [{ name, ...measured }, ...(duplicate ? [{ name, ...measured }] : [])]);
  const row = JSON.parse(f.manifestRaw).entries[0];
  f.carrierMap.rows.push({ ...row, verified: true, verifiedZip: archive,
    member: missing ? 'not-present' : name, archiveBytes: statSync(archive).size,
    memberCrc32: crc ?? measured.crc.toString(16).padStart(8, '0') });
  return archive;
}
async function check(name, run) {
  try { await run(); results.push({ name, passed: true }); }
  catch (error) { results.push({ name, passed: false, error: error.stack }); }
}
function failure(f) {
  return JSON.parse(readFileSync(join(f.logRoot, 'materialize-receipt.json')));
}
await check('real ZIP worker streams >1 MiB and overrides mismatched Main', async () => {
  const f = options('zip-success');
  mkdirSync(join(f.sourceRoot, 'engine'));
  writeFileSync(join(f.sourceRoot, 'engine/a.bin'), 'mismatched Main retained');
  const archive = await carrier(f);
  const archiveSha = sha(readFileSync(archive));
  const receipt = await materializePayload(f);
  assert.equal(receipt.status, 'MATERIALIZED_EXACT_R2_BASELINE');
  assert.equal(receipt.sourceCounts.zip.files, 1);
  assert.deepEqual(readFileSync(join(f.outputRoot, 'engine/a.bin')), bytes);
  assert.equal(readFileSync(join(f.sourceRoot, 'engine/a.bin'), 'utf8'), 'mismatched Main retained');
  assert.equal(sha(readFileSync(archive)), archiveSha);
  assert.match(readFileSync(join(f.logRoot, 'materialize-zip.stdout.log'), 'utf8'), /ZIP_FILES_VERIFIED=1/);
});
for (const [name, settings, expected] of [
  ['zip-missing', { missing: true }, /ZIP_MEMBER_MISSING/],
  ['zip-duplicate', { duplicate: true }, /ZIP_DUPLICATE_MEMBER/],
  ['zip-crc', { crc: '00000000' }, /ZIP_CRC_PIN_MISMATCH/],
]) await check(name + ' fails closed and preserves failure receipt', async () => {
  const f = options(name);
  await carrier(f, settings);
  await assert.rejects(materializePayload(f), /ZIP_EXTRACTION_FAILED/);
  assert.equal(failure(f).status, 'FAILED_STAGE_PRESERVED');
  assert.match(readFileSync(join(f.logRoot, 'materialize-zip.stderr.log'), 'utf8'), expected);
  assert.equal(existsSync(f.outputRoot), true);
  assert.equal(existsSync(join(f.outputRoot, 'engine/a.bin')), false);
});
await check('ZIP SHA mismatch retains copied mismatch and does not fall back to Main', async () => {
  const expected = Buffer.from(bytes); expected[0] ^= 1;
  const f = options('zip-sha', expected);
  mkdirSync(join(f.sourceRoot, 'engine'));
  writeFileSync(join(f.sourceRoot, 'engine/a.bin'), expected);
  await carrier(f);
  await assert.rejects(materializePayload(f), /ZIP_EXTRACTION_FAILED/);
  assert.equal(failure(f).status, 'FAILED_STAGE_PRESERVED');
  assert.deepEqual(readFileSync(join(f.outputRoot, 'engine/a.bin')), bytes);
  assert.deepEqual(readFileSync(join(f.sourceRoot, 'engine/a.bin')), expected);
  assert.match(readFileSync(join(f.logRoot, 'materialize-zip.stderr.log'), 'utf8'), /CONTENT_SHA_MISMATCH/);
});
await check('stale main log rejects without a new structured failure receipt', async () => {
  const f = options('stale-log');
  mkdirSync(join(f.sourceRoot, 'engine')); writeFileSync(join(f.sourceRoot, 'engine/a.bin'), bytes);
  mkdirSync(f.logRoot); writeFileSync(join(f.logRoot, 'materialize-files.jsonl'), 'retained-old-log');
  await assert.rejects(materializePayload(f), /EEXIST/);
  assert.equal(existsSync(f.outputRoot), true);
  assert.equal(existsSync(join(f.logRoot, 'materialize-receipt.json')), false);
  assert.equal(readFileSync(join(f.logRoot, 'materialize-files.jsonl'), 'utf8'), 'retained-old-log');
});
await check('CLI rejects extra arguments before loading any production payload', async () => {
  const script = fileURLToPath(new URL('../../../tools/wb08/materialize-final-r2-payload.mjs', import.meta.url));
  const child = spawnSync(process.execPath, [script, '--independent-no-write-check'], { encoding: 'utf8', windowsHide: true });
  assert.equal(child.status, 1); assert.match(child.stderr, /CLI_NO_ARGUMENTS/);
});
const report = { schemaVersion: 1, fixtureRoot: root, retainedForReview: true,
  scope: 'Synthetic fixture bytes only; real PowerShell ZIP_CORE; no production materialization, model or product execution',
  results, passed: results.every(row => row.passed), completedAt: new Date().toISOString() };
const reportPath = join(dirname(fileURLToPath(import.meta.url)), 'materialize-independent-review-fixture.json');
writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(report, null, 2));
if (!report.passed) process.exitCode = 1;
