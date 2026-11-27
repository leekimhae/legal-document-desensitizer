import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const ROOT = resolve(import.meta.dirname, '../..');
const FULL_DIR = resolve(ROOT, 'artifacts/WB-08/c04-candidate10-20261127-full');
const READINESS = JSON.parse(readFileSync(resolve(ROOT, 'contracts/acceptance/wb08-candidate10-wp06-readiness.json'), 'utf8'));

test('Candidate 10 WP-06 Formal full receipt and independent WB09 HOLD report are archived and bound to 5d13edfe...', () => {
  const authPath = resolve(FULL_DIR, 'full-authorization.json');
  const oncePath = resolve(FULL_DIR, 'full.once.json');
  const receiptPath = resolve(FULL_DIR, 'execution/full-receipt.json');
  const reportPath = resolve(ROOT, 'docs/verification/WB09-候选10独立终验报告-20261127.md');
  for (const p of [authPath, oncePath, receiptPath, reportPath]) {
    assert.ok(existsSync(p), `Missing WP-06 full/WB09 artifact: ${p}`);
  }

  const auth = JSON.parse(readFileSync(authPath, 'utf8'));
  const once = JSON.parse(readFileSync(oncePath, 'utf8'));
  const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
  const report = readFileSync(reportPath, 'utf8');

  assert.equal(auth.fullAllowed, true);
  assert.equal(auth.candidate.zipSha256, READINESS.candidate.zipSha256);
  assert.deepEqual(once.starts, { init: 0, g: 0, full: 1 });
  assert.equal(receipt.candidate.zipSha256, READINESS.candidate.zipSha256);
  assert.equal(receipt.productSummary.total, 723);
  assert.equal(receipt.productSummary.passed, 547);
  assert.equal(receipt.productSummary.failed, 176);

  assert.match(report, /HOLD/);
  assert.match(report, /sidecar-message-v1/);
  assert.match(report, /5d13edfe9fc1789c9bc58056e2fa23a5e5d4ea429a954f49a9c4ab77f447b6d6/);
});
