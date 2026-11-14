import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import test from 'node:test';

const root = new URL('../../artifacts/WB-08/r4-full-candidate-20261113/', import.meta.url);
const bytes = path => readFileSync(new URL(path, root));
const json = path => JSON.parse(bytes(path));
const sha = value => createHash('sha256').update(value).digest('hex');
const base = 'business-attempt-03-failure/';

test('third attempt preserves raw failure evidence and the five-attempt consumed chain', () => {
  const record = json(base + 'evidence-manifest.json');
  assert.equal(record.attemptNumber, 3); assert.equal(record.attemptLimit, 5);
  assert.equal(record.entries.length, 12);
  for (const row of record.entries) {
    const raw = bytes(base + row.path);
    assert.equal(raw.length, row.bytes); assert.equal(sha(raw), row.sha256);
  }
  const path = 'business-run/' + record.runId + '/host-ledger.json';
  const ledger = json(path);
  assert.equal(sha(bytes(path)), record.hostLedgerSha256);
  assert.equal(ledger.receipt.attemptNumber, 3);
  assert.equal(ledger.receipt.attemptLimit, 5);
  assert.equal(ledger.receipt.consumedBeforeLaunch, true);
  assert.equal(record.hostBudgetConsumed, true);
  for (const key of ['functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady']) assert.equal(record[key], false);
});

test('third attempt passed preload and bridge checks but never created cases or started OCR', () => {
  const result = json(base + 'result.json');
  assert.equal(result.status, 'IMPORT_PARSE_FAILED_REVIEW_REQUIRED');
  assert.equal(result.failure.code, 'PRODUCTION_APP_NAME');
  assert.deepEqual(result.appIdentity, { name: 'Electron', version: '44.1.1' });
  assert.equal(result.failure.details.actual, 'Electron');
  assert.equal(result.failure.details.expected, '法律文书脱敏助手');
  assert.equal(result.failure.details.operator, 'strictEqual');
  assert.deepEqual(result.cases, []); assert.deepEqual(result.controls, []);
  assert.deepEqual(result.arrangedChoosers, []);
  assert.equal(result.token.tokenElevation, false);
  assert.equal(result.processExit.code, 0);
  const events = bytes(base + 'events.jsonl').toString().trim().split('\n').map(line => JSON.parse(line));
  const bridge = events.findIndex(row => row.event === 'production-preload-bridge-observed');
  const failed = events.findIndex(row => row.event === 'phase-failed');
  assert.ok(bridge >= 0 && failed > bridge);
  assert.equal(events.some(row => row.event === 'attempt-reserved-before-parse-click'), false);
});

test('third task exited naturally and cleanly with empty runtime directories retained', () => {
  const wrapper = json(base + 'wrapper-complete.json'), closeout = json(base + 'closeout-readonly.json');
  assert.equal(wrapper.status, 'COMPLETE'); assert.equal(wrapper.cleanup, true);
  assert.equal(wrapper.worker.naturalExit, true); assert.equal(wrapper.worker.exitCode, 0);
  assert.equal(wrapper.businessPassed, false); assert.equal(wrapper.ocrPassed, false);
  assert.equal(closeout.taskAbsent, true); assert.deepEqual(closeout.remainingProcesses, []);
  assert.equal(closeout.guestScanOnceExists, false); assert.equal(closeout.guestNegativeOnceExists, false);
  assert.deepEqual(closeout.workspaceEntries.map(row => row.name).sort(), ['.mineru-runtime', '.sidecar-runtime']);
  for (const row of closeout.workspaceEntries) { assert.equal(row.reparse, false); assert.equal(row.immediateChildren, 0); }
});
