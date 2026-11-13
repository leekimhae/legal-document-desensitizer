import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import test from 'node:test';

const root = new URL('../../artifacts/WB-08/r4-full-candidate-20261113/', import.meta.url);
const bytes = path => readFileSync(new URL(path, root));
const json = path => JSON.parse(bytes(path).toString('utf8'));
const sha = value => createHash('sha256').update(value).digest('hex');
const base = 'business-attempt-01-failure/';
const record = json(base + 'evidence-manifest.json');

test('first business attempt preserves every raw failure and the consumed host authority', () => {
  assert.equal(record.entries.length, 14);
  for (const row of record.entries) {
    const raw = bytes(base + row.path);
    assert.equal(raw.length, row.bytes);
    assert.equal(sha(raw), row.sha256);
  }
  const sealed = 'business-run/' + record.runId + '/';
  assert.equal(sha(bytes(sealed + 'host-ledger.json')), record.hostLedgerSha256);
  const ledger = json(sealed + 'host-ledger.json');
  assert.equal(ledger.authority, 'OUTSIDE_VM_HOST');
  assert.equal(ledger.receipt.consumedBeforeLaunch, true);
  assert.equal(ledger.manifestSha256, record.runManifestSha256);
  const approval = json(sealed + 'approval.json');
  assert.equal(approval.decision, 'APPROVE_SINGLE_IMPORT_PARSE');
  assert.equal(approval.sourceEvidenceSha256, sha(bytes(sealed + 'user-approval-source.txt')));
  assert.equal(record.hostBudgetConsumed, true);
  assert.equal(record.oldMarkerPreserved, true);
  assert.equal(record.retryPerformed, false);
});

test('business guard failure happened before cases, inputs or scan reservation', () => {
  const result = json(base + 'result.json');
  assert.equal(result.status, 'IMPORT_PARSE_FAILED_REVIEW_REQUIRED');
  assert.equal(result.failure.code, 'PRODUCTION_PRELOAD_PATH');
  assert.deepEqual(result.cases, []);
  assert.deepEqual(result.arrangedChoosers, []);
  assert.deepEqual(result.controls, []);
  assert.equal(result.token.tokenElevation, false);
  assert.equal(result.token.tokenIntegrityRid, 8192);
  assert.equal(result.tokenProbe.exitCode, 0);
  assert.equal(result.tokenProbe.stderr.bytes, 0);
  assert.equal(result.processExit.code, 0);
  assert.equal(result.shutdown.forcedExit, false);
  for (const [key, value] of Object.entries(result.gates)) if (key !== 'phase') assert.equal(value, false);
  const closeout = json(base + 'closeout-readonly.json');
  assert.equal(closeout.guestScanOnceExists, false);
  assert.equal(closeout.taskAbsent, true);
  assert.deepEqual(closeout.remainingProcesses, []);
  assert.deepEqual(closeout.workspaceEntries.map(row => row.name).sort(), ['.mineru-runtime', '.sidecar-runtime']);
  for (const row of closeout.workspaceEntries) assert.equal(row.reparse, false);
});

test('an early scheduling ACK rejection and later natural task exit never become business success', () => {
  const early = json(base + 'original-scheduling-ack.json');
  assert.equal(early.status, 'SCHEDULING');
  assert.equal(early.dispatchAccepted, false);
  const submission = json(base + 'host-submission-failure.json');
  assert.equal(submission.status, 'SUBMISSION_FAILURE_PRESERVE_AND_OBSERVE_NO_RETRY');
  assert.equal(submission.hostBudgetConsumed, true);
  const wrapper = json(base + 'wrapper-complete.json');
  assert.equal(wrapper.runId, early.runId);
  assert.equal(wrapper.runManifestSha256, early.runManifestSha256);
  assert.equal(wrapper.dispatchAccepted, true);
  assert.equal(wrapper.status, 'COMPLETE');
  assert.equal(wrapper.processSucceeded, true);
  assert.equal(wrapper.cleanup, true);
  assert.equal(wrapper.businessPassed, false);
  assert.equal(wrapper.ocrPassed, false);
  assert.equal(wrapper.worker.naturalExit, true);
  assert.equal(wrapper.worker.exitCode, 0);
  assert.equal(wrapper.retryPerformed, false);
});
