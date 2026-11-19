import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {assertCloseProof, digest, planCollection, run, sourceBytePins, taskCommand, verifyClosure} from '../../artifacts/WB-08/p2-eleventh-20261119/local-tools/prepare.mjs';

const root = new URL('../../artifacts/WB-08/p2-eleventh-20261119/', import.meta.url);
const diagnostic = new URL(`${run}/`, root);
const received = new URL('received/', diagnostic);
const bytes = (directory, name) => fs.readFileSync(new URL(name, directory));
const json = (directory, name) => JSON.parse(bytes(directory, name));
const manifestSha = 'b393ae68fdff4af04ac2d5de5d394343df5d5032f954c20bd1d1c6a1923b99e0';
const task = 'WB08-P2-READINESS-DIAG-20261119-11';

test('offline precheck and manifest are bound to the single approved dispatch', () => {
  const networkRoot = new URL('network-prerequisite/', root);
  const network = json(networkRoot, 'network-result.json');
  const cleanup = json(networkRoot, 'cleanup.json');
  const authorization = json(root, 'authorization.json');
  assert.deepEqual(authorization, {run, approvedSingleDiagnostic: true, notR18: true, p3Authorized: false,
    vmwareCable: {disconnected: true, source: 'USER_CONFIRMED_THIS_TURN'}, maxStarts: 1, maxSamples: 1});
  assert.equal(network.run, run);
  assert.equal(network.status, 'P2_ELEVENTH_OFFLINE_CONTEXT_PASS');
  assert.deepEqual(network.network, [{name: 'Ethernet0', status: 'Disconnected'}]);
  assert.deepEqual(network.candidateProcesses, []);
  assert.deepEqual([network.productStarts, network.uiaSamples, network.networkChanged], [0, 0, false]);
  assert.deepEqual(cleanup, {task: 'WB08-P2-ELEVENTH-NETWORK-20261119-11', remaining: false, forceUsed: false,
    productStarts: 0, uiaSamples: 0, xmlSha256: digest(bytes(networkRoot, 'task.xml'))});
  const tools = new URL('tools/', diagnostic);
  assert.equal(verifyClosure(fileURLToPath(tools)).manifestSha256, manifestSha);
  assert.equal(digest(bytes(tools, 'readiness.ps1')), sourceBytePins['readiness.ps1']);
  const preDispatch = json(root, 'host-pre-dispatch.json');
  assert.deepEqual([preDispatch.hostOldFrozen, preDispatch.networkFrozen], [true, true]);
  const dispatch = json(diagnostic, 'run-dispatch.claim.json');
  assert.deepEqual([dispatch.run, dispatch.task, dispatch.manifestSha256], [run, task, manifestSha]);
  assert.equal(fs.readdirSync(diagnostic).filter(name => name.startsWith('transport-run-')).length, 1);
});

test('retrieved originals match guest byte pins; neither an anchor nor P1 artifacts were produced', () => {
  const inventoryName = 'return-inventory-408f4bfa-ca97-4109-8dbb-6543b2344af0.json';
  assert.equal(digest(bytes(received, inventoryName)), 'bc2727f633be46b70e7a52177822e55f6987e6308fe7f29b1f456334415078ce');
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

test('recorder blocked at metadata postcheck and original close cannot authorize diagnostic cleanup', () => {
  const result = json(received, 'result.json');
  const recorder = json(received, 'recorder-report.json');
  const close = json(received, 'close-proof.json');
  assert.deepEqual([result.run, result.status, result.starts, result.samples], [run, 'FAIL', 1, 0]);
  for (const key of ['anchor', 'verdict', 'launchLineage']) assert.equal(result[key], null, key);
  for (const key of ['forceUsed', 'caseCreated', 'businessReplayed', 'fullR4PassClaimed', 'nextRoundAllowed',
    'functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady']) assert.equal(result[key], false, key);
  assert.deepEqual([result.error.stage, result.error.code], ['WINDOW', 'P2_RECORDER_ENTRY_UNPROVEN']);
  assert.deepEqual(result.recorder, recorder);
  assert.deepEqual([recorder.status, recorder.frameCount, recorder.guiCandidate], ['BLOCKED', 7, null]);
  assert.deepEqual(recorder.records.filter(row => ['READY', 'REFERENCE_PERMIT', 'PIN'].includes(row.kind)), [
    {sequence: 4, kind: 'READY', pid: null, atMs: 359},
    {sequence: 8, kind: 'REFERENCE_PERMIT', pid: null, atMs: 489},
    {sequence: 11, kind: 'PIN', pid: 9152, atMs: 562},
  ]);
  assert.deepEqual(recorder.failure, {code: 'CAPTURE_UNPROVEN', stage: 'METADATA', pid: 9152,
    errorType: 'System.Management.Automation.RuntimeException', hresult: -2146233087, nativeErrorCode: null,
    metadataSubstage: 'CALL_POSTCHECK', reasonCode: 'P2_RECORDER_CALL_LAGGED', fieldCode: 'CALL_DURATION',
    observedClrType: 'System.Int64', cachedSnapshotPid: 9152, cachedSnapshotParentPid: 10728,
    cachedSnapshotName: 'cmd.exe', cachedPinStartedUtc: null});
  assert.equal(recorder.cleanup.verified, true);
  assert.equal(result.callerCleanup.verified, true);
  assert.deepEqual(result.close, close);
  assert.deepEqual([close.status, close.normalCloseRequested, close.closeCalls, close.forceUsed, close.exitProof],
    ['UNKNOWN', false, 0, false, null]);
  assert.deepEqual([close.remainingChecked, close.error.code], [true, 'P2_CLOSE_GUI_ANCHOR_REQUIRED']);
  assert.deepEqual(close.remaining.map(row => [row.ProcessId, row.Name]), [[3696, 'electron.exe']]);
  assert.throws(() => assertCloseProof(result, {recorder, close}), /P2_CLOSE_NOT_PROVEN/u);
  assert.equal(fs.existsSync(new URL('task-cleanup.json', diagnostic)), false);
});

test('user-reported close permits only the bound administrative task removal', () => {
  const {recordedUtc, ...confirmation} = json(root, 'manual-close-confirmation.json');
  const result = json(received, 'result.json');
  assert.deepEqual(confirmation, {run, source: 'USER_MESSAGE_THIS_TURN', userStatement: '窗口已正常关闭',
    normalClosed: true, originalCloseStatus: 'UNKNOWN', samePidStartExitVerified: false});
  assert.ok(Date.parse(recordedUtc) > Date.parse(result.utc));
  const tools = new URL('tools/', diagnostic);
  assert.equal(digest(bytes(tools, 'manifest.json')), manifestSha);
  const command = taskCommand(json(tools, 'config.json'), manifestSha, digest(bytes(tools, 'diagnose.ps1')));
  const argumentSha = digest(Buffer.from(command.argument));
  assert.equal(command.taskName, task);
  const xmlBytes = bytes(received, 'task.xml');
  const xml = xmlBytes.toString('utf8');
  const actions = [...xml.matchAll(/<Exec>\s*<Command>([^<]+)<\/Command>\s*<Arguments>([^<]+)<\/Arguments>\s*<\/Exec>/gu)];
  assert.equal(actions.length, 1);
  assert.equal(actions[0][1].toLowerCase(), String.raw`C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe`.toLowerCase());
  assert.equal(digest(Buffer.from(actions[0][2])), argumentSha);
  assert.ok(xml.includes(`<URI>\\${task}</URI>`));
  assert.ok(xml.includes('<LogonType>InteractiveToken</LogonType>'));
  const runLevel = xml.match(/<RunLevel>([^<]*)<\/RunLevel>/u)?.[1];
  assert.ok(runLevel === undefined || runLevel === 'LeastPrivilege');
  const {utc, ...receipt} = json(received, 'completed-task-cleanup.json');
  assert.ok(Date.parse(utc) >= Date.parse(recordedUtc));
  assert.deepEqual(receipt, {status: 'COMPLETED_TASK_REMOVED', run, task, remaining: false, forceUsed: false,
    originalResultSha256: digest(bytes(received, 'result.json')),
    originalCloseSha256: digest(bytes(received, 'close-proof.json')), originalManifestSha256: manifestSha,
    taskArgumentSha256: argumentSha, originalStatus: 'FAIL', originalCloseStatus: 'UNKNOWN',
    productCloseSource: 'USER_REPORTED_NORMAL_CLOSE', processExitVerified: false, productStartsAdded: 0,
    uiaSamplesAdded: 0, xmlSha256: digest(xmlBytes), role: 'ADMINISTRATIVE_TASK_METADATA_ONLY'});
});

test('guest and host protected originals are unchanged and output is empty', () => {
  const hostBefore = json(root, 'host-before.json');
  const hostAfter = json(root, 'host-after.json');
  assert.equal(hostAfter.matches, true);
  assert.deepEqual(hostAfter.inventory, hostBefore.inventory);
  assert.deepEqual(hostAfter.counts, {roots: 32, directories: 602, files: 8309, flatEvidence: 109});
  assert.deepEqual(json(root, 'host-network-frozen.json'), json(root, 'host-pre-dispatch.json').network);
  const before = json(received, 'before.json');
  const after = json(received, 'after.json');
  assert.equal(before.manifest.sha256, manifestSha);
  assert.equal(before.context.originalCommandVerified, true);
  assert.equal(after.protectionUnchanged, true);
  assert.deepEqual(after.protection, before.protection);
  assert.deepEqual(after.output.files, []);
  assert.deepEqual(json(received, 'result.json').protection, {beforeVerified: true, afterVerified: true,
    oldDirectories: 197, oldFiles: 651, additionalRoots: 37, flatEvidenceFiles: 10});
});
