import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {
  assertCloseProof, assertDispatchProof, digest, planCollection, run, sourceBytePins, taskCommand, verifyClosure,
} from '../../artifacts/WB-08/p2-fourteenth-20261120/local-tools/prepare.mjs';

const root = new URL('../../artifacts/WB-08/p2-fourteenth-20261120/', import.meta.url);
const diagnostic = new URL(`${run}/`, root);
const received = new URL('received/', diagnostic);
const tools = new URL('tools/', diagnostic);
const networkRoot = new URL('network-prerequisite/', root);
const bytes = (directory, name) => fs.readFileSync(new URL(name, directory));
const json = (directory, name) => JSON.parse(bytes(directory, name));
const manifestSha256 = 'b1421a86cf7a38c900d49fa1b4cb6128c3345df5d15c6cbe9ec882d4f3451a6b';
const mainTask = 'WB08-P2-READINESS-DIAG-20261120-14';
const networkTask = 'WB08-P2-FOURTEENTH-NETWORK-20261120-14';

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
  assert.deepEqual(after.counts, {roots: 38, directories: 629, files: 8763, flatEvidence: 109});
  assert.equal(after.network.files, 29);
  assert.ok(before.inventory.trees.some(row => row.root.endsWith('\\p2-thirteenth-20261119')));
  assert.deepEqual(comparison, {run, status: 'HOST_OLD_PROTECTION_PASS', hostOldFrozen: true, networkFrozen: true,
    counts: after.counts, network: after.network, beforeSha256: digest(bytes(root, beforeName)), afterSha256: digest(bytes(root, afterName))});
  assert.ok(Date.parse(before.utc) <= Date.parse(preDispatch.utc));
  assert.ok(Date.parse(dispatch.utc) < Date.parse(after.utc));
});

test('the eleven returned guest originals match byte pins and preserve the guest protection scope', () => {
  const inventoryName = 'return-inventory-97f7043f-c92a-4f8b-a496-f156757e9afc.json';
  assert.equal(digest(bytes(received, inventoryName)), '6a69ce25dcfdd0681a41fba5335bc62067061d0714ebbdd91df5859f86ebca9a');
  const inventory = json(received, inventoryName);
  assert.equal(inventory.run, run);
  const {available, missing} = planCollection(inventory);
  assert.equal(available.length, 11);
  assert.deepEqual(missing, ['early-anchor.json']);
  for (const row of available) {
    const original = bytes(received, row.name);
    assert.equal(original.length, row.bytes, row.name);
    assert.equal(digest(original), row.sha256, row.name);
  }
  assert.equal(fs.existsSync(new URL('early-anchor.json', received)), false);
  const start = json(received, 'start.claim.json');
  assert.deepEqual([start.run, start.maxStarts, start.maxSamples], [run, 1, 1]);
  const before = json(received, 'before.json');
  const after = json(received, 'after.json');
  assert.deepEqual(after.protection, before.protection);
  assert.deepEqual(after.network, before.network);
  assert.equal(after.protectionUnchanged, true);
  assert.deepEqual(Object.fromEntries(Object.entries(before.protection).map(([key, rows]) => [key, rows.length])),
    {directories: 197, files: 651, installPins: 5, additionalRoots: 49, flatEvidenceFiles: 10});
  assert.deepEqual([after.output.directories.length, after.output.files.length], [1, 0]);
});

test('the recorder binds the visible GUI to the original CMD and bootstrap after 17 frames', () => {
  const result = json(received, 'result.json');
  const recorder = json(received, 'recorder-report.json');
  assert.deepEqual([result.run, result.status, result.starts, result.samples], [run, 'FAIL', 1, 1]);
  assert.equal(result.entryFailure, null);
  for (const key of ['forceUsed', 'caseCreated', 'businessReplayed', 'fullR4PassClaimed', 'nextRoundAllowed',
    'functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady']) assert.equal(result[key], false, key);
  assert.deepEqual(result.recorder, recorder);
  assert.deepEqual([recorder.status, recorder.frameCount, recorder.failure], ['CAPTURED', 17, null]);
  assert.deepEqual(result.launchLineage, recorder.nodes);
  const [cmd, bootstrap, gui] = recorder.nodes;
  assert.deepEqual(recorder.nodes.map(row => [row.mainPid, row.parentPid, row.role]), [
    [7988, 9452, 'CMD'], [3696, 7988, 'BOOTSTRAP'], [6524, 3696, 'GUI'],
    [6800, 6524, 'IGNORE'], [3760, 6524, 'IGNORE'],
  ]);
  for (const [parent, child] of [[cmd, bootstrap], [bootstrap, gui]]) {
    assert.equal(parent.exited, true);
    assert.equal(parent.exitSource, 'RETAINED_QUERY_PIN_EXIT_CONTRACT');
    assert.ok(Date.parse(parent.startedUtc) <= Date.parse(child.startedUtc));
    assert.ok(Date.parse(child.startedUtc) <= Date.parse(parent.exitUtc));
  }
  assert.deepEqual(recorder.guiCandidate, gui);
  assert.deepEqual([gui.handle, gui.visible, gui.exited], [132118, true, false]);
  assert.deepEqual(result.anchor, json(received, 'anchor.json'));
  assert.deepEqual([result.anchor.mainPid, result.anchor.startedUtc, result.anchor.handle, result.anchor.bindingStage,
    result.anchor.expectedApplicationName], [gui.mainPid, gui.startedUtc, gui.handle, 'WINDOW', '法律文书脱敏助手']);
  const frames = recorder.records.filter(row => row.kind === 'SNAPSHOT');
  assert.equal(Math.max(...frames.slice(1).map((row, index) => row.atMs - frames[index].atMs)), 93);
  assert.equal(frames.at(-1).atMs, 989);
  assert.deepEqual(recorder.records.slice(-8).map(row => [row.kind, row.pid, row.atMs]), [
    ['PIN', 6800, 1005], ['PIN', 3760, 1005], ['METADATA', 6800, 1011], ['METADATA', 3760, 1015],
    ['WINDOW_REFRESH', 6524, 1025], ['EXIT_CHECK', 6524, 1058], ['EXIT_CHECK', 6800, 1060], ['EXIT_CHECK', 3760, 1063],
  ]);
});

test('the one P1 sample records the first mismatched ProcessId and the separate edit candidate', () => {
  const result = json(received, 'result.json');
  const claim = json(received, 'sample.claim.json');
  const receipt = json(received, 'sample.json');
  const {sample, verdict} = receipt.observation;
  assert.deepEqual([claim.run, claim.maxSamples, receipt.run, receipt.samples], [run, 1, run, 1]);
  assert.deepEqual(claim.anchor, result.anchor);
  assert.deepEqual(sample.anchor, result.anchor);
  assert.equal(sample.mainPid, result.anchor.mainPid);
  assert.equal(sample.contextError, 'P2_MEASUREMENT_UNAVAILABLE');
  assert.deepEqual([sample.treeComplete, sample.treeCount], [false, null]);
  const tree = sample.treeDiagnostics;
  assert.deepEqual([tree.stage, tree.enumeratedCount, tree.readCount, tree.failedIndex, tree.property,
    tree.propertyTypes.ProcessId, tree.subCondition], ['NODE', 117, 0, 0, 'ProcessId', 'System.Int32', 'PID_DIFFERS']);
  assert.deepEqual([sample.fields, sample.buttons], [[], []]);
  assert.equal(sample.fieldCandidateDiagnostics.complete, true);
  assert.deepEqual(sample.fieldCandidates, [{automationId:'case-label', className:'', frameworkId:'Chrome',
    pid:6524, enabled:false, offscreen:false}]);
  assert.deepEqual(result.verdict, verdict);
  assert.deepEqual(verdict, {status:'BLOCKED', reasons:['CONTEXT_OR_MEASUREMENT_UNAVAILABLE', 'COMPLETE_TREE_REQUIRED',
    'CASE_FIELD_NOT_UNIQUE', 'CREATE_BUTTON_NOT_UNIQUE'], caseLabelChars:null, createButtonCondition:null});
});

test('the diagnostic requested normal close once and produced no automatic exit or cleanup proof', () => {
  const result = json(received, 'result.json');
  const recorder = json(received, 'recorder-report.json');
  const close = json(received, 'close-proof.json');
  assert.deepEqual(result.close, close);
  assert.deepEqual(close.anchor, result.anchor);
  assert.deepEqual([result.error.stage, result.error.code], ['CLOSE', 'P2_NORMAL_CLOSE_INCOMPLETE']);
  assert.deepEqual([close.status, close.normalCloseRequested, close.closeCalls, close.forceUsed, close.exitProof],
    ['UNKNOWN', true, 1, false, null]);
  assert.deepEqual(result.laterErrors, []);
  assert.equal(close.remainingChecked, true);
  assert.deepEqual(close.remaining.map(row => [row.ProcessId, row.ParentProcessId, row.Name]), [
    [6524, 3696, 'electron.exe'], [6800, 6524, 'electron.exe'], [3760, 6524, 'electron.exe'],
    [3516, 6524, 'PathBroker.exe'], [7432, 6524, 'PathBroker.exe'],
  ]);
  assert.equal(recorder.cleanup.verified, true);
  assert.equal(result.callerCleanup.verified, true);
  assert.throws(() => assertCloseProof(result, {recorder, close}), /P2_CLOSE_NOT_PROVEN/u);
  assert.equal(fs.existsSync(new URL('task-cleanup.json', diagnostic)), false);
  assert.equal(fs.readdirSync(diagnostic).filter(name => name.startsWith('transport-cleanup-')).length, 0);
});

test('the user-reported window close and exported task XML bind the administrative removal', () => {
  const result = json(received, 'result.json');
  const {recordedUtc, ...confirmation} = json(root, 'manual-close-confirmation.json');
  assert.deepEqual(confirmation, {run, source: 'USER_MESSAGE_THIS_TURN', userStatement: '法律文书脱敏助手窗口确认关闭',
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
