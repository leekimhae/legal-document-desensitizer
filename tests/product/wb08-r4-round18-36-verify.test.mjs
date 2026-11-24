import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {pin, sha} from '../../artifacts/WB-08/r4-round18-20261124-36/assemble.mjs';
import {criteria, evaluateB07, verifySettledScan, verifyWitness} from '../../artifacts/WB-08/r4-round18-20261124-36/checks.mjs';
import {validateOfflineResult} from '../../artifacts/WB-08/r4-round18-20261124-36/local-tools/network.mjs';
import {networkTask, run, steps, task} from '../../artifacts/WB-08/r4-round18-20261124-36/plan.mjs';

const root = new URL('../../artifacts/WB-08/r4-round18-20261124-36/', import.meta.url);
const raw = name => readFileSync(new URL(name, root));
const read = name => JSON.parse(raw(name).toString('utf8').replace(/^\uFEFF/u, ''));
const main = name => read('state/main/' + name);
const network = name => read('state/network/' + name);
const manifest = read('manifest.json');
const verification = read('execution-verification.json');
const terminal = main('result.json');
const final = main('final-readback.json');
const report = id => main('response-' + verification.sequence[id] + '.json').report;

test('R4-36 binds the explicit offline approval and both single dispatches to the approved manifest', () => {
  const manifestSha256 = '97bd6f839fdbde9f1cd996c56296e04b7b6153557308e182f2d1a641af6c8283';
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

test('R4-36 binds each completed checkpoint to the ordered plan and exact guest response', () => {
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

test('R4-36 keeps R4-27 operator evidence separate and verifies each reached live receipt', () => {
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

test('R4-36 binds the six materials, the two-page OCR input and the archived parse evidence', () => {
  const imported = main('step01-materials.json');
  assert.equal(imported.workspace.workspaceId, verification.workspaceId);
  assert.equal(imported.materials.length, 6);
  const settled = main('step02-settled-originals.json');
  assert.deepEqual(verifySettledScan(settled, imported, report('observe-parse'), manifest.scanFixture),
    main('step02-material06-ocr-audit.json'));
});

test('R4-36 settles the formerly failing safety-image render after a single invocation', () => {
  const id = 'step05-render';
  const render = report(id);
  assert.deepEqual(render.settled,
    {goal:'render', resultShown:true, busy:false, controlEnabled:true, alertCount:0});
  assert.deepEqual([render.status, render.submitted, render.actionId, render.workspaceId],
    ['INVOKED', true, id, verification.workspaceId]);
  const leaf = id + '.intent.json';
  assert.equal(final.files.filter(file => file.name === leaf).length, 1);
  assert.deepEqual(main('final-readback-files/' + leaf), render.intent);
  assert.equal(verification.checkpointCounts.B05.completed, verification.checkpointCounts.B05.planned);
});

test('R4-36 binds one native V1 confirmation and the guest publication inventory', () => {
  const id = 'step06-confirm-publication';
  const confirmation = verification.confirm[id];
  assert.equal(confirmation.seq, verification.sequence[id]);
  assert.deepEqual(confirmation.action, report(id));
  assert.deepEqual(confirmation.action, main('final-readback-files/' + id + '.intent.json'));
  assert.deepEqual([confirmation.action.actionId, confirmation.action.workspaceId], [id, verification.workspaceId]);
  assert.ok(['确定', 'OK'].includes(confirmation.action.control));
  assert.deepEqual(verification.publication, main('administrative-readback.json').publication);
  assert.equal(verification.publication.workspaceId, verification.workspaceId);
  assert.ok(verification.publication.versionDirectories > 0);
  assert.equal(verification.publication.versionManifests, verification.publication.versionDirectories);
  const pins = main('publication-v1-verified-pins.json');
  assert.equal(pins.workspaceId, verification.workspaceId);
  assert.match(pins.pointer.path, /^activation-v2\/successors\/next-[a-f0-9]{64}\.json$/u);
  assert.deepEqual([pins.body.length, pins.signature.matches, pins.signature.manifestDigest], [6, 1, pins.manifest.sha256]);
  assert.equal(pins.ledger.path, '04_审计与恢复/release-signatures.jsonl');
  const operator = read('state/operator/publication-evidence.json');
  for (const {file} of Object.values(operator.checks)) {
    const attachment = read('state/operator/evidence/' + file);
    assert.deepEqual([attachment.releaseId, attachment.workspaceId, attachment.operatorResult],
      [pins.releaseId, pins.workspaceId, 'PASS']);
  }
});

test('R4-36 keeps V1 and V2 UI proof distinct from unavailable server refusal audit', () => {
  const dir = fileURLToPath(new URL('state/operator/', root));
  const verdict = evaluateB07(dir, verification.workspaceId);
  const {v1, v2} = verdict;
  assert.equal(v1, main('publication-v1-verified-pins.json').releaseId);
  assert.notEqual(v1, v2);
  assert.deepEqual(verdict, {status:'BACKEND_UNVERIFIED', ui:'VERIFIED', v1, v2});
  assert.deepEqual(verification.b07, verdict);
  assert.equal(verification.checkpoints.B07, 'BACKEND_UNVERIFIED');
  const evidence = name => read('state/operator/evidence/' + name + '.json');
  assert.equal(evidence('b07-expired-ui-observation').elapsedMs, 306000);
  const cleared = evidence('b07-superseded-ui-v1-read-content-cleared');
  assert.equal(cleared.clearCauseIsolated, false);
  assert.ok(Date.parse(cleared.grantExpiredApproxUtc) < Date.parse(cleared.publicationConfirmedUtc));
});

test('R4-36 stops on the first recovery opener fault without an acknowledgement or next request', () => {
  assert.deepEqual([verification.overall, verification.main.hostFault, verification.main.checkpointCount, terminal.requests],
    ['STOPPED', 'R18_TERMINAL_STOP', 75, 94]);
  assert.deepEqual([terminal.status, terminal.fault.stage, terminal.fault.phase, terminal.fault.code],
    ['STOPPED', 'open-recovery', 'open-picker', 'R18_REOPEN_OPEN_PICKER_FAILED']);
  assert.deepEqual(terminal.fault.readbackDiagnostics, {uiReadAttempts:36, uiTransientReads:36});
  const request = {run, id:'open-recovery', seq:94};
  assert.deepEqual(main('final-readback-files/request-94.json'), request);
  assert.deepEqual(verification.faultReadback, {request, responsePresent:false, acknowledgementPresent:false,
    intentPresent:false, nextRequestPresent:false});
  assert.deepEqual([verification.main.operatorRequests, verification.main.operatorWitnesses.length], [8, 8]);
  assert.deepEqual(verification.checkpointCounts.B08, {completed:2, planned:16});
  assert.deepEqual(verification.checkpointCounts.B09, {completed:0, planned:19});
  assert.equal(verification.evidence['state/operator/vault-created.json'], undefined);
});

test('R4-36 records normal process exit and independently proves all scoped tasks absent', () => {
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

test('R4-36 preserves protection snapshots and binds every archived evidence file', () => {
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
