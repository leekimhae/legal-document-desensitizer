import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {assertCloseProof, assertDispatchProof, digest, planCollection, run, sourceBytePins, taskCommand, verifyClosure} from '../../artifacts/WB-08/p2-twelfth-20261119/local-tools/prepare.mjs';

const root = new URL('../../artifacts/WB-08/p2-twelfth-20261119/', import.meta.url);
const diagnostic = new URL(`${run}/`, root);
const received = new URL('received/', diagnostic);
const tools = new URL('tools/', diagnostic);
const networkRoot = new URL('network-prerequisite/', root);
const bytes = (directory, name) => fs.readFileSync(new URL(name, directory));
const json = (directory, name) => JSON.parse(bytes(directory, name));
const manifestSha256 = 'f48f348047619757d7edcc05c129d4f9736c26d945749e41ccbd3a84cfbe3db3';
const mainTask = 'WB08-P2-READINESS-DIAG-20261119-12';
const networkTask = 'WB08-P2-TWELFTH-NETWORK-20261119-12';

test('offline precheck, clean task removal and the reviewed closure precede the unique dispatch', () => {
  const authorization = json(root, 'authorization.json');
  const network = json(networkRoot, 'network-result.json');
  const cleanup = json(networkRoot, 'cleanup.json');
  const preDispatch = json(root, 'host-pre-dispatch.json');
  const report = verifyClosure(fileURLToPath(tools));
  const config = json(tools, 'config.json');
  const manifest = json(tools, 'manifest.json');
  const task = taskCommand(config, report.manifestSha256, manifest.files.find(row => row.name === 'diagnose.ps1').sha256);
  const dispatch = json(diagnostic, 'run-dispatch.claim.json');

  assert.deepEqual(authorization, {run, approvedSingleDiagnostic: true, notR18: true, p3Authorized: false,
    vmwareCable: {disconnected: true, source: 'USER_CONFIRMED_THIS_TURN'}, maxStarts: 1, maxSamples: 1});
  assert.deepEqual(network.network, [{name: 'Ethernet0', status: 'Disconnected'}]);
  const xmlSha256 = digest(bytes(networkRoot, 'task.xml'));
  assert.deepEqual(cleanup, {task: networkTask, remaining: false, forceUsed: false, productStarts: 0, uiaSamples: 0, xmlSha256});
  assert.equal(report.manifestSha256, manifestSha256);
  assert.equal(digest(bytes(tools, 'readiness.ps1')), sourceBytePins['readiness.ps1']);
  assertDispatchProof({authorization, deployment: json(root, 'deployment-binding.json'), network,
    networkSha256: digest(bytes(networkRoot, 'network-result.json')), cleanup, xmlSha256, preDispatch, manifest},
    config, report, task, 'run');
  assert.deepEqual([dispatch.run, dispatch.task, dispatch.manifestSha256], [run, mainTask, manifestSha256]);
  assert.ok(Date.parse(network.utc) < Date.parse(preDispatch.utc));
  assert.ok(Date.parse(preDispatch.utc) <= Date.parse(dispatch.utc));
  assert.equal(fs.readdirSync(networkRoot).filter(name => name.startsWith('transport-start-')).length, 1);
  assert.equal(fs.readdirSync(diagnostic).filter(name => name.startsWith('transport-run-')).length, 1);
});

test('retrieved originals match the guest byte pins and no anchors or P1 sample were written', () => {
  const inventoryName = 'return-inventory-82ebe8e8-fac8-4f69-853e-84794638274b.json';
  assert.equal(digest(bytes(received, inventoryName)), '1a58fc68dfce6f934e93743ea61fbf8022b5d196aafe80dbf3da41ba88120841');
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
});

test('the recorder accepted CMD metadata, then blocked at EXIT without a GUI binding', () => {
  const result = json(received, 'result.json');
  const recorder = json(received, 'recorder-report.json');
  assert.deepEqual([result.run, result.status, result.starts, result.samples], [run, 'FAIL', 1, 0]);
  assert.deepEqual([result.anchor, result.verdict, result.entryFailure], [null, null, null]);
  for (const key of ['forceUsed', 'caseCreated', 'businessReplayed', 'fullR4PassClaimed', 'nextRoundAllowed',
    'functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady']) assert.equal(result[key], false, key);
  assert.deepEqual([result.error.stage, result.error.code], ['WINDOW', 'P2_RECORDER_ENTRY_UNPROVEN']);
  assert.deepEqual(result.recorder, recorder);
  assert.deepEqual([recorder.status, recorder.frameCount, recorder.guiCandidate], ['BLOCKED', 8, null]);
  assert.deepEqual(recorder.failure, {code: 'CAPTURE_UNPROVEN', stage: 'EXIT', pid: 10860,
    errorType: 'System.Management.Automation.RuntimeException', hresult: -2146233087, nativeErrorCode: null});
  assert.deepEqual(recorder.records.filter(row => ['READY', 'REFERENCE_PERMIT', 'PIN', 'METADATA', 'EXIT_CHECK'].includes(row.kind)), [
    {sequence: 4, kind: 'READY', pid: null, atMs: 277},
    {sequence: 9, kind: 'REFERENCE_PERMIT', pid: null, atMs: 422},
    {sequence: 12, kind: 'PIN', pid: 10860, atMs: 494},
    {sequence: 13, kind: 'METADATA', pid: 10860, atMs: 554},
  ]);
  assert.equal(recorder.records.at(-1).kind, 'METADATA');
  assert.equal(recorder.nodes.length, 1);
  const [node] = recorder.nodes;
  assert.deepEqual(result.launchLineage, node);
  assert.deepEqual([node.mainPid, node.parentPid, node.role, node.argumentKind, node.handle,
    node.pinRetainedAtObservation, node.exitSource, node.exited],
    [10860, 9128, 'CMD', 'START_PORTABLE', 0, true, 'NOT_CHECKED', null]);
});

test('the original diagnostic has no automatic close proof or diagnostic cleanup', () => {
  const result = json(received, 'result.json');
  const recorder = json(received, 'recorder-report.json');
  const close = json(received, 'close-proof.json');
  assert.equal(recorder.cleanup.verified, true);
  assert.equal(result.callerCleanup.verified, true);
  assert.deepEqual(result.close, close);
  assert.deepEqual([close.status, close.normalCloseRequested, close.closeCalls, close.forceUsed, close.exitProof],
    ['UNKNOWN', false, 0, false, null]);
  assert.deepEqual([close.remainingChecked, close.error.code], [true, 'P2_CLOSE_GUI_ANCHOR_REQUIRED']);
  assert.deepEqual(close.remaining.map(row => [row.ProcessId, row.ParentProcessId, row.Name]), [[10912, 4716, 'electron.exe']]);
  assert.throws(() => assertCloseProof(result, {recorder, close}), /P2_CLOSE_NOT_PROVEN/u);
  assert.equal(fs.existsSync(new URL('task-cleanup.json', diagnostic)), false);
  assert.equal(fs.readdirSync(diagnostic).filter(name => name.startsWith('transport-cleanup-')).length, 0);
});

test('the user-reported close and task XML bind the administrative removal receipt', () => {
  const result = json(received, 'result.json');
  const {recordedUtc, ...confirmation} = json(root, 'manual-close-confirmation.json');
  assert.deepEqual(confirmation, {run, source: 'USER_MESSAGE_THIS_TURN', userStatement: '完成窗口关闭',
    normalClosed: true, originalCloseStatus: 'UNKNOWN', samePidStartExitVerified: false});
  assert.ok(Date.parse(recordedUtc) > Date.parse(result.utc));

  assert.equal(digest(bytes(tools, 'manifest.json')), manifestSha256);
  const command = taskCommand(json(tools, 'config.json'), manifestSha256, digest(bytes(tools, 'diagnose.ps1')));
  const argumentSha = digest(Buffer.from(command.argument));
  assert.equal(command.taskName, mainTask);
  const xmlBytes = bytes(received, 'task.xml');
  const xml = xmlBytes.toString('utf8');
  const actions = [...xml.matchAll(/<Exec>\s*<Command>([^<]+)<\/Command>\s*<Arguments>([^<]+)<\/Arguments>\s*<\/Exec>/gu)];
  assert.equal(actions.length, 1);
  assert.equal(actions[0][1].toLowerCase(), String.raw`C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe`.toLowerCase());
  assert.equal(digest(Buffer.from(actions[0][2])), argumentSha);
  assert.ok(xml.includes(`<URI>\\${mainTask}</URI>`));
  assert.ok(xml.includes('<UserId>S-1-5-21-2495684262-3924623351-999977332-1001</UserId>'));
  assert.ok(xml.includes('<LogonType>InteractiveToken</LogonType>'));
  const runLevel = xml.match(/<RunLevel>([^<]*)<\/RunLevel>/u)?.[1];
  assert.ok(runLevel === undefined || runLevel === 'LeastPrivilege');

  const {utc, ...receipt} = json(received, 'completed-task-cleanup.json');
  assert.ok(Date.parse(utc) >= Date.parse(recordedUtc));
  assert.deepEqual(receipt, {status: 'COMPLETED_TASK_REMOVED', run, task: mainTask, remaining: false, forceUsed: false,
    originalResultSha256: digest(bytes(received, 'result.json')),
    originalCloseSha256: digest(bytes(received, 'close-proof.json')), originalManifestSha256: manifestSha256,
    taskArgumentSha256: argumentSha, originalStatus: 'FAIL', originalCloseStatus: 'UNKNOWN',
    productCloseSource: 'USER_REPORTED_NORMAL_CLOSE', processExitVerified: false, productStartsAdded: 0,
    uiaSamplesAdded: 0, xmlSha256: digest(xmlBytes), role: 'ADMINISTRATIVE_TASK_METADATA_ONLY'});
});

test('guest and host protection receipts match and the guest output is empty', () => {
  const hostBefore = json(root, 'host-before.json');
  const hostAfter = json(root, 'host-after.json');
  assert.equal(hostAfter.matches, true);
  assert.deepEqual(hostAfter.inventory, hostBefore.inventory);
  assert.deepEqual(hostAfter.counts, hostBefore.counts);
  assert.deepEqual(hostAfter.counts, {roots: 33, directories: 608, files: 8417, flatEvidence: 109});
  assert.deepEqual(json(root, 'host-network-frozen.json'), json(root, 'host-pre-dispatch.json').network);
  const before = json(received, 'before.json');
  const after = json(received, 'after.json');
  assert.equal(before.manifest.sha256, manifestSha256);
  assert.equal(before.context.originalCommandVerified, true);
  assert.deepEqual(after.network, before.network);
  assert.deepEqual(after.network, [{Name: 'Ethernet0', Status: 'Disconnected'}]);
  assert.equal(after.protectionUnchanged, true);
  assert.deepEqual(after.protection, before.protection);
  assert.deepEqual(after.output.files, []);
  assert.deepEqual(json(received, 'result.json').protection, {beforeVerified: true, afterVerified: true,
    oldDirectories: 197, oldFiles: 651, additionalRoots: 40, flatEvidenceFiles: 10});
});
