import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {join, relative} from 'node:path';
import test from 'node:test';
import {pin, read, root, sha} from '../../artifacts/WB-08/r4-round18-20261123-31/assemble.mjs';
import {run, task, networkTask, steps} from '../../artifacts/WB-08/r4-round18-20261123-31/plan.mjs';
import {transition, verifySettledScan} from '../../artifacts/WB-08/r4-round18-20261123-31/checks.mjs';
import {offlineEvidence} from '../../artifacts/WB-08/r4-round18-20261123-31/local-tools/network.mjs';

const manifestSha256 = 'd1dd17c5707938309f0aa4a53d0a87757383c232ce5fb31ab90e228992dbb9eb';
const main = join(root, 'state/main');
const receipt = name => read(join(main, name));

test('R4-31 binds the single approved dispatch to the cleaned-up offline precheck', () => {
  assert.equal(sha(readFileSync(join(root, 'manifest.json'))), manifestSha256);
  const approval = read(join(root, 'authorization.json'));
  assert.deepEqual([approval.run, approval.manifestSha256, approval.maxDispatches], [run, manifestSha256, 1]);
  assert.deepEqual(approval.vmwareCable, {disconnected: true, source: 'USER_CONFIRMED_THIS_TURN'});
  assert.deepEqual(receipt('dispatch.claim'), {run, task, manifestSha256});
  const {result, bytes} = offlineEvidence(manifestSha256);
  assert.equal(result.status, 'R18_OFFLINE_CONTEXT_PASS');
  assert.equal(receipt('staged.json').offlineSha, sha(bytes));
  assert.equal(read(join(root, 'state/network/cleanup.json')).task, networkTask);
});

test('R4-31 host accepted exactly the ordered B01–B03 prefix and entered no operator gate', () => {
  const names = readdirSync(main);
  const completions = names.filter(name => /^completed-.*\.json$/u.test(name))
    .map(receipt).sort((left, right) => left.seq - right.seq);
  const readback = receipt('host-fault-readback.json');
  assert.equal(completions.length, 22);
  assert.deepEqual(completions.map(({id}) => id), steps.slice(0, 22).map(({id}) => id));
  assert.deepEqual(readback.completed, completions.map(({id, seq}) => ({id, seq})));
  assert.deepEqual(readback.lastAccepted, {id: 'snapshot', seq: 48});
  assert.equal(steps[22].id, 'step04-name-confirm');
  for (const {seq, id, sha256, run: runId} of completions) {
    const name = `response-${seq}.json`;
    const response = receipt(name);
    assert.deepEqual([runId, response.run, response.seq, response.id], [run, run, seq, id]);
    assert.equal(sha(readFileSync(join(main, name))), sha256);
    assert.equal(transition(id, response.report), 'advance');
  }
  assert.equal(readback.operatorPauses, 0);
  for (const name of names.filter(name => /^response-\d+\.json$/u.test(name))) {
    assert.notEqual(receipt(name).report?.status, 'AWAITING_EVIDENCE');
  }
});

test('R4-31 six-material terminal parse and two-page OCR are tied to the locked inputs', () => {
  const {scanFixture} = read(join(root, 'manifest.json'));
  const imported = receipt('step01-materials.json');
  const observed = receipt('response-28.json').report;
  assert.equal(observed.materials.length, 6);
  assert.equal(observed.workspaceId, imported.workspace.workspaceId);
  assert.deepEqual(verifySettledScan(receipt('step02-settled-originals.json'), imported, observed, scanFixture),
    receipt('step02-material06-ocr-audit.json'));
});

test('R4-31 binds the first failed fetch separately from the subsequent stop failure', () => {
  const incident = receipt('transport-incident.json');
  const {firstReadFailure, driverStopFailure, cooperativeStopFailure} = incident.receipts;
  assert.equal(incident.run, run);
  assert.equal(incident.forceUsed, false);
  assert.equal(incident.bridgeState, 'READY');
  assert.equal(incident.vmListedAsRunning, true);
  assert.equal(firstReadFailure.action, 'fetch-file');
  assert.equal(driverStopFailure.action, 'stage-file');
  assert.equal(cooperativeStopFailure.action, 'run-guest');
  assert.ok(Date.parse(firstReadFailure.time) < Date.parse(driverStopFailure.time));
  assert.ok(Date.parse(driverStopFailure.time) < Date.parse(cooperativeStopFailure.time));
  for (const failure of Object.values(incident.receipts)) {
    assert.equal(sha(readFileSync(join(main, failure.file))), failure.sha256);
    const {action, response} = receipt(failure.file);
    assert.deepEqual([action, response.ok, response.error, response.data.exitCode, response.time],
      [failure.action, false, 'VMWARE_COMMAND_FAILED', -1, failure.time]);
    assert.equal(response.data.output, failure.message);
    assert.match(failure.message, /The virtual machine is not powered on/u);
  }
  assert.deepEqual(receipt('host-fault-readback.json').firstFailure, firstReadFailure);
});

test('R4-31 terminal failure was a guest acknowledgement timeout after request 49', () => {
  const recovery = receipt('transport-service-recovery.json');
  assert.equal(recovery.vmAuthdService, 'Running');
  assert.equal(receipt('transport-reachability-final.json').ok, false);
  const reachable = receipt('transport-reachability-after-service.json');
  assert.deepEqual([reachable.ok, reachable.data.exitCode, reachable.data.output], [true, 0, 'The file exists.']);
  const stop = receipt('stop-recovery.json');
  assert.deepEqual([stop.run, stop.task, stop.taskState, stop.forceUsed], [run, task, 'Ready', false]);
  assert.deepEqual([stop.beforeResultPresent, stop.beforeStopPresent, stop.cooperativeStopWritten], [true, false, false]);
  assert.deepEqual([stop.request49Present, stop.response49Present, stop.ack49Present, stop.request50Present],
    [true, true, false, false]);

  const terminal = receipt('result.json');
  assert.deepEqual([terminal.run, terminal.status, terminal.requests], [run, 'STOPPED', 49]);
  assert.deepEqual([terminal.fault.stage, terminal.fault.phase, terminal.fault.code],
    ['step04-name-confirm', 'ack', 'R18_REQUEST_TIMEOUT']);
  const final = receipt('final-readback.json');
  assert.equal(final.sequence, 49);
  assert.equal(final.nextRequestPresent, false);
  const names = new Set(final.files.map(({name}) => name));
  assert.ok(names.has('request-49.json') && names.has('response-49.json'));
  assert.ok(!names.has('ack-49.json') && !names.has('stop.json'));
  for (const {name, bytes, sha256} of final.files) {
    assert.deepEqual(pin(readFileSync(join(main, 'final-readback-files', name))), {bytes, sha256});
  }
  const request = receipt('final-readback-files/request-49.json');
  const response = receipt('final-readback-files/response-49.json');
  assert.deepEqual([request.run, request.id, request.seq], [run, terminal.fault.stage, 49]);
  assert.deepEqual([response.run, response.id, response.seq], [run, terminal.fault.stage, 49]);
  const {status, submitted: {intent}} = response.report;
  assert.deepEqual([status, intent.status, intent.actionId], ['SUBMITTED', 'INVOKED', terminal.fault.stage]);
  assert.deepEqual(intent.intent, receipt('final-readback-files/step04-name-confirm.intent.json'));
});

test('R4-31 proves cooperative process exit and independently checks removal of both bound tasks', () => {
  const terminal = receipt('result.json');
  assert.equal(terminal.closes.length, 1);
  const [close] = terminal.closes;
  assert.deepEqual([close.status, close.normalCloseRequested, close.closeCalls, close.forceUsed, close.remainingChecked],
    ['CLOSED', true, 1, false, true]);
  assert.deepEqual(close.remaining, []);
  assert.deepEqual([close.exitProof.source, close.exitProof.checked, close.exitProof.exited],
    ['GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE', true, true]);
  assert.equal(close.exitProof.pid, receipt('step01-materials.json').product.mainPid);
  assert.deepEqual(receipt('administrative-readback.json').candidateProcesses, []);
  assert.deepEqual(receipt('final-readback.json').tasks, [{task, remaining: false}, {task: networkTask, remaining: false}]);
  assert.deepEqual(receipt('cleanup.json'), {
    task, remaining: false, forceUsed: false, xmlSha256: sha(readFileSync(join(main, 'task.xml'))),
  });
});

test('R4-31 host and guest protection match and every archived evidence hash can be checked', () => {
  const directory = join(root, 'state');
  const audit = receipt('protection-comparison.json');
  assert.equal(audit.host, 'MATCH');
  assert.equal(audit.guest.status, 'MATCH');
  assert.equal(audit.guest.rawUnchanged, true);
  assert.deepEqual(audit.guest, receipt('result.json').protection);
  assert.deepEqual(receipt('host-after-transport.json'), receipt('before.json'));
  for (const [name, hash] of Object.entries(audit.hashes)) {
    assert.equal(sha(readFileSync(join(main, `${name}.json`))), hash);
  }
  const index = read(join(root, 'execution-verification.json'));
  assert.deepEqual([index.run, index.manifestSha256, index.overall], [run, manifestSha256, 'STOPPED']);
  const expectedFiles = ['authorization.json', ...readdirSync(directory, {recursive: true, withFileTypes: true})
    .filter(entry => entry.isFile()).map(entry => relative(root, join(entry.parentPath, entry.name))
      .replaceAll('\\', '/'))].sort();
  assert.deepEqual(Object.keys(index.evidence).sort(), expectedFiles);
  for (const name of expectedFiles) assert.equal(sha(readFileSync(join(root, name))), index.evidence[name]);
});
