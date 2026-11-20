import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {
  assertCloseProof, assertDispatchProof, digest, planCollection, run, sourceBytePins, taskCommand, verifyClosure,
} from '../../artifacts/WB-08/p2-thirteenth-20261119/local-tools/prepare.mjs';

const root = new URL('../../artifacts/WB-08/p2-thirteenth-20261119/', import.meta.url);
const diagnostic = new URL(`${run}/`, root);
const received = new URL('received/', diagnostic);
const tools = new URL('tools/', diagnostic);
const networkRoot = new URL('network-prerequisite/', root);
const bytes = (directory, name) => fs.readFileSync(new URL(name, directory));
const json = (directory, name) => JSON.parse(bytes(directory, name));
const names = directory => fs.readdirSync(directory);
const manifestSha256 = '555586a4eada171d30b23a177b1f51a7c5326d6a807af7f46659fd4e126ef7ba';
const mainTask = 'WB08-P2-READINESS-DIAG-20261119-13';
const networkTask = 'WB08-P2-THIRTEENTH-NETWORK-20261119-13';

test('the cleaned-up offline precheck and approved closure precede one main dispatch', () => {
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
  assert.equal(names(networkRoot).filter(name => name.startsWith('transport-start-')).length, 1);
  assert.equal(names(diagnostic).filter(name => name.startsWith('transport-run-')).length, 1);
});

test('the host archives and precheck mirror match across the single dispatch', () => {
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
  assert.deepEqual(after.counts, {roots: 37, directories: 623, files: 8660, flatEvidence: 109});
  assert.equal(after.network.files, 29);
  for (const name of ['p2-twelfth-20261119', ...['01', '02', '03'].map(id => `p2-exit-measurement-20261119-${id}`)]) {
    assert.ok(before.inventory.trees.some(row => row.root.endsWith(`\\${name}`)), name);
  }
  assert.deepEqual(comparison, {run, status: 'HOST_OLD_PROTECTION_PASS', hostOldFrozen: true, networkFrozen: true,
    counts: after.counts, network: after.network, beforeSha256: digest(bytes(root, beforeName)), afterSha256: digest(bytes(root, afterName))});
  assert.ok(Date.parse(before.utc) <= Date.parse(preDispatch.utc));
  assert.ok(Date.parse(dispatch.utc) < Date.parse(after.utc));
});

test('all eight returned originals match the guest byte pins and guest protection stayed stable', () => {
  const inventoryName = 'return-inventory-f73a25e2-5ff9-4459-a2ed-89666a71950c.json';
  assert.equal(digest(bytes(received, inventoryName)), '7d567da2af25b76691f52677f44eff762491d7e9ffe24d739de827ad11b88344');
  const inventory = json(received, inventoryName);
  assert.equal(inventory.run, run);
  const {available, missing} = planCollection(inventory);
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
    {directories: 197, files: 651, installPins: 5, additionalRoots: 46, flatEvidenceFiles: 10});
  assert.deepEqual([after.output.directories.length, after.output.files.length], [1, 0]);
});

test('the frame gap guard halted the recorder during EXIT before GUI binding or a P1 sample', () => {
  const result = json(received, 'result.json');
  const recorder = json(received, 'recorder-report.json');
  assert.deepEqual([result.run, result.status, result.starts, result.samples], [run, 'FAIL', 1, 0]);
  assert.deepEqual([result.anchor, result.verdict, result.entryFailure], [null, null, null]);
  for (const key of ['forceUsed', 'caseCreated', 'businessReplayed', 'fullR4PassClaimed', 'nextRoundAllowed',
    'functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady']) assert.equal(result[key], false, key);
  assert.deepEqual([result.error.stage, result.error.code], ['WINDOW', 'P2_RECORDER_ENTRY_UNPROVEN']);
  assert.deepEqual(result.recorder, recorder);
  assert.deepEqual([recorder.status, recorder.frameCount, recorder.guiCandidate], ['BLOCKED', 11, null]);
  assert.deepEqual(recorder.failure, {code: 'CAPTURE_UNPROVEN', stage: 'EXIT', pid: null,
    errorType: 'System.Management.Automation.RuntimeException', hresult: -2146233087, nativeErrorCode: null,
    exitSubstage: 'FRAME_POSTCHECK', exitOperation: 'EXIT_PROOF', reasonCode: 'P2_RECORDER_POLL_LAGGED',
    fieldCode: 'CAPTURE_BUDGET', observedClrType: 'System.Int64', nativeReasonCode: null});
  assert.deepEqual(recorder.records.filter(row => row.kind === 'EXIT_CHECK').map(row => [row.pid, row.atMs]),
    [[3360, 618], [3360, 705], [3360, 719]]);
  assert.deepEqual(recorder.records.at(-1), {sequence: 20, kind: 'LAUNCHER_CONTRACT', pid: 3360, atMs: 815});
  assert.equal(recorder.nodes.length, 1);
  assert.deepEqual(result.launchLineage, recorder.nodes[0]);
  const [launcher] = recorder.nodes;
  assert.deepEqual([launcher.mainPid, launcher.parentPid, launcher.role, launcher.argumentKind, launcher.exitSource,
    launcher.exited, launcher.exitUtc], [3360, 5468, 'CMD', 'START_PORTABLE', 'NOT_CHECKED', null, null]);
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
  assert.deepEqual(close.remaining.map(row => [row.ProcessId, row.ParentProcessId, row.Name]), [[8748, 3360, 'electron.exe']]);
  assert.throws(() => assertCloseProof(result, {recorder, close}), /P2_CLOSE_NOT_PROVEN/u);
  assert.equal(fs.existsSync(new URL('task-cleanup.json', diagnostic)), false);
  assert.equal(names(diagnostic).filter(name => name.startsWith('transport-cleanup-')).length, 0);
});

test('the reported window close and task XML bind the administrative removal', () => {
  const result = json(received, 'result.json');
  const {recordedUtc, ...confirmation} = json(root, 'manual-close-confirmation.json');
  assert.deepEqual(confirmation, {run, source: 'USER_MESSAGE_THIS_TURN', userStatement: '窗口已确认关闭',
    normalClosed: true, originalCloseStatus: 'UNKNOWN', samePidStartExitVerified: false});
  assert.ok(Date.parse(recordedUtc) > Date.parse(result.utc));

  const command = taskCommand(json(tools, 'config.json'), manifestSha256, digest(bytes(tools, 'diagnose.ps1')));
  const argumentSha = digest(command.argument);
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
