import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {join, relative} from 'node:path';
import test from 'node:test';
import {pin, read, root, sha} from '../../artifacts/WB-08/r4-round18-20261124-33/assemble.mjs';
import {run, task, networkTask, steps, priorWitnessIds} from '../../artifacts/WB-08/r4-round18-20261124-33/plan.mjs';
import {criteria, transition, verifySettledScan, verifyWitness} from '../../artifacts/WB-08/r4-round18-20261124-33/checks.mjs';
import {offlineEvidence} from '../../artifacts/WB-08/r4-round18-20261124-33/local-tools/network.mjs';

const manifestSha256 = '67b32f77daf525d46f01321cd370cdbf3953c2fa35fa9296ac7ce710d58ab329';
const main = join(root, 'state/main');
const receipt = name => read(join(main, name));
const archive = () => read(join(root, 'execution-verification.json'));

test('R4-33 used the approved manifest, one dispatch and a prior clean offline precheck', () => {
  assert.equal(sha(readFileSync(join(root, 'manifest.json'))), manifestSha256);
  const approval = read(join(root, 'authorization.json'));
  assert.deepEqual([approval.run, approval.manifestSha256, approval.maxDispatches], [run, manifestSha256, 1]);
  assert.deepEqual(approval.vmwareCable, {disconnected:true, source:'USER_CONFIRMED_THIS_TURN'});
  assert.deepEqual(receipt('dispatch.claim'), {run, task, manifestSha256});
  const {result, bytes} = offlineEvidence(manifestSha256);
  assert.equal(result.status, 'R18_OFFLINE_CONTEXT_PASS');
  assert.equal(receipt('staged.json').offlineSha, sha(bytes));
  assert.deepEqual([archive().main.dispatches, archive().network.dispatches], [1, 1]);
});

test('R4-33 completed checkpoints bind the ordered stages and returned evidence', () => {
  const runs = readdirSync(main).filter(name => /^completed-.*\.json$/u.test(name)).map(receipt)
    .sort((first, second) => first.seq - second.seq);
  const index = archive();
  assert.deepEqual(index.completed, runs.map(({id}) => id));
  assert.deepEqual(index.completed, steps.slice(0, runs.length).map(({id}) => id));
  assert.equal(index.main.checkpointCount, runs.length);
  assert.equal(Object.values(index.checkpointCounts).reduce((sum, row) => sum + row.completed, 0), runs.length);
  assert.deepEqual(Object.values(index.checkpointCounts).map(row => row.completed), [4,3,15,16,13,5,0,0,0]);
  for (const {seq, id, sha256, run: runId} of runs) {
    const name = `response-${seq}.json`;
    const response = receipt(name);
    assert.deepEqual([runId, response.run, response.seq, response.id], [run, run, seq, id]);
    assert.equal(sha(readFileSync(join(main, name))), sha256);
    assert.equal(transition(id, response.report), 'advance');
  }
});

test('R4-33 binds the six parsed materials, the allowed two-page OCR and the idle manual withdrawal', () => {
  const index = archive();
  const {scanFixture} = read(join(root, 'manifest.json'));
  const imported = receipt('step01-materials.json');
  const observed = receipt(`response-${index.sequence['observe-parse']}.json`).report;
  assert.equal(observed.materials.length, 6);
  assert.deepEqual(verifySettledScan(receipt('step02-settled-originals.json'), imported, observed, scanFixture),
    receipt('step02-material06-ocr-audit.json'));
  const revoke = receipt(`response-${index.sequence['step04-manual-revoke']}.json`).report;
  assert.deepEqual(revoke.settled, {goal:'review-idle', resultShown:true, busy:false, controlEnabled:true, alertCount:0});
});

test('R4-33 keeps the six carried B01–B05 confirmations separate from any live B06–B09 receipts', () => {
  const index = archive();
  const manifest = read(join(root, 'manifest.json'));
  assert.deepEqual(manifest.archive.run27.priorCoverage.operatorWitnesses.map(row => row.id), priorWitnessIds);
  assert.ok(priorWitnessIds.every(id => !index.completed.includes(id)));
  const accepted = index.completed.filter(id => Object.hasOwn(criteria, id));
  assert.deepEqual(index.main.operatorWitnesses, accepted);
  assert.equal(index.main.operatorRequests, 0);
  for (const id of accepted) {
    assert.deepEqual(verifyWitness(join(root, 'state/operator'), id, index.workspaceId), receipt(`${id}.json`));
  }
});

test('R4-33 proved the fixed suggestion receipt and settled the whole guest preview before publication', () => {
  const index = archive();
  const goals = {'step05-suggestion':'suggestion', 'step05-plan':'plan', 'step05-render':'render',
    'step05-text':'text', 'step05-unconfirmed-check':'unconfirmed', 'step05-confirm':'confirm', 'step05-readiness':'readiness'};
  assert.deepEqual(Object.keys(index.preview), Object.keys(goals));
  assert.equal(index.sequence['step05-suggestion'], 72);
  for (const [id, goal] of Object.entries(goals)) {
    const response = receipt(`response-${index.sequence[id]}.json`);
    assert.equal(response.report.actionId, id);
    assert.equal(response.report.submitted, true);
    assert.deepEqual(response.report.settled, {goal, resultShown:true, busy:false, controlEnabled:true, alertCount:0});
    assert.deepEqual(index.preview[id], {seq:response.seq, status:'INVOKED', settled:response.report.settled});
  }
  assert.ok(index.sequence['step05-readiness'] < index.sequence['step06-plan']);
});

test('request 88 stopped before confirming publication, with no version, ACK or next request', () => {
  const index = archive();
  const terminal = receipt('result.json');
  assert.deepEqual([index.overall, index.main.hostFault, terminal.status, terminal.requests],
    ['STOPPED', 'R18_TERMINAL_STOP', 'STOPPED', 88]);
  assert.deepEqual([terminal.fault.stage, terminal.fault.phase, terminal.fault.code],
    ['step06-confirm-publication', 'publish-dialog', 'R18_PUBLISH_DIALOG_NOT_READY']);
  assert.deepEqual(index.faultReadback, {request:{run, id:'step06-confirm-publication', seq:88}, responsePresent:false,
    ackPresent:false, intentPresent:false, quickIntentPresent:false, nextRequestPresent:false});
  const publish = receipt('response-87.json').report;
  const plan = receipt('response-86.json').report;
  assert.deepEqual(publish.intent, receipt('final-readback-files/step06-publish.intent.json'));
  assert.deepEqual(index.publication, {workspaceId:index.workspaceId, planSeq:86, publishSeq:87, planToPublishMs:306642,
    versionDirectories:0, versionManifests:0, currentPointerPresent:false});
  assert.equal(Date.parse(publish.intent.utc)-Date.parse(plan.intent.utc), index.publication.planToPublishMs);
});

test('R4-33 terminal evidence proves cooperative exits and separate verification of task removal', () => {
  const [initial] = receipt('result.json').closes;
  assert.deepEqual([initial.status, initial.closeCalls, initial.normalCloseRequested, initial.forceUsed, initial.exitProof],
    ['UNKNOWN', 1, false, false, null]);
  assert.deepEqual(archive().main.initialClose, initial);
  const firstInspection = receipt('cooperative-close.json');
  assert.deepEqual([firstInspection.closeCalls, firstInspection.cancelMethod, firstInspection.closeError],
    [0, null, 'CLOSE_CANCEL_UNAVAILABLE']);
  const close = receipt('cooperative-dismiss.json');
  assert.deepEqual(archive().main.cooperativeClose, close);
  assert.deepEqual([close.status, close.closeCalls, close.forceUsed, close.normalCloseRequested,
    close.remainingChecked, close.remaining, close.cancelMethod],
  ['CLOSED', 1, false, true, true, [], 'WIN32_OWNED_MODAL_WM_CLOSE']);
  assert.deepEqual(close.ownedWindows, [{class:'#32770', originalConfirmMatches:0, acceleratorCancelMatches:0,
    exactPromptNodes:1, prompt:true, enabledButtons:0, acceleratorConfirmMatches:0, cancelCount:0}]);
  const original = receipt('guest-product-bound.json');
  assert.deepEqual([close.exitProof.source, close.exitProof.checked, close.exitProof.exited, close.exitProof.pid, close.exitProof.startedUtc],
    ['GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE', true, true, original.mainPid, original.startedUtc]);
  const final = receipt('final-readback.json');
  assert.deepEqual(final.tasks, [{task, remaining:false}, {task:networkTask, remaining:false}]);
  const extra = [['cooperative-close','CLOSE','close-bound-product.ps1'],
    ['cooperative-dismiss','DISMISS','dismiss-bound-publication.ps1']];
  assert.deepEqual(final.closeTasks, extra.map(([, kind]) => ({task:`WB08-R4-ROUND18-${kind}-20261124-33`, remaining:false})));
  for (const [stem, kind, leaf] of extra) {
    const xml = readFileSync(join(main, `${stem}-task.xml`));
    assert.deepEqual(receipt(`${stem}-task-cleanup.json`), {task:`WB08-R4-ROUND18-${kind}-20261124-33`,
      remaining:false, forceUsed:false, xmlSha256:sha(xml)});
    const args = /-EncodedCommand ([A-Za-z0-9+/=]+)<\/Arguments>/u.exec(xml.toString('utf8'))?.[1];
    const bootstrap = Buffer.from(args, 'base64').toString('utf16le');
    assert.ok(bootstrap.includes(leaf));
    assert.ok(bootstrap.includes(sha(readFileSync(join(main, leaf)))));
  }
  assert.deepEqual(final.candidateProcesses, []);
  assert.deepEqual(receipt('cleanup.json'), {task, remaining:false, forceUsed:false,
    xmlSha256:sha(readFileSync(join(main, 'task.xml')))});
  for (const {name, bytes, sha256} of final.files) {
    assert.deepEqual(pin(readFileSync(join(main, 'final-readback-files', name))), {bytes, sha256});
  }
});

test('R4-33 protects the frozen trees and binds all archived files to their SHA-256', () => {
  const state = join(root, 'state');
  const audit = receipt('protection-comparison.json');
  assert.equal(audit.host, 'MATCH');
  assert.deepEqual(audit.guest, receipt('result.json').protection);
  assert.ok(['MATCH', 'ATTRIBUTED_STARTUP_REGION_INPUT_CLEANUP'].includes(audit.guest.status));
  for (const [name, hash] of Object.entries(audit.hashes)) {
    assert.equal(sha(readFileSync(join(main, `${name}.json`))), hash);
  }
  const index = archive();
  assert.deepEqual([index.run, index.manifestSha256], [run, manifestSha256]);
  const expected = ['authorization.json', ...readdirSync(state, {recursive:true, withFileTypes:true})
    .filter(entry => entry.isFile()).map(entry => relative(root, join(entry.parentPath, entry.name))
      .replaceAll('\\', '/'))].sort();
  assert.deepEqual(Object.keys(index.evidence).sort(), expected);
  for (const name of expected) assert.equal(sha(readFileSync(join(root, name))), index.evidence[name]);
});
