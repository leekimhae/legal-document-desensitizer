import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {
  assertCloseProof, assertDispatchProof, digest, planCollection, run, sourceBytePins, taskCommand, verifyClosure,
} from '../../artifacts/WB-08/p3-readiness-verify-20261120/local-tools/prepare.mjs';

const root = new URL('../../artifacts/WB-08/p3-readiness-verify-20261120/', import.meta.url);
const diagnostic = new URL(`${run}/`, root);
const received = new URL('received/', diagnostic);
const tools = new URL('tools/', diagnostic);
const networkRoot = new URL('network-prerequisite/', root);
const bytes = (directory, name) => fs.readFileSync(new URL(name, directory));
const json = (directory, name) => JSON.parse(bytes(directory, name));
const manifestSha256 = '1404596a987437f77925dfcb75ee202040d091fdda69e5f2b80fc9861da696b5';
const mainTask = 'WB08-P3-READINESS-VERIFY-20261120-01';
const networkTask = 'WB08-P3-VERIFY-NETWORK-20261120-01';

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

  assert.deepEqual(authorization, {run, manifestSha256, approvedSingleDiagnostic: true, notR18: true, p3Authorized: true,
    vmwareCable: {disconnected: true, source: 'USER_CONFIRMED_THIS_TURN'}, maxStarts: 1, maxSamples: 1});
  assert.deepEqual(network.network, [{name: 'Ethernet0', status: 'Disconnected'}]);
  const xmlSha256 = digest(bytes(networkRoot, 'task.xml'));
  assert.deepEqual(cleanup, {task: networkTask, remaining: false, forceUsed: false, productStarts: 0, uiaSamples: 0, xmlSha256});
  assert.equal(report.files, 9);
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
  assert.deepEqual(after.counts, {roots: 42, directories: 653, files: 9179, flatEvidence: 109});
  assert.equal(after.network.files, 29);
  assert.ok(before.inventory.trees.some(row => row.root.endsWith('\\p2-seventeenth-20261120')));
  assert.deepEqual(comparison, {run, status: 'HOST_OLD_PROTECTION_PASS', hostOldFrozen: true, networkFrozen: true,
    counts: after.counts, network: after.network, beforeSha256: digest(bytes(root, beforeName)), afterSha256: digest(bytes(root, afterName))});
  assert.ok(Date.parse(before.utc) <= Date.parse(preDispatch.utc));
  assert.ok(Date.parse(dispatch.utc) < Date.parse(after.utc));
});

test('all eight guest originals match the inventory and the 914 protected paths stayed intact', () => {
  const inventoryName = 'return-inventory-db22b05a-67f6-46ff-9df8-b3055c4406c3.json';
  assert.equal(digest(bytes(received, inventoryName)), '33343b148511a86f12df3f164b5ef4ad1c2f445877d6fbacf08a3c70109a0d13');
  const {available, missing} = planCollection(json(received, inventoryName));
  assert.equal(available.length, 8);
  assert.deepEqual(missing, []);
  for (const row of available) {
    const original = bytes(received, row.name);
    assert.equal(original.length, row.bytes, row.name);
    assert.equal(digest(original), row.sha256, row.name);
  }
  const before = json(received, 'before.json');
  const after = json(received, 'after.json');
  assert.deepEqual(Object.fromEntries(Object.entries(before.protection).map(([key, rows]) => [key, rows.length])),
    {directories:197, files:651, installPins:5, additionalRoots:61, flatEvidenceFiles:10});
  assert.deepEqual(after.protection, before.protection);
  assert.deepEqual(after.network, before.network);
  assert.deepEqual([after.protectionUnchanged, after.networkUnchanged, after.outputRootExists], [true,true,false]);
  assert.deepEqual(json(received, 'result.json').protection,
    {beforeVerified:true, afterVerified:true, paths:914, flatEvidenceFiles:10});
});

test('the anchored P3 sample observed nine nodes with one owned child and yielded neither workspace control', () => {
  const result = json(received, 'result.json');
  const anchor = json(received, 'anchor.json');
  const sample = json(received, 'sample.json');
  const start = json(received, 'start.claim.json');
  const claim = json(received, 'sample.claim.json');
  assert.deepEqual([result.run, result.status, result.starts, result.samples, result.caseCreated, result.uiaActuations, result.error],
    [run, 'FAIL', 1, 1, false, 0, null]);
  assert.deepEqual(result.anchor, anchor);
  assert.deepEqual(anchor, {mainPid:6236, startedUtc:'2026-11-20T07:53:57.0356779Z', handle:852260,
    windowClass:'Chrome_WidgetWin_1', session:1, account:'DESKTOP-NTBK127\\小李'});
  assert.deepEqual([start.run, start.maxStarts, start.maxSamples, claim.run, claim.maxSamples, claim.mainPid],
    [run, 1, 1, run, 1, anchor.mainPid]);
  assert.ok(Date.parse(start.utc) < Date.parse(anchor.startedUtc));
  assert.ok(Date.parse(anchor.startedUtc) < Date.parse(claim.utc));
  assert.deepEqual(result.sample, sample);
  assert.deepEqual(sample, {status:'OBSERVED', reason:{}, complete:true, count:9, ownedChildCount:1,
    caseLabelCount:0, createButtonCount:0, busy:[], errors:[], treeDiagnostics:{
      stage:'COMPLETE', complete:true, enumeratedCount:9, readCount:9, failedIndex:null,
      property:null, subCondition:null, failedPidCategory:null, errorType:null, hresult:null,
      propertyTypes:{Current:'System.Windows.Automation.AutomationElement+AutomationElementInformation',ProcessId:'System.Int32'},
    }});
});

test('the accepted graceful-close request leaves same-instance exit and automatic cleanup unproven', () => {
  const result = json(received, 'result.json');
  const close = json(received, 'close-proof.json');
  assert.deepEqual(result.close, close);
  assert.deepEqual(close.anchor, result.anchor);
  assert.deepEqual([close.status,close.normalCloseRequested,close.closeCalls,close.forceUsed,close.exitProof,
    close.remainingChecked,close.remaining], ['UNKNOWN',true,1,false,null,false,null]);
  assert.deepEqual([close.error.stage,close.error.code], ['CLOSE','P3_CLOSE_EXIT_UNPROVEN']);
  assert.deepEqual(result.laterErrors, [close.error]);
  assert.deepEqual(result.cleanup, {verified:true,error:null});
  assert.throws(() => assertCloseProof(result, {close}), /P3_CLOSE_NOT_PROVEN/u);
  assert.equal(fs.existsSync(new URL('task-cleanup.json', diagnostic)), false);
  assert.equal(fs.readdirSync(diagnostic).filter(name=>name.startsWith('transport-cleanup-')).length, 0);
});

test('the user-confirmed absence of an open product window and exported task XML bind the administrative removal', () => {
  const result = json(received, 'result.json');
  const {recordedUtc, ...confirmation} = json(root, 'manual-close-confirmation.json');
  assert.deepEqual(confirmation, {run, source: 'USER_MESSAGE_THIS_TURN', userStatement: 'User confirmed no open product window on guest VM.',
    guestWindowAbsentConfirmed: true, originalCloseStatus: 'UNKNOWN', samePidStartExitVerified: false});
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
    productCloseSource: 'USER_REPORTED_NO_OPEN_PRODUCT_WINDOW', processExitVerified: false, productStartsAdded: 0, uiaSamplesAdded: 0,
    xmlSha256: digest(xmlBytes), role: 'ADMINISTRATIVE_TASK_METADATA_ONLY'});
});
