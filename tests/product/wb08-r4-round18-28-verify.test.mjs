import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { criteria, verifySettledScan, verifyWitness } from '../../artifacts/WB-08/r4-round18-20261123-28/checks.mjs';
import { priorWitnessIds } from '../../artifacts/WB-08/r4-round18-20261123-28/plan.mjs';
import { validateOfflineResult } from '../../artifacts/WB-08/r4-round18-20261123-28/local-tools/network.mjs';

const root = fileURLToPath(new URL('../../artifacts/WB-08/r4-round18-20261123-28/', import.meta.url));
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

test('R4-28 was approved for one dispatch in each phase on the locked manifest', () => {
  assert.equal(manifestSha256, '49e88f4d50191ee7e05d1aa53f12143eee882b966ad9b513b638d1b01db86745');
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

test('six materials and the original two-page OCR source were verified for the fresh case', () => {
  const imported = main('step01-materials.json');
  const settled = main('step02-settled-originals.json');
  assert.equal(imported.workspace.workspaceId, archive.workspaceId);
  assert.equal(imported.materials.length, 6);
  assert.equal(archive.parse.navigation, 'RETURNED_TO_02');
  assert.equal(archive.parse.intendedActivations, 1);
  assert.equal(archive.parse.completedResultsVerified, 6);
  const audit = verifySettledScan(settled, imported, report('observe-parse'), manifest.scanFixture);
  assert.equal(audit.pages, 2);
  assert.deepEqual(audit, main('step02-material06-ocr-audit.json'));
});

test('the first fault stopped before planning or publishing and records the missing reviewer gate handle', () => {
  assert.equal(archive.overall, 'STOPPED');
  assert.deepEqual(archive.checkpoints, {
    B01: 'SETUP_COMPLETE', B02: 'SETUP_COMPLETE', B03: 'SETUP_COMPLETE', B04: 'SETUP_COMPLETE',
    B05: 'SETUP_COMPLETE', B06: 'PARTIAL', B07: 'NOT_RUN', B08: 'NOT_RUN', B09: 'NOT_RUN',
  });
  assert.deepEqual([archive.main.requests, archive.main.checkpointCount, archive.main.firstIncomplete,
    archive.main.fault.phase, archive.main.fault.code, archive.main.hostFault],
  [71, 53, 'step06-reviewer', 'release-ready', 'R18_ENGINE_WINDOW_CHANGED', 'R18_TERMINAL_STOP']);
  assert.deepEqual(archive.faultReadback, {
    request: { run, id: 'step06-reviewer', seq: 71 },
    responsePresent: false, ackPresent: false, intentPresent: false, quickIntentPresent: false, nextRequestPresent: false,
  });
  assert.equal(sequence['step06-plan'], undefined);
  assert.equal(sequence['step06-publish'], undefined);
  const importProduct = main('step01-materials.json').product;
  assert.equal(importProduct.mainPid, archive.main.closes[0].pid);
  assert.equal(Object.hasOwn(importProduct, 'handle'), false);
  assert.match(bytes('payload/runner/review-ui.ps1').toString('utf8'), /product=\$proof\.product/u);
  assert.match(bytes('payload/runner/preview-ui.ps1').toString('utf8'),
    /NativeWindowHandle -ne \$EngineScope\.product\.handle\)\{throw 'R18_ENGINE_WINDOW_CHANGED'\}/u);
});

test('the archived protection snapshots match and both task removals have independent verification', () => {
  assert.equal(sha('state/main/before.json'), sha('state/main/after.json'));
  assert.equal(sha('state/main/guest-before.json'), sha('state/main/guest-after.json'));
  assert.deepEqual(main('guest-before.json').flatEvidenceFiles, net('network-result.json').flatEvidenceFiles);
  assert.deepEqual(main('administrative-readback.json').candidateProcesses, []);
  const terminal = main('result.json');
  assert.equal(terminal.protectionUnchanged, true);
  assert.ok(terminal.closes.length);
  for (const close of terminal.closes) assert.deepEqual(
    [close.status, close.closeCalls, close.forceUsed, close.remaining, close.exitProof.exited], ['CLOSED', 1, false, [], true]);
  for (const [branch, taskName, cleanup] of [['main', task, main('cleanup.json')], ['network', networkTask, net('cleanup.json')]]) {
    assert.deepEqual(cleanup, { task: taskName, remaining: false, forceUsed: false, xmlSha256: sha('state/' + branch + '/task.xml') });
  }
  assert.deepEqual(main('final-readback.json').tasks, [{ task, remaining: false }, { task: networkTask, remaining: false }]);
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
