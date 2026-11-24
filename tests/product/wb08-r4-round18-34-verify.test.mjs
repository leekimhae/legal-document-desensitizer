import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {pin, sha} from '../../artifacts/WB-08/r4-round18-20261124-34/assemble.mjs';
import {criteria, verifySettledScan, verifyWitness} from '../../artifacts/WB-08/r4-round18-20261124-34/checks.mjs';
import {validateOfflineResult} from '../../artifacts/WB-08/r4-round18-20261124-34/local-tools/network.mjs';
import {networkTask, run, steps, task} from '../../artifacts/WB-08/r4-round18-20261124-34/plan.mjs';

const root = new URL('../../artifacts/WB-08/r4-round18-20261124-34/', import.meta.url);
const raw = name => readFileSync(new URL(name, root));
const read = name => JSON.parse(raw(name).toString('utf8').replace(/^\uFEFF/u, ''));
const main = name => read('state/main/' + name);
const network = name => read('state/network/' + name);
const manifest = read('manifest.json');
const verification = read('execution-verification.json');
const terminal = main('result.json');
const final = main('final-readback.json');
const report = id => main('response-' + verification.sequence[id] + '.json').report;

test('R4-34 binds the explicit offline approval and both single dispatches to the approved manifest', () => {
  const manifestSha256 = '073c34ae04eb9fc0d9465dcdda1543c15715167424085b9b055e45ccf06cb688';
  assert.equal(sha(raw('manifest.json')), manifestSha256);
  assert.deepEqual([verification.run, verification.manifestSha256, verification.network.dispatches, verification.main.dispatches],
    [run, manifestSha256, 1, 1]);
  assert.deepEqual(read('authorization.json'), {run, manifestSha256, approvedFullR4:true, fullR4Allowed:true, ocrAllowed:true,
    maxOcr:1, maxDispatches:1, vmwareCable:{disconnected:true, source:'USER_CONFIRMED_THIS_TURN'}});
  assert.deepEqual(main('dispatch.claim'), {run, task, manifestSha256});
  assert.deepEqual(network('dispatch.claim.json'), {run, task:networkTask, manifestSha256});
  assert.equal(validateOfflineResult(network('network-result.json')).status, 'R18_OFFLINE_CONTEXT_PASS');
  for (const bridge of [verification.bridge, verification.mainBridge]) {
    assert.deepEqual([bridge.state, bridge.vmAuthdService], ['READY','Running']);
    assert.ok(Date.parse(bridge.expiresAt) > Date.parse(bridge.observedAt));
  }
});

test('R4-34 binds each completed checkpoint to the ordered plan and exact guest response', () => {
  const {completed, sequence, checkpointCounts} = verification;
  assert.deepEqual(completed, steps.slice(0, completed.length).map(step => step.id));
  let previous = 0;
  for (const id of completed) {
    const seq = sequence[id];
    assert.ok(seq > previous && seq <= terminal.requests);
    previous = seq;
    const leaf = 'response-' + seq + '.json';
    const response = main(leaf);
    assert.deepEqual([response.run, response.id, response.seq], [run, id, seq]);
    assert.deepEqual(main('completed-' + id + '.json'), {run, id, seq, sha256:sha(raw('state/main/' + leaf))});
  }
  assert.equal(verification.main.checkpointCount, completed.length);
  assert.equal(verification.main.firstIncomplete, steps[completed.length]?.id ?? null);
  assert.equal(Object.values(checkpointCounts).reduce((sum, row) => sum + row.completed, 0), completed.length);
  assert.equal(Object.values(checkpointCounts).reduce((sum, row) => sum + row.planned, 0), steps.length);
});

test('R4-34 keeps R4-27 operator evidence separate and verifies each reached live receipt', () => {
  const inherited = manifest.archive.run27.priorCoverage.operatorWitnesses;
  assert.equal(inherited.length, 6);
  assert.equal(steps.filter(step => step.witness).length, 13);
  for (const {id} of inherited) {
    assert.ok(!steps.some(step => step.id === id));
    assert.ok(!Object.hasOwn(verification.evidence, 'state/operator/' + id + '.json'));
  }
  const witnessIds = verification.completed.filter(id => Object.hasOwn(criteria, id));
  assert.deepEqual(witnessIds, verification.main.operatorWitnesses);
  const dir = fileURLToPath(new URL('state/operator/', root));
  for (const id of witnessIds) assert.deepEqual(verifyWitness(dir, id, verification.workspaceId), main(id + '.json'));
});

test('R4-34 binds the six materials, the two-page OCR input and the archived parse evidence', () => {
  const imported = main('step01-materials.json');
  assert.equal(imported.workspace.workspaceId, verification.workspaceId);
  assert.equal(imported.materials.length, 6);
  const settled = main('step02-settled-originals.json');
  assert.deepEqual(verifySettledScan(settled, imported, report('observe-parse'), manifest.scanFixture),
    main('step02-material06-ocr-audit.json'));
});

test('R4-34 stops at the first actor focus fault before writing an enterprise plan intent', () => {
  assert.deepEqual([verification.overall, terminal.status, terminal.requests, verification.main.hostFault],
    ['STOPPED', 'STOPPED', 57, 'R18_TERMINAL_STOP']);
  assert.deepEqual([terminal.fault.stage, terminal.fault.phase, terminal.fault.code],
    ['step04-enterprise-plan', 'batch-actor', 'R18_EDIT_NOT_FOCUSED']);
  assert.equal(verification.main.checkpointCount, 28);
  assert.equal(verification.sequence['step04-buyer-confirm'], 56);
  assert.equal(report('step04-buyer-confirm').status, 'SUBMITTED');
  const request = {run, id:'step04-enterprise-plan', seq:57};
  assert.deepEqual(main('final-readback-files/request-57.json'), request);
  assert.deepEqual(verification.faultReadback, {request, responsePresent:false, acknowledgementPresent:false,
    intentPresent:false, nextRequestPresent:false});
  assert.equal(final.nextRequestPresent, false);
  assert.deepEqual(verification.confirm, {});
  assert.equal(verification.main.operatorRequests, 0);
  assert.equal(verification.checkpointCounts.B06.completed, 0);
});

test('R4-34 records normal process exit and independently proves all scoped tasks absent', () => {
  assert.deepEqual([terminal.run, verification.main.closeStatus, terminal.closes.length], [run, 'CLOSED', verification.main.closes.length]);
  assert.ok(terminal.closes.length > 0);
  for (const close of terminal.closes) {
    assert.deepEqual([close.status, close.closeCalls, close.normalCloseRequested, close.forceUsed, close.remainingChecked, close.remaining],
      ['CLOSED', 1, true, false, true, []]);
    assert.deepEqual([close.exitProof.checked, close.exitProof.exited, close.exitProof.source],
      [true, true, 'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE']);
    assert.ok(Date.parse(close.exitProof.exitUtc) >= Date.parse(close.exitProof.startedUtc));
  }
  assert.deepEqual(final.tasks, [{task, remaining:false}, {task:networkTask, remaining:false}]);
  assert.deepEqual([final.relatedTasks, final.candidateProcesses], [[], []]);
  for (const [dir, name] of [['main', task], ['network', networkTask]]) {
    assert.deepEqual(read('state/' + dir + '/cleanup.json'),
      {task:name, remaining:false, forceUsed:false, xmlSha256:sha(raw('state/' + dir + '/task.xml'))});
  }
});

test('R4-34 preserves protection snapshots and binds every archived evidence file', () => {
  const comparison = main('protection-comparison.json');
  assert.deepEqual(comparison.guest, terminal.protection);
  assert.equal(sha(raw('state/main/protection-comparison.json')), verification.protection.comparisonSha256);
  assert.deepEqual([comparison.host, comparison.guest.status], [verification.protection.host, verification.protection.guest]);
  for (const key of ['before', 'after', 'guest-before', 'guest-after']) {
    assert.equal(comparison.hashes[key], sha(raw('state/main/' + key + '.json')));
  }
  assert.equal(comparison.hashes['guest-before'] === comparison.hashes['guest-after'], terminal.protectionUnchanged);
  assert.equal(comparison.hashes.before === comparison.hashes.after, comparison.host === 'MATCH');
  const files = ['authorization.json', ...readdirSync(new URL('state/', root), {recursive:true, withFileTypes:true})
    .filter(entry => entry.isFile())
    .map(entry => path.relative(fileURLToPath(root), path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'))];
  assert.deepEqual(files.sort(), Object.keys(verification.evidence).sort());
  for (const [name, expected] of Object.entries(verification.evidence)) assert.equal(sha(raw(name)), expected, name);
  for (const {name, bytes, sha256} of final.files) assert.deepEqual(pin(raw('state/main/final-readback-files/' + name)), {bytes, sha256});
});
