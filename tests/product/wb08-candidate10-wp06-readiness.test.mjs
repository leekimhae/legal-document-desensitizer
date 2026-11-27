import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const MANIFEST_PATH = resolve(ROOT, 'contracts/acceptance/wb08-candidate10-wp06-readiness.json');
const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));

test('WP-06 readiness: all 4 formal inputs (including 593-byte source.pdf) are staged and match exact SHA-256 pins', () => {
  assert.equal(manifest.stagedFourFormats.length, 4);
  const formats = new Set(manifest.stagedFourFormats.map((s) => s.format));
  assert.deepEqual([...formats].sort(), ['docx', 'html', 'pdf', 'txt']);

  for (const sample of manifest.stagedFourFormats) {
    const abs = resolve(ROOT, sample.path);
    assert.equal(existsSync(abs), true, `Missing staged input: ${sample.path}`);
    const bytes = readFileSync(abs);
    assert.equal(bytes.length, sample.bytes, `Byte mismatch for ${sample.format}`);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sample.sha256, `SHA-256 mismatch for ${sample.format}`);
  }
});

test('WP-06 readiness: ordinary-token permission preflight passed for both MarkItDown and Paddle runtimes', () => {
  const perm = JSON.parse(readFileSync(resolve(ROOT, manifest.permissionPreflight.receiptPath), 'utf8'));
  assert.equal(perm.elevated, false);
  assert.equal(perm.scriptSha256, manifest.permissionPreflight.scriptSha256);
  for (const role of ['ordinary', 'mineru']) {
    assert.equal(perm.roles[role].readControl, true, `${role}.readControl must be true`);
    assert.equal(perm.roles[role].parentWatchOpened, true, `${role}.parentWatchOpened must be true`);
    assert.equal(perm.roles[role].jobSidAbsent, true, `${role}.jobSidAbsent must be true`);
  }
});

test('WP-06 readiness: same-version Candidate 10 C01/C02/C03 receipts exist, Formal G passed, Formal full & WB09 review archived', () => {
  assert.equal(manifest.gates.gAllowed, false);
  assert.equal(manifest.gates.fullAllowed, false);
  assert.deepEqual(manifest.gates.starts, { init: 1, g: 1, full: 1 });
  assert.equal(manifest.gates.formalGAuthorization, 'COMPLETED_FORMAL_G_PASSED');
  assert.equal(manifest.gates.formalFullAuthorization, 'COMPLETED_WITH_ENGINEERING_GAPS');
  assert.equal(manifest.gates.wb09IndependentVerdict, 'HOLD');
  assert.equal(existsSync(resolve(ROOT, manifest.gates.formalGReceiptPath)), true, 'Formal G receipt must exist');
  assert.equal(existsSync(resolve(ROOT, manifest.gates.formalFullReceiptPath)), true, 'Formal full receipt must exist');
  assert.equal(existsSync(resolve(ROOT, manifest.gates.wb09ReportPath)), true, 'WB09 report must exist');

  for (const rel of [
    manifest.sameVersionDependencies.C01.resultPath,
    manifest.sameVersionDependencies.C01.verifyPath,
    manifest.sameVersionDependencies.C02.resultPath,
    manifest.sameVersionDependencies.C03.networkPath,
    manifest.sameVersionDependencies.C03.dpiPath,
    manifest.sameVersionDependencies.WB07.noticePath,
    manifest.sameVersionDependencies.WB07.matrixPath,
  ]) {
    assert.equal(existsSync(resolve(ROOT, rel)), true, `Missing bound receipt: ${rel}`);
  }
});
