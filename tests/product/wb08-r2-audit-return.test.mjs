import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readEntry } from '../../tools/portable/zip-read.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const folder = 'artifacts/WB-08/readonly-r2-audit-20261112/returned-01';
const read = path => readFileSync(resolve(root, path));
const json = path => JSON.parse(read(path).toString('utf8').replace(/^\uFEFF/, ''));
const sha = raw => createHash('sha256').update(raw).digest('hex');

test('the returned target report retains its original bytes and matches the independently read trusted manifest totals', () => {
  const raw = read(`${folder}/original-report.json`);
  assert.equal(raw.length, 1444);
  assert.equal(sha(raw), '129281339292ca2bab93d4e335bd77013eb83cf9f4b6b7906cd6acfd58dd0b1c');
  const report = json(`${folder}/original-report.json`);
  const zip = resolve(root, 'artifacts/WB-08/readonly-r2-audit-20261112/package/WB08-只读版本核对-20261112.zip');
  const entry = readEntry(zip, 'WB08-ReadOnly-R2-Audit/trusted-r2-manifest.json');
  assert.equal(entry.sha256, '1bfd4497edeaf5e56acc6f7586f0191152dfab221ef7cb064f2fa4f6da90380b');
  const manifest = JSON.parse(entry.data);
  const files = manifest.entries.length + 1;
  const bytes = manifest.entries.reduce((total, row) => total + row.bytes, entry.bytes);
  assert.equal(files, 30453);
  assert.equal(bytes, 3851285760);
  assert.deepEqual(report.counts, { expectedFiles: files, actualFiles: files, matchedFiles: files,
    expectedBytes: bytes, actualBytes: bytes });
  assert.equal(report.manifest.expectedSha256, entry.sha256);
  assert.equal(report.manifest.actualSha256, entry.sha256);
});

test('the report states a zero-difference pass for the original target installation while keeping product gates false', () => {
  const report = json(`${folder}/original-report.json`);
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.status, 'PASS');
  assert.equal(report.appRoot, 'C:\\Users\\T\\Desktop\\WB08验收-20261102\\WB08-干净机交接-20261102\\软件\\法律文书脱敏助手-便携版');
  for (const key of ['missing', 'extra', 'mismatched', 'reparsePoints', 'errors']) assert.deepEqual(report[key], []);
  assert.equal(report.productExecuted, false);
  for (const value of Object.values(report.gates)) assert.equal(value, false);
});

test('acceptance is limited to the returned aggregate and preserves the initial delivery receipt as history', () => {
  const receipt = json(`${folder}/receipt.json`);
  assert.equal(receipt.status, 'PASS_SCOPED_TARGET_TOOL_SUMMARY_ONLY');
  assert.equal(receipt.targetAuditReported, true);
  assert.equal(receipt.agentIndependentlyRehashedTarget, false);
  assert.equal(receipt.reportContainsRunIdOrTimestamp, false);
  assert.equal(receipt.reportContainsToolFingerprint, false);
  assert.equal(receipt.reportContainsPerFileDigests, false);
  assert.equal(receipt.completeSoftwareCandidatePackaged, false);
  assert.equal(receipt.repeatOriginalAuditRequired, false);
  for (const value of Object.values(receipt.gates)) assert.equal(value, false);
  const initial = json('artifacts/WB-08/readonly-r2-audit-20261112/delivery-receipt.json');
  assert.equal(initial.status, 'TOOL_READY_TARGET_RUN_PENDING');
  assert.equal(initial.targetDirectoryAudited, false);
});
