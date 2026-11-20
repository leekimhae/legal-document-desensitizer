import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {
  assertCloseProof, assertDispatchProof, digest, planCollection, run, sourceBytePins, taskCommand, verifyClosure,
} from '../../artifacts/WB-08/p2-sixteenth-20261120/local-tools/prepare.mjs';

const root = new URL('../../artifacts/WB-08/p2-sixteenth-20261120/', import.meta.url);
const diagnostic = new URL(`${run}/`, root);
const received = new URL('received/', diagnostic);
const tools = new URL('tools/', diagnostic);
const networkRoot = new URL('network-prerequisite/', root);
const bytes = (directory, name) => fs.readFileSync(new URL(name, directory));
const json = (directory, name) => JSON.parse(bytes(directory, name));
const manifestSha256 = '84d1d5d3c681d1c9d9713e670361d4fac374b0b79883b03f501cb780d78d7bb7';
const mainTask = 'WB08-P2-READINESS-DIAG-20261120-16';
const networkTask = 'WB08-P2-SIXTEENTH-NETWORK-20261120-16';

test('the verified offline precheck and original tool closure preceded the single dispatch', () => {
  const authorization = json(root, 'authorization.json');
  const deployment = json(root, 'deployment-binding.json');
  const network = json(networkRoot, 'network-result.json');
  const cleanup = json(networkRoot, 'cleanup.json');
  const preDispatch = json(root, 'host-pre-dispatch.json');
  const report = verifyClosure(fileURLToPath(tools));
  const config = json(tools, 'config.json');
  const manifest = json(tools, 'manifest.json');
  const task = taskCommand(config, report.manifestSha256, manifest.files.find(row => row.name === 'diagnose.ps1').sha256);
  const dispatch = json(diagnostic, 'run-dispatch.claim.json');
  const stage = json(diagnostic, 'stage-complete.json');

  assert.deepEqual(authorization, {run, approvedSingleDiagnostic: true, notR18: true, p3Authorized: false,
    vmwareCable: {disconnected: true, source: 'USER_CONFIRMED_THIS_TURN'}, maxStarts: 1, maxSamples: 1});
  assert.deepEqual(network.network, [{name: 'Ethernet0', status: 'Disconnected'}]);
  const xmlSha256 = digest(bytes(networkRoot, 'task.xml'));
  assert.deepEqual(cleanup, {task: networkTask, remaining: false, forceUsed: false, productStarts: 0, uiaSamples: 0, xmlSha256});
  assert.equal(report.files, 14);
  assert.equal(report.manifestSha256, manifestSha256);
  assert.equal(digest(bytes(tools, 'readiness.ps1')), sourceBytePins['readiness.ps1']);
  assertDispatchProof({authorization, deployment, network, networkSha256: digest(bytes(networkRoot, 'network-result.json')),
    cleanup, xmlSha256, preDispatch, manifest}, config, report, task, 'run');
  assert.deepEqual(stage.report, report);
  assert.equal(stage.remote.ok, true);
  assert.equal(stage.remote.data.exitCode, 0);
  assert.deepEqual([dispatch.run, dispatch.task, dispatch.manifestSha256], [run, mainTask, manifestSha256]);
  const acknowledged = json(diagnostic, 'run-dispatch.json');
  assert.equal(acknowledged.ok, true);
  assert.equal(acknowledged.data.exitCode, 0);
  assert.ok(Date.parse(network.utc) < Date.parse(preDispatch.utc));
  assert.ok(Date.parse(preDispatch.utc) <= Date.parse(dispatch.utc));
  assert.equal(fs.readdirSync(networkRoot).filter(name => name.startsWith('transport-start-')).length, 1);
  assert.equal(fs.readdirSync(diagnostic).filter(name => name.startsWith('transport-run-')).length, 1);
});

test('the host archives and the network precheck mirror match across the run', () => {
  const beforeName = 'host-protection-before.json';
  const afterName = 'host-protection-after.json';
  const before = json(root, beforeName);
  const after = json(root, afterName);
  const comparison = json(root, 'host-protection-comparison.json');
  const preDispatch = json(root, 'host-pre-dispatch.json');
  const dispatch = json(diagnostic, 'run-dispatch.claim.json');
  assert.equal(before.run, run);
  assert.equal(after.run, run);
  assert.deepEqual(after.inventory, before.inventory);
  assert.deepEqual(after.network, before.network);
  assert.deepEqual(after.network, preDispatch.network);
  assert.deepEqual(after.counts, before.counts);
  assert.deepEqual(after.counts, {roots: 40, directories: 641, files: 8975, flatEvidence: 109});
  assert.equal(after.network.files, 29);
  assert.ok(before.inventory.trees.some(row => row.root.endsWith('\\p2-fifteenth-20261120')));
  assert.deepEqual(comparison, {run, status: 'HOST_OLD_PROTECTION_PASS', hostOldFrozen: true, networkFrozen: true,
    counts: after.counts, network: after.network, beforeSha256: digest(bytes(root, beforeName)), afterSha256: digest(bytes(root, afterName))});
  assert.ok(Date.parse(before.utc) <= Date.parse(preDispatch.utc));
  assert.ok(Date.parse(dispatch.utc) < Date.parse(after.utc));
});

test('the eight guest originals match the return inventory and the protected guest scope', () => {
  const inventoryName = 'return-inventory-40546c22-57f5-44fe-aaa8-4dc590631a76.json';
  assert.equal(digest(bytes(received, inventoryName)), 'ba9bce91577987946d851eda6cfdcce4ec5bcc441dd3e5c9c165a8b44c1cea10');
  const {available, missing} = planCollection(json(received, inventoryName));
  assert.equal(available.length, 8);
  assert.deepEqual(missing, ['early-anchor.json', 'anchor.json', 'sample.json', 'sample.claim.json']);
  for (const row of available) {
    const original = bytes(received, row.name);
    assert.equal(original.length, row.bytes, row.name);
    assert.equal(digest(original), row.sha256, row.name);
  }
  for (const name of missing) assert.equal(fs.existsSync(new URL(name, received)), false, name);
  const start = json(received, 'start.claim.json');
  assert.deepEqual([start.run, start.maxStarts, start.maxSamples], [run, 1, 1]);
  const before = json(received, 'before.json');
  const after = json(received, 'after.json');
  assert.deepEqual(after.protection, before.protection);
  assert.deepEqual(after.network, before.network);
  assert.equal(after.protectionUnchanged, true);
  assert.deepEqual(Object.fromEntries(Object.entries(before.protection).map(([key, rows]) => [key, rows.length])),
    {directories: 197, files: 651, installPins: 5, additionalRoots: 55, flatEvidenceFiles: 10});
  assert.deepEqual([after.output.directories.length, after.output.files.length], [1, 0]);
});

test('the recorder classified the launch lineage before a snapshot failure stopped anchoring and sampling', () => {
  const result = json(received, 'result.json');
  const recorder = json(received, 'recorder-report.json');
  assert.deepEqual([result.run, result.status, result.starts, result.samples], [run, 'FAIL', 1, 0]);
  assert.deepEqual([result.anchor, result.verdict, result.entryFailure], [null, null, null]);
  for (const key of ['forceUsed', 'caseCreated', 'businessReplayed', 'fullR4PassClaimed', 'nextRoundAllowed',
    'functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady']) assert.equal(result[key], false, key);
  assert.deepEqual([result.error.stage, result.error.code], ['WINDOW', 'P2_RECORDER_ENTRY_UNPROVEN']);
  assert.equal(result.recorder.status, 'BLOCKED');
  assert.deepEqual(result.recorder, recorder);
  assert.deepEqual([recorder.frameCount, recorder.guiCandidate, recorder.lastHandoffAccepted], [13, null, true]);
  assert.deepEqual(recorder.failure, {code: 'CAPTURE_UNPROVEN', stage: 'SNAPSHOT', pid: null,
    errorType: 'System.Management.Automation.RuntimeException', hresult: -2146233087, nativeErrorCode: null});
  assert.deepEqual(result.launchLineage, recorder.nodes);
  assert.deepEqual(recorder.nodes.map(row =>
    [row.mainPid, row.parentPid, row.role, row.argumentKind, row.handle, row.visible, row.exited]), [
    [1380, 8420, 'CMD', 'START_PORTABLE', 0, false, true],
    [1128, 1380, 'BOOTSTRAP', 'PORTABLE_START', 0, false, true],
    [5748, 1128, 'GUI', 'INSTALL_ROOT', 0, false, false],
  ]);
  for (const node of recorder.nodes.slice(0, 2)) {
    assert.equal(node.exitSource, 'RETAINED_QUERY_PIN_EXIT_CONTRACT');
    assert.ok(Date.parse(node.startedUtc) <= Date.parse(node.exitUtc));
    assert.ok(Date.parse(node.exitUtc) <= Date.parse(node.exitCheckedUtc));
  }
  assert.deepEqual(recorder.records.slice(-5).map(row => [row.kind, row.pid, row.atMs]), [
    ['SNAPSHOT', null, 767], ['WINDOW_REFRESH', 5748, 786],
    ['EXIT_CHECK', 1380, 860], ['EXIT_CHECK', 1128, 861], ['EXIT_CHECK', 5748, 862],
  ]);
  assert.equal(Object.hasOwn(result, 'pidDiffersDiagnostics'), false);
});

test('the diagnosis lacked a GUI anchor and produced no automatic exit or cleanup proof', () => {
  const result = json(received, 'result.json');
  const recorder = json(received, 'recorder-report.json');
  const close = json(received, 'close-proof.json');
  assert.deepEqual(result.close, close);
  assert.deepEqual([close.status, close.normalCloseRequested, close.closeCalls, close.forceUsed, close.exitProof],
    ['UNKNOWN', false, 0, false, null]);
  assert.deepEqual([close.remainingChecked, close.error.code], [true, 'P2_CLOSE_GUI_ANCHOR_REQUIRED']);
  assert.deepEqual(result.laterErrors, [close.error]);
  assert.deepEqual(close.remaining.map(row => [row.ProcessId, row.ParentProcessId, row.Name]), [[5748, 1128, 'electron.exe']]);
  assert.equal(recorder.cleanup.verified, true);
  assert.equal(result.callerCleanup.verified, true);
  assert.throws(() => assertCloseProof(result, {recorder, close}), /P2_CLOSE_NOT_PROVEN/u);
  assert.equal(fs.existsSync(new URL('task-cleanup.json', diagnostic)), false);
  assert.equal(fs.readdirSync(diagnostic).filter(name => name.startsWith('transport-cleanup-')).length, 0);
});

test('the user-reported window close and exported task XML bind the administrative removal', () => {
  const result = json(received, 'result.json');
  const {recordedUtc, ...confirmation} = json(root, 'manual-close-confirmation.json');
  assert.deepEqual(confirmation, {run, source: 'USER_MESSAGE_THIS_TURN', userStatement: '确认窗口关闭',
    normalClosed: true, originalCloseStatus: 'UNKNOWN', samePidStartExitVerified: false});
  assert.ok(Date.parse(recordedUtc) > Date.parse(result.utc));

  const command = taskCommand(json(tools, 'config.json'), manifestSha256, digest(bytes(tools, 'diagnose.ps1')));
  const argumentSha = digest(command.argument);
  assert.equal(command.taskName, mainTask);
  const xmlBytes = bytes(received, 'task.xml');
  const xml = xmlBytes.toString('utf8');
  const actions = [...xml.matchAll(/<Exec>\s*<Command>([^<]+)<\/Command>\s*<Arguments>([^<]+)<\/Arguments>\s*<\/Exec>/gu)];
  assert.equal(actions.length, 1);
  assert.equal(actions[0][1].toLowerCase(), String.raw`C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe`.toLowerCase());
  assert.equal(digest(actions[0][2]), argumentSha);
  assert.ok(xml.includes(`<URI>\\${mainTask}</URI>`));
  assert.ok(xml.includes('<UserId>S-1-5-21-2495684262-3924623351-999977332-1001</UserId>'));
  assert.ok(xml.includes('<LogonType>InteractiveToken</LogonType>'));
  const runLevel = xml.match(/<RunLevel>([^<]*)<\/RunLevel>/u)?.[1];
  assert.ok(runLevel === undefined || runLevel === 'LeastPrivilege');

  const {utc, ...receipt} = json(received, 'completed-task-cleanup.json');
  assert.ok(Date.parse(utc) >= Date.parse(recordedUtc));
  assert.deepEqual(receipt, {status: 'COMPLETED_TASK_REMOVED', run, task: mainTask, remaining: false, forceUsed: false,
    originalResultSha256: digest(bytes(received, 'result.json')), originalCloseSha256: digest(bytes(received, 'close-proof.json')),
    originalManifestSha256: manifestSha256, taskArgumentSha256: argumentSha, originalStatus: 'FAIL', originalCloseStatus: 'UNKNOWN',
    productCloseSource: 'USER_REPORTED_NORMAL_CLOSE', processExitVerified: false, productStartsAdded: 0, uiaSamplesAdded: 0,
    xmlSha256: digest(xmlBytes), role: 'ADMINISTRATIVE_TASK_METADATA_ONLY'});
});
