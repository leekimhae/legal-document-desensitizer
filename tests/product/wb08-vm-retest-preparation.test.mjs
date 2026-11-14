import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readCentralDirectory, readEntry } from '../../tools/portable/zip-read.mjs';
import { validateRunManifest } from '../../tools/wb08/vm-full-batch/policy.mjs';

const base = 'artifacts/WB-08/r4-full-candidate-20261113/business-preparation/0466d015-a0b3-42a4-a184-a899bf231901/';
const bytes = name => readFileSync(base + name);
const json = name => JSON.parse(bytes(name));
const sha = data => createHash('sha256').update(data).digest('hex');
// This is an immutable historical deployment. Later QA fixes must not rewrite it.
const deployedCommit = 'c50f9a8a';
const deployedBytes = path => execFileSync('git', ['show', deployedCommit + ':' + path]);

test('new preparation binds repaired sources and the exact eleven-member packet', () => {
  const packet = json('entrypoint-packet.json'), manifest = validateRunManifest(json('run-manifest.json'));
  const launch = json('launch-manifest.json');
  assert.notEqual(manifest.runId, 'd8434752-3f46-4f49-828e-ca6ae05f81bb');
  assert.equal(packet.runId, manifest.runId);
  assert.equal(packet.runManifestSha256, sha(bytes('run-manifest.json')));
  assert.equal(launch.runManifestSha256, packet.runManifestSha256);
  assert.equal(packet.launchManifestSha256, sha(bytes('launch-manifest.json')));
  assert.equal(sha(bytes('business-entrypoint.zip')), packet.zip.sha256);
  assert.equal(readCentralDirectory(base + 'business-entrypoint.zip').length, 11);
  for (const row of packet.entries) {
    const entry = readEntry(base + 'business-entrypoint.zip', row.path);
    assert.equal(entry.sha256, row.sha256); assert.equal(entry.bytes, row.bytes);
    assert.equal(entry.crcAgrees, true); assert.equal(entry.sizeAgrees, true);
    if (row.path.startsWith('tools/')) assert.equal(sha(deployedBytes(row.path)), row.sha256);
  }
  assert.equal(manifest.driverFiles['main.mjs'], 'f5aa4eabd56e42ba4ef36926ea5afee3b9ee99e92ffbbb339cf7cece8be50987');
  assert.equal(manifest.driverFiles['policy.mjs'], 'aa4249527eb38a4de9e3cd480e02f4eab60cf1958fa2e48e99afd101398047a7');
  assert.equal(packet.wrapperSha256, '08c5e1f16edadc9bdcc73b636a6a73bd1d3b36ae30f0fa06a0ab6cde3737f4ba');
  assert.equal(manifest.attemptBudget, 1);
});

test('real guest readback proves deployment and plan only, with no execution claims', async () => {
  const guest = json('guest-entrypoint-ready.json'), packet = json('entrypoint-packet.json');
  assert.equal(guest.status, 'ENTRYPOINT_DEPLOYED_PLAN_VERIFIED_EXECUTION_BLOCKED');
  assert.equal(guest.machine, 'DESKTOP-NTBK127');
  for (const key of ['runId', 'runManifestSha256', 'launchManifestSha256', 'wrapperSha256']) assert.equal(guest[key], packet[key]);
  assert.deepEqual(guest.entries, packet.entries);
  assert.equal(guest.sourceCount, 8);
  assert.ok(guest.taskCommandCharacters < 25000);
  const local = json('local-plan-proof-final.json'), manifest = json('run-manifest.json');
  assert.equal(guest.taskCommandCharacters, local.taskCommandCharacters);
  assert.equal(local.deployParseErrors, 0);
  assert.deepEqual(guest.inputs, manifest.inputs.map(({ relativePath, bytes, sha256 }) => ({ relativePath, bytes, sha256 })));
  assert.deepEqual(guest.prerequisites, Object.entries(manifest.prerequisites).map(([name, row]) => ({ name, sha256: row.sha256 })));
  const execution = json('deployment-ast.json');
  assert.equal(execution.success, true); assert.equal(execution.error, null);
  assert.equal(execution.scriptSha256, sha(bytes('deploy-plan-only.ps1')));
  for (const key of ['schedulerInvoked', 'businessStarted', 'ocr', 'budgetConsumed', 'executionReady']) assert.equal(guest[key], false);
  for (const key of ['taskAbsent', 'hostReceiptAbsent', 'guestBudgetAbsent', 'claimAbsent']) assert.equal(guest[key], true);
  const historicalPolicy = await import('data:text/javascript;base64,' + deployedBytes('tools/wb08/vm-full-batch/policy.mjs').toString('base64'));
  assert.throws(() => historicalPolicy.validateWorkspaceEntries(guest.workspaceEntries, [], false), /PREEXISTING_WORKSPACE_OR_CREATION_RESIDUE/u);
});

test('preparation preserves consumed authority and exposes both execution blockers', () => {
  const prep = json('preparation.json');
  assert.equal(prep.oldLedger.sha256, 'cceac7023d30a680da1f1d296a9f4baeeb1b4564ea651076a9681bcaceb291f5');
  assert.equal(prep.oldLedger.preserved, true);
  assert.deepEqual(prep.executionBlockers, ['BUDGET_ALREADY_CONSUMED', 'PREEXISTING_WORKSPACE_OR_CREATION_RESIDUE']);
  for (const key of ['executionReady', 'approvalPresent', 'newBudgetConsumed', 'businessStarted', 'ocrInvoked', 'functionalAcceptance']) assert.equal(prep[key], false);
  for (const name of ['approval.json', 'host-receipt.json', 'host-ledger.json']) assert.equal(existsSync(base + name), false);
  assert.equal(prep.guestReceiptSha256, sha(bytes('guest-entrypoint-ready.json')));
});
