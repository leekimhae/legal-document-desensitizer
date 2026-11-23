import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { criteria, verifySettledScan, verifyWitness } from '../../artifacts/WB-08/r4-round18-20261123-29/checks.mjs';
import { priorWitnessIds } from '../../artifacts/WB-08/r4-round18-20261123-29/plan.mjs';
import { validateOfflineResult } from '../../artifacts/WB-08/r4-round18-20261123-29/local-tools/network.mjs';

const root = fileURLToPath(new URL('../../artifacts/WB-08/r4-round18-20261123-29/', import.meta.url));
const bytes = name => readFileSync(join(root, name));
const read = name => JSON.parse(bytes(name));
const sha = name => createHash('sha256').update(bytes(name)).digest('hex');
const main = name => read('state/main/' + name);
const net = name => read('state/network/' + name);
const manifest = read('manifest.json');
const archive = read('execution-verification.json');
const { run, task, networkTask, businessSteps } = manifest;
const { manifestSha256, sequence } = archive;
const report = id => main('response-' + sequence[id] + '.json').report;

test('R4-29 was approved for one dispatch in each phase on the locked manifest', () => {
  assert.equal(manifestSha256, 'ce2317b36e9201e7bd5cbf249604e5e4fa0beee09bc9e8b3305887478ae3926e');
  assert.equal(sha('manifest.json'), manifestSha256);
  assert.deepEqual(read('authorization.json'), { run, manifestSha256, approvedFullR4: true, fullR4Allowed: true,
    ocrAllowed: true, maxOcr: 1, maxDispatches: 1, vmwareCable: { disconnected: true, source: 'USER_CONFIRMED_THIS_TURN' } });
  assert.deepEqual(net('dispatch.claim.json'), { run, task: networkTask, manifestSha256 });
  assert.deepEqual(main('dispatch.claim'), { run, task, manifestSha256 });
  for (const name of ['bridge-offline-ready.json', 'bridge-main-ready.json']) {
    const bridge = read('state/' + name);
    assert.equal(bridge.state, 'READY');
    assert.ok(Date.parse(bridge.expiresAt) - Date.parse(bridge.checkedAt) >= 45 * 60000);
  }
  assert.equal(validateOfflineResult(net('network-result.json')).status, 'R18_OFFLINE_CONTEXT_PASS');
});

test('completed checkpoints form an ordered prefix of the locked driver and bind the exact responses', () => {
  const { completed } = archive;
  assert.deepEqual(completed, businessSteps.slice(0, completed.length).map(step => step.id));
  let previous = 0;
  for (const id of completed) {
    const seq = sequence[id];
    assert.ok(seq > previous);
    const file = 'response-' + seq + '.json';
    assert.deepEqual(main('completed-' + id + '.json'), { run, id, seq, sha256: sha('state/main/' + file) });
    const response = main(file);
    assert.deepEqual([response.run, response.id, response.seq], [run, id, seq]);
    previous = seq;
  }
  assert.equal(completed.length, archive.main.checkpointCount);
  assert.equal(businessSteps[completed.length]?.id ?? null, archive.main.firstIncomplete);
});

test('historical confirmations stay bound to R4-27 and active receipts only cover reached B06–B09 checkpoints', () => {
  const { priorCoverage } = manifest.archive.run27;
  assert.deepEqual(priorCoverage.operatorWitnesses.map(row => row.id), priorWitnessIds);
  assert.equal(businessSteps.filter(step => step.witness).length, 13);
  assert.ok(priorWitnessIds.every(id => !businessSteps.some(step => step.id === id)));
  const requests = readdirSync(join(root, 'state/main'))
    .filter(name => /^response-\d+\.json$/u.test(name))
    .map(main).filter(row => row.report?.status === 'AWAITING_EVIDENCE');
  assert.equal(requests.length, archive.main.operatorRequests);
  assert.equal(requests.length, 0);
  for (const { id, report: response } of requests) {
    assert.ok(Object.hasOwn(criteria, id));
    assert.equal(response.workspaceId, archive.workspaceId);
    if (sequence[id]) assert.deepEqual(verifyWitness(join(root, 'state/operator'), id, archive.workspaceId), main(id + '.json'));
  }
});

test('the product exited normally and both task removals have independent verification', () => {
  assert.equal(sha('state/main/before.json'), sha('state/main/after.json'));
  assert.deepEqual(main('guest-before.json').flatEvidenceFiles, net('network-result.json').flatEvidenceFiles);
  assert.deepEqual(main('administrative-readback.json').candidateProcesses, []);
  const terminal = main('result.json');
  assert.equal(terminal.protectionUnchanged, false);
  assert.ok(terminal.closes.length);
  for (const close of terminal.closes) assert.deepEqual(
    [close.status, close.closeCalls, close.forceUsed, close.remaining, close.exitProof.exited], ['CLOSED', 1, false, [], true]);
  for (const [branch, taskName, cleanup] of [['main', task, main('cleanup.json')], ['network', networkTask, net('cleanup.json')]]) {
    assert.deepEqual(cleanup, { task: taskName, remaining: false, forceUsed: false, xmlSha256: sha('state/' + branch + '/task.xml') });
  }
  assert.deepEqual(main('final-readback.json').tasks, [{ task, remaining: false }, { task: networkTask, remaining: false }]);
  assert.deepEqual(main('cleanup-authorization-check.json'), { run, task, action: 'UNREGISTER_BOUND_READY_TASK',
    closed: true, protectionUnchanged: false, forceUsed: false, remaining: false });
});

test('the first fault is the publish button readiness timeout after successful reviewer binding and plan invocation', () => {
  assert.equal(archive.overall, 'STOPPED');
  assert.deepEqual(archive.checkpoints, {
    B01: 'SETUP_COMPLETE', B02: 'SETUP_COMPLETE', B03: 'SETUP_COMPLETE', B04: 'SETUP_COMPLETE',
    B05: 'SETUP_COMPLETE', B06: 'PARTIAL', B07: 'NOT_RUN', B08: 'NOT_RUN', B09: 'NOT_RUN',
  });
  assert.deepEqual([archive.main.requests, archive.main.checkpointCount, archive.main.firstIncomplete,
    archive.main.fault.phase, archive.main.fault.code, archive.main.hostFault],
  [73, 55, 'step06-publish', 'release-ready', 'R18_ENGINE_CONTROL_TIMEOUT', 'R18_TERMINAL_STOP']);
  assert.equal(report('step06-reviewer').value, 'WB08-final-001');
  assert.equal(report('step06-plan').status, 'INVOKED');
  assert.equal(report('step06-plan').submitted, true);
  assert.deepEqual(archive.main.fault.readbackDiagnostics, {
    uiReadAttempts: 1101, uiTransientReads: 0, engineMatches: 1, engineEnabled: 0, engineOffscreen: 0,
    engineAlertCount: 0, enginePlanBlocked: false, enginePlanReady: false,
    enginePlanControlEnabled: false, engineReviewerPresent: true,
  });
  assert.deepEqual(archive.faultReadback, {
    request: { run, id: 'step06-publish', seq: 73 },
    responsePresent: false, ackPresent: false, intentPresent: false, quickIntentPresent: false, nextRequestPresent: false,
  });
});

test('all six source materials and the two-page OCR result are tied to the fresh case', () => {
  const imported = main('step01-materials.json');
  assert.equal(imported.materials.length, 6);
  assert.equal(imported.workspace.workspaceId, archive.workspaceId);
  assert.equal(archive.parse.intendedActivations, 1);
  const audit = verifySettledScan(main('step02-settled-originals.json'), imported, report('observe-parse'), manifest.scanFixture);
  assert.equal(audit.pages, 2);
  assert.deepEqual(audit, main('step02-material06-ocr-audit.json'));
});

test('the guest mismatch is isolated to three removed files and their region-input directory in the prior case', () => {
  const comparison = main('protection-comparison.json');
  assert.deepEqual([comparison.host, comparison.guest], ['MATCH', 'MISMATCH']);
  assert.deepEqual(comparison.differingFields, ['existingCases']);
  assert.deepEqual(Object.keys(comparison.hashes).sort(), ['after', 'before', 'guest-after', 'guest-before']);
  for (const [name, hash] of Object.entries(comparison.hashes)) assert.equal(sha('state/main/' + name + '.json'), hash);
  assert.notEqual(comparison.hashes['guest-before'], comparison.hashes['guest-after']);
  assert.equal(archive.protection.comparisonSha256, sha('state/main/protection-comparison.json'));
  const { existingCases: before, ...beforeOther } = main('guest-before.json');
  const { existingCases: after, ...afterOther } = main('guest-after.json');
  assert.deepEqual(afterOther, beforeOther);
  const [changed] = comparison.changedCases;
  assert.equal(comparison.changedCases.length, 1);
  assert.equal(win32.basename(changed.caseRoot), '318f60f4-cedc-4013-a209-8bf6a02ced95');
  assert.deepEqual(before.filter(row => row.root !== changed.caseRoot), after.filter(row => row.root !== changed.caseRoot));
  const prior = before.find(row => row.root === changed.caseRoot);
  const final = after.find(row => row.root === changed.caseRoot);
  assert.ok(prior && final);
  assert.equal(changed.directories.removed.length, 1);
  const [region] = changed.directories.removed;
  assert.equal(win32.basename(region.path), 'region-input');
  assert.deepEqual(changed.files.removed.map(row => win32.basename(row.path)).sort(),
    ['index.json', 'page-0001-0001.png', 'page-0001-0002.png']);
  assert.ok(changed.files.removed.every(row => win32.dirname(row.path) === region.path));
  for (const kind of ['directories', 'files']) {
    assert.deepEqual(changed[kind].added, []);
    assert.deepEqual(changed[kind].changed, []);
    const removed = new Set(changed[kind].removed.map(row => row.path));
    assert.deepEqual(prior[kind].filter(row => removed.has(row.path)), changed[kind].removed);
    const sorted = rows => rows.toSorted((a, b) => a.path.localeCompare(b.path, 'en'));
    assert.deepEqual(sorted(final[kind]), sorted(prior[kind].filter(row => !removed.has(row.path))));
  }
});

test('every archived evidence file is bound by its SHA-256 and final guest readback', () => {
  const files = ['authorization.json', ...readdirSync(join(root, 'state'), { recursive: true })
    .map(name => ('state/' + name).replaceAll('\\', '/')).filter(name => statSync(join(root, name)).isFile())].sort();
  assert.deepEqual(Object.keys(archive.evidence).sort(), files);
  for (const name of files) assert.equal(archive.evidence[name], sha(name));
  for (const row of main('final-readback.json').files) {
    const name = 'state/main/final-readback-files/' + row.name;
    assert.equal(bytes(name).length, row.bytes);
    assert.equal(sha(name), row.sha256);
  }
});
