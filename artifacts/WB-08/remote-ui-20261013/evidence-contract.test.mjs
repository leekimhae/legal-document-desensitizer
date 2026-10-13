import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const base = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(base, '../../..');
const read = (path) => readFileSync(resolve(base, path));
const json = (path) => JSON.parse(read(path).toString('utf8').replace(/^\uFEFF/, ''));

test('received screenshot copies retain their measured bytes and SHA-256', () => {
  const manifest = json('screenshot-manifest.json');
  assert.equal(manifest.files.length, 15);
  assert.equal(new Set(manifest.files.map((file) => file.path)).size, 15);
  for (const file of manifest.files) {
    assert.match(file.path, /^screenshots\/[a-z0-9-]+\.png$/);
    const bytes = read(file.path);
    assert.equal(bytes.length, file.bytes, file.path);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256, file.path);
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', file.path);
  }
});

test('normal text PDF communication failure is retained with its actual evidence scope', () => {
  const run = json('observed-run.json');
  assert.equal(run.failure.materialName, 'text-chinese.pdf');
  assert.equal(run.failure.materialNameEvidence, 'user-confirmed');
  assert.equal(run.failure.mode, 'auto');
  assert.equal(run.failure.errorCode, 'TRANSPORT_ERROR');
  assert.equal(run.failure.durationMs, 33371);
  assert.equal(run.failure.completedAt, '2026-10-13T03:35:03.391Z');
  assert.equal(run.failure.finalEngine, null);
  assert.equal(run.failure.sample, null);
  assert.equal(run.failure.rootCause, null);
  assert.equal(run.failure.remoteRouteJsonReceived, true);
  assert.equal(run.failure.failureStage, 'sampling');
  assert.ok(json('screenshot-manifest.json').files.some((file) => file.path === run.failure.screenshot));
});

test('received route binds the exact failed screenshot and prepared normal PDF without proving root cause', () => {
  const receipt = json('diagnostics/route-receipt.json');
  const bytes = read('diagnostics/route.json');
  assert.equal(bytes.length, receipt.bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), receipt.sha256);
  const route = JSON.parse(bytes.toString('utf8'));
  const run = json('observed-run.json');
  const fixture = json('../preparation-20261011/fixture-manifest.json').files.find((file) => file.path === 'fixtures/mixed/text-chinese.pdf');
  assert.equal(route.sourceSha256, fixture.sha256);
  for (const key of ['errorCode', 'durationMs', 'completedAt', 'finalEngine', 'sample', 'failureStage']) {
    assert.equal(route[key], run.failure[key], key);
  }
  assert.equal(route.status, 'failed');
  assert.deepEqual(route.attempts, []);
  assert.equal(route.workspaceId, receipt.workspaceId);
  assert.equal(route.materialId, receipt.materialId);
  assert.equal(route.routeJobId, receipt.routeJobId);
  assert.equal(receipt.rootCause, null);
  assert.equal(receipt.targetDiagnosticsReceived, true);
});

test('target diagnosis is byte-bound and nine matching files do not overstate environment or cleanup', () => {
  const receipt = json('diagnostics/target-diagnosis-receipt.json');
  const raw = read('diagnostics/target-diagnosis.json');
  assert.equal(raw.length, receipt.raw.bytes);
  assert.equal(createHash('sha256').update(raw).digest('hex'), receipt.raw.sha256);
  const report = JSON.parse(raw.toString('utf8'));
  const files = [...report.files, ...report.pythonAdjacentFiles];
  assert.equal(files.length, 9); assert.equal(receipt.fileComparison.matched, 9);
  for (const file of files) {
    const match = receipt.fileComparison.files.find((row) => row.relative === file.relative);
    assert.equal(match.zipBytes, file.bytes); assert.equal(match.zipSha256, file.sha256);
  }
  assert.equal(report.os.BuildNumber, '18362'); assert.equal(report.token.administrator, false);
  assert.equal(report.collectionIssues[0].id, 'NoMatchingEventsFound,Microsoft.PowerShell.Commands.GetWinEventCommand');
  assert.equal(receipt.rootCause, null);
  for (const key of ['functionalAcceptance', 'cleanEnvironmentVerified', 'offlineVerified', 'distributionAllowed', 'productionReady']) assert.equal(receipt[key], false);
  assert.equal(receipt.fileComparison.wholeArchiveHashRemeasuredToday, false);
});

test('remote online observations do not close clean, offline, functional or distribution gates', () => {
  const run = json('observed-run.json');
  assert.equal(run.environment.userReportedCleanMachine, true);
  assert.equal(run.environment.remoteOperation, true);
  assert.equal(run.environment.networkConnected, true);
  for (const key of ['cleanEnvironmentVerified', 'offlineVerified', 'functionalAcceptance',
    'formalAcceptance', 'distributionAllowed', 'productionReady', 'wb09HandoffReady']) {
    assert.equal(run.gates[key], false, key);
  }
  assert.equal(run.package.sha256, json('../preparation-20261011/package-identity.json').archive.sha256);
});

test('second text PDF failure stays separate without promoting trace correlation to exact route identity or cleanup', () => {
  const retry = json('diagnostics/pdf-retry-observation.json');
  assert.equal(retry.materialName, 'text-chinese.pdf');
  assert.equal(retry.materialNameEvidence, 'visible-in-screenshot');
  assert.equal(retry.completedAt, '2026-10-13T05:34:09.974Z');
  assert.equal(retry.durationMs, 32710);
  assert.equal(retry.errorCode, 'TRANSPORT_ERROR');
  assert.equal(retry.mode, 'auto'); assert.equal(retry.status, 'failed');
  assert.equal(retry.historyCount, 2);
  assert.equal(retry.previousCompletedAt, json('observed-run.json').failure.completedAt);
  assert.equal(retry.previousDurationMs, json('observed-run.json').failure.durationMs);
  assert.equal(retry.failureStage, null); assert.equal(retry.rootCause, null);
  assert.equal(retry.txtImportObserved, 'doc-08.txt');
  assert.equal(retry.matchingTraceReceived, true); assert.equal(retry.diagnosticEntryVerified, true);
  for (const key of ['routeJsonReceived', 'cleanupVerified',
    'functionalAcceptance', 'distributionAllowed', 'productionReady']) assert.equal(retry[key], false);
  assert.ok(json('screenshot-manifest.json').files.some((file) => file.path === retry.screenshot));
});

test('complete retry trace binds worker early exit and reported cleanup without naming an unobserved root cause', () => {
  const receipt = json('diagnostics/pdf-retry-trace/receipt.json');
  const bytes = read('diagnostics/pdf-retry-trace/' + receipt.raw.path);
  assert.equal(bytes.length, receipt.raw.bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), receipt.raw.sha256);
  const events = bytes.toString('utf8').trimEnd().split('\n').map(JSON.parse);
  assert.equal(events.length, 696); assert.equal(events.length, receipt.raw.records);
  assert.deepEqual(events.map((event) => event.sequence), events.map((_, index) => index + 1));
  assert.equal(events[0].event, 'entry-verified');
  assert.equal(events.at(-1).event, 'observer-stopped');
  const target = json('trace-launcher/target.json');
  assert.equal(events[0].entrySha256, target.entrySha256);
  assert.equal(events[0].packageManifestSha256, target.packageManifestSha256);
  for (const spawn of events.filter((event) => event.source === 'process' && event.event === 'spawn')) {
    const processEvents = events.filter((event) => event.source === 'process' && event.instanceId === spawn.instanceId);
    assert.deepEqual(processEvents.map((event) => event.event), ['spawn', 'exit', 'close']);
    assert.equal(processEvents[1].exitCode, 0); assert.equal(processEvents[2].exitCode, 0);
  }
  const host = events.filter((event) => event.source === 'host' && event.instanceId === receipt.workerJob.instanceId);
  assert.deepEqual(host.map((event) => event.event), ['prepared', 'started', 'exited', 'cleaned']);
  assert.ok(host.every((event) => event.jobId === receipt.workerJob.jobId));
  assert.equal(host[1].pid, receipt.workerJob.pid);
  assert.equal(host[2].exitCode, 2); assert.equal(host[2].stderrBytes, 0); assert.equal(host[2].treeReaped, true);
  assert.equal(Date.parse(host[2].atUtc) - Date.parse(host[1].atUtc), 116);
  assert.equal(Date.parse(receipt.screenshotCompletedAtUtc) - Date.parse(host[3].atUtc), 42);
  assert.equal(host[3].runtimeAclRemoved, true); assert.equal(host[3].profileDeleted, true);
  assert.equal(events.filter((event) => event.source === 'worker').length, 0);
  assert.equal(events.filter((event) => event.source === 'observer').length, 0);
  assert.equal(receipt.rootCause, null);
  for (const key of ['diagnosticLauncherRevisionVerified', 'cleanupIndependentlyVerified', 'functionalAcceptance',
    'distributionAllowed', 'productionReady']) assert.equal(receipt[key], false);
});

test('target bootstrap harness failure retains its raw report and cannot become a Python phase or cleanup result', () => {
  const receipt = json('diagnostics/bootstrap-target-v3/receipt.json');
  for (const file of receipt.raw) {
    const bytes = read('diagnostics/bootstrap-target-v3/' + file.path);
    assert.equal(bytes.length, file.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256);
  }
  const report = json('diagnostics/bootstrap-target-v3/target-report.json');
  const intent = json('diagnostics/bootstrap-target-v3/target-intent.json');
  assert.equal(report.runId, receipt.runId); assert.equal(intent.runId, receipt.runId);
  assert.equal(report.profileName, receipt.profileName); assert.equal(report.ownedRoot, receipt.ownedRoot);
  assert.equal(intent.status, 'intent'); assert.equal(intent.cleanupVerified, false);
  assert.equal(report.localSynthetic, false); assert.equal(report.status, 'incomplete');
  assert.equal(report.failureCode, 'HARNESS_FAILED'); assert.equal(report.phase, null); assert.equal(report.harness, null);
  assert.equal(report.ownedProcessCount, null); assert.equal(report.ownedRootRemoved, false);
  const manifest = json('bootstrap-probe/runtime-manifest.json');
  assert.deepEqual(report.copiedFiles, manifest.entries);
  assert.equal(receipt.rootCause, null);
  for (const key of ['pythonPhaseDetermined', 'exceptionDetailsReceived', 'cleanupVerified',
    'functionalAcceptance', 'distributionAllowed', 'productionReady']) assert.equal(receipt[key], false);
});

test('four target startup traces retain raw bytes and never become PDF or cleanup passes', () => {
  const receipt = json('diagnostics/trace-startup/receipt.json');
  assert.equal(receipt.files.length, 4);
  assert.equal(new Set(receipt.files.map((file) => file.path)).size, 4);
  assert.deepEqual(receipt.files.map((file) => file.records), [172, 172, 76, 172]);
  for (const file of receipt.files) {
    const bytes = read('diagnostics/trace-startup/' + file.path);
    assert.equal(bytes.length, file.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256);
    const events = bytes.toString('utf8').trimEnd().split('\n').map(JSON.parse);
    assert.equal(events.length, file.records);
    assert.deepEqual(events.map((event) => event.sequence), events.map((_, index) => index + 1));
    assert.equal(Date.parse(events[0].atUtc), Date.parse(file.firstAtUtc));
    assert.equal(Date.parse(events.at(-1).atUtc), Date.parse(file.lastAtUtc));
    assert.equal(events.filter((event) => event.event === 'entry-verified').length, file.entryVerified);
    assert.equal(events.filter((event) => event.event === 'product-entry-loaded').length, file.productEntryLoaded);
    assert.deepEqual(events.filter((event) => event.event === 'recovered').map((event) => event.jobs), [0, 0]);
    for (const [program, prefix] of [['PathBroker', 'pathBroker'], ['SidecarHost', 'sidecarHost']]) {
      for (const action of ['spawn', 'close']) {
        assert.equal(events.filter((event) => event.program === program && event.event === action).length,
          file[prefix + action[0].toUpperCase() + action.slice(1)]);
      }
    }
    assert.ok(events.filter((event) => ['exit', 'close'].includes(event.event)).every((event) => event.exitCode === 0));
    assert.equal(events.filter((event) => event.source === 'host' && event.event !== 'recovered').length, 0);
    assert.equal(events.filter((event) => event.source === 'worker').length, 0);
    assert.equal(events.filter((event) => event.event === 'observer-stopped').length, file.observerStopped);
    assert.equal(file.observerStopped, 0);
  }
  assert.equal(receipt.files[2].pathBrokerSpawn - receipt.files[2].pathBrokerClose, 3);
  assert.equal(receipt.rootCause, null);
  for (const key of ['userConfirmedNewWindowVisible', 'capturedHostWorkerJob', 'originalPdfFailureReproduced',
    'cleanupVerified', 'functionalAcceptance', 'distributionAllowed', 'productionReady']) assert.equal(receipt[key], false);
});

test('all 24 original actions remain represented without turning UI-only observations into passes', () => {
  const plan = json('../preparation-20261011/acceptance-plan.json');
  const run = json('observed-run.json');
  assert.deepEqual(run.steps.map((step) => step.id), plan.steps.map((step) => step.id));
  assert.equal(run.steps.length, 24);
  assert.ok(plan.steps.every((step) => step.status === 'NOT_RUN'));
  assert.equal(run.steps.filter((step) => step.status === 'FAILED').length, 1);
  assert.equal(run.steps.find((step) => step.id === 'text-pdf-route').status, 'FAILED');
  assert.ok(run.steps.every((step) => ['OBSERVED_PARTIAL', 'FAILED', 'NOT_RUN'].includes(step.status)));
  const counts = Object.fromEntries(['OBSERVED_PARTIAL', 'FAILED', 'NOT_RUN'].map((status) =>
    [status, run.steps.filter((step) => step.status === status).length]));
  assert.deepEqual(run.results, { formalPassed: 0, observedPartial: counts.OBSERVED_PARTIAL,
    failed: counts.FAILED, notRun: counts.NOT_RUN });
});

test('current handoff documents identify the observed failure and retain the preparation history', () => {
  for (const path of ['README.md', 'docs/verification/WB-08-验收.md',
    'docs/WorkBuddy交付收口任务书.md', 'docs/产品设计与分阶段任务书.md']) {
    const source = readFileSync(resolve(root, path), 'utf8');
    assert.ok(/TRANSPORT_ERROR/.test(source), path);
    assert.ok(/distributionAllowed=false/.test(source), path);
  }
  const receipt = readFileSync(resolve(root, 'docs/verification/WB-08-验收.md'), 'utf8');
  assert.match(receipt, /2026-10-11 准备快照/);
  assert.match(receipt, /33,371/);
});
