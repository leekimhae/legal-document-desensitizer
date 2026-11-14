import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const base = new URL('../../artifacts/WB-08/r4-full-candidate-20261113/', import.meta.url);
const id = 'af522b62-023a-4a6f-8928-a5a343306d6d';
const prep = `business-preparation/${id}/`, seal = `business-run/${id}/`;
const observation = prep + 'observations/a2ed666e-dc09-401c-89a3-eb6f9a17ebb2/';
const supplement = prep + 'closeout-supplement/';
const bytes = path => readFileSync(new URL(path, base));
const json = path => JSON.parse(bytes(path));
const lines = path => bytes(path).toString('utf8').trim().split('\n').map(JSON.parse);
const sha = raw => createHash('sha256').update(raw).digest('hex');
const record = () => json('business-attempt-04-failure/evidence-manifest.json');

test('fourth attempt indexes each original stream, diagnostic, screenshot and sealed budget by exact bytes', () => {
  const index = record();
  const paths = [
    ...['result.json', 'events.jsonl', 'worker.json', 'wrapper.json', 'stdout.bin', 'stderr.bin'].map(name => observation + name),
    ...['mineru-diagnostics.jsonl', 'positive-marker.json', 'positive-imported.png', 'positive-running.png',
      'positive-terminal.png', 'positive-failure.png', 'token-probe.json', 'token-probe.stdout.bin',
      'token-probe.stderr.bin', 'runtime-inventory.json'].map(name => supplement + name),
    prep + 'closeout/closeout-readonly.json', prep + 'submission-result.json', prep + 'launch-manifest.json',
    ...['host-ledger.json', 'host-receipt.json', 'run-manifest.json'].map(name => seal + name),
  ];
  assert.deepEqual(index.entries.map(row => row.path).sort(), paths.sort());
  for (const row of index.entries) {
    const raw = bytes(row.path);
    assert.equal(row.bytes, raw.length, row.path); assert.equal(row.sha256, sha(raw), row.path);
  }
  const ledger = json(seal + 'host-ledger.json');
  assert.equal(index.runId, id); assert.equal(index.hostSealCommit, 'e00e40fa');
  assert.equal(index.hostLedgerSha256, 'c700c1b2ae780f96748a99a561a4eb8d966e77fd44c2c03f16fb9996c7e7a74e');
  assert.equal(index.hostLedgerSha256, sha(bytes(seal + 'host-ledger.json')));
  assert.equal(ledger.previousLedgerSha256, 'a7af31a3520cece145ab5aa649ebeae4020e9704d0eeddf964e169c2cff4f71e');
  assert.equal(ledger.receipt.runId, id); assert.equal(ledger.receipt.consumedBeforeLaunch, true);
  assert.equal(ledger.receiptSha256, sha(bytes(seal + 'host-receipt.json')));
  assert.equal(ledger.manifestSha256, sha(bytes(seal + 'run-manifest.json')));
  assert.deepEqual([index.attemptNumber, index.attemptLimit, index.remainingAttemptsAtCloseout], [4, 5, 1]);
  assert.deepEqual([ledger.attemptNumber, ledger.attemptLimit], [4, 5]);
});

test('six positive materials were imported, five succeeded and the two-page scan failed its fallback quality check', () => {
  const index = record(), result = json(observation + 'result.json'), marker = json(supplement + 'positive-marker.json');
  assert.equal(result.runId, id); assert.equal(result.status, 'IMPORT_PARSE_FAILED_REVIEW_REQUIRED');
  assert.equal(result.failure.code, 'PHASE_STOPPED_AFTER_POSITIVE_OUTCOME');
  assert.deepEqual(result.cases.map(row => row.group), ['positive']); assert.deepEqual(result.outcomes.map(row => row.group), ['positive']);
  const [outcome] = result.outcomes;
  assert.equal(outcome.workspaceId, marker.workspaceId); assert.equal(outcome.verdict, 'POSITIVE_PARSE_FAILED');
  assert.equal(outcome.batchState, 'failed'); assert.equal(outcome.batchErrorCode, 'INVALID_RESPONSE');
  assert.equal(marker.imported.length, 6); assert.equal(outcome.rows.length, 6);
  assert.deepEqual(outcome.rows.map(row => row.material.materialId).sort(), marker.imported.map(row => row.materialId).sort());
  assert.deepEqual(index.positiveBatch, { workspaceId: outcome.workspaceId, batchId: outcome.batchId,
    verdict: outcome.verdict, errorCode: outcome.batchErrorCode });
  assert.equal(outcome.rows.filter(row => row.state === 'succeeded').length, index.positiveSucceeded);
  assert.deepEqual([index.positiveImported, index.positiveSucceeded, index.positiveFailed], [6, 5, 1]);
  const failed = outcome.rows.filter(row => row.state === 'failed'); assert.equal(failed.length, 1);
  const [scan] = failed; assert.equal(scan.material.sha256, marker.scanSha256); assert.equal(scan.material.materialId, marker.materialId);
  assert.deepEqual(scan.failureCodes, ['INVALID_RESPONSE', 'MODEL_LOAD_FAILED']);
  assert.equal(scan.route.sample.pageCount, 2); assert.deepEqual(scan.route.sample.samplePages, [1, 2]);
  assert.deepEqual(scan.route.attempts.map(row => [row.engine, row.status, row.errorCode]), [
    ['mineru', 'failed', 'MODEL_LOAD_FAILED'], ['markitdown', 'quality-rejected', 'INVALID_RESPONSE'],
  ]);
  assert.deepEqual(scan.route.attempts[1].reasons, ['IMAGE_DOMINANT', 'NO_TEXT_LAYER']);
  assert.equal(index.scan.sha256, scan.material.sha256); assert.equal(index.scan.pageCount, scan.route.sample.pageCount);
  assert.deepEqual(index.scan.attempts, scan.route.attempts.map(({ engine, status, errorCode, reasons }) =>
    ({ engine, status, errorCode, ...(reasons ? { reasons } : {}) })));
  const diagnostics = lines(supplement + 'mineru-diagnostics.jsonl');
  const model = diagnostics.find(row => row.phase === 'worker-model-load' && row.outcome === 'failed');
  assert.equal(model.workspaceId, marker.workspaceId); assert.equal(model.jobId, scan.route.attempts[0].jobId);
  assert.deepEqual([model.code, model.errno, model.winerror], ['MODEL_LOAD_FAILED', 22, 1114]);
  assert.deepEqual(index.scan.modelLoad, { code: model.code, winerror: model.winerror, errno: model.errno });
  const inventory = json(supplement + 'runtime-inventory.json');
  assert.equal(inventory.diagnosticCopySha256, sha(bytes(supplement + 'mineru-diagnostics.jsonl')));
  assert.equal(inventory.diagnosticOriginalSha256, inventory.diagnosticCopySha256);
  assert.equal(index.packageDllPresenceFromInitialInventory, 'UNDETERMINED_WRONG_PATHS');
});

test('negative case was not started, fourth debit stayed consumed and all acceptance gates remained false at natural cleanup', () => {
  const index = record(), result = json(observation + 'result.json'), worker = json(observation + 'worker.json');
  const wrapper = json(observation + 'wrapper.json'), closeout = json(prep + 'closeout/closeout-readonly.json');
  const events = lines(observation + 'events.jsonl');
  const reserved = events.filter(row => row.event === 'attempt-reserved-before-parse-click');
  assert.deepEqual(reserved.map(row => row.group), ['positive']);
  assert.equal(closeout.guestScanOnceExists, true); assert.equal(closeout.guestNegativeOnceExists, false);
  assert.equal(index.negativeCaseStarted, false); assert.equal(index.hostBudgetConsumed, true);
  assert.deepEqual(result.lifecycle.map(row => row.event), ['window-closed', 'before-quit', 'will-quit']);
  assert.equal(events.at(-1).event, 'process-exit');
  assert.equal(result.processExit.code, 0); assert.equal(worker.naturalExit, true); assert.equal(worker.captureComplete, true);
  assert.equal(worker.exitCode, 0); assert.equal(wrapper.status, 'COMPLETE'); assert.equal(wrapper.cleanup, true);
  assert.equal(wrapper.processSucceeded, true); assert.equal(wrapper.retryPerformed, false); assert.deepEqual(wrapper.worker, worker);
  assert.equal(wrapper.businessPassed, false); assert.equal(wrapper.ocrPassed, false);
  assert.equal(closeout.runId, id); assert.equal(closeout.taskAbsent, true); assert.deepEqual(closeout.remainingProcesses, []);
  assert.equal(closeout.workspaceEntries.some(row => row.name === result.outcomes[0].workspaceId), true);
  assert.equal(result.pageReturnObservations[0].pageReturnCovered, false);
  assert.equal(index.businessPassed, false); assert.equal(index.ocrPassed, false); assert.deepEqual(index.gates, result.gates);
  for (const [key, value] of Object.entries(result.gates)) if (key !== 'phase') assert.equal(value, false, key);
});
