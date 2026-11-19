import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import * as prepare from '../../artifacts/WB-08/p2-tenth-20261119/local-tools/prepare.mjs';
import * as network from '../../artifacts/WB-08/p2-tenth-20261119/local-tools/network.mjs';

const artifacts = path.resolve('artifacts/WB-08');
const tenth = path.join(artifacts, 'p2-tenth-20261119');
const local = path.join(tenth, 'local-tools');
const priorRun = 'p2-readiness-diag-20261119-09';
const priorTools = path.join(artifacts, 'p2-ninth-20261119', priorRun, 'tools');
const run = 'p2-readiness-diag-20261119-10';
const networkTask = 'WB08-P2-TENTH-NETWORK-20261119-10';
const guestBase = String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks`;
const guestRoot = path.win32.join(guestBase, run);
const outputRoot = String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261119-10`;
const networkRoot = path.win32.join(guestBase, 'p2-tenth-network-precheck-20261119-10');
const p1Sha = '6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850';
const recorderSha = 'd714b3a46815b3e8987b76c8634e64501211e7f0aaaa8991b50b008569498682';
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));

function temporaryRoot(t) {
  const prefix = 'wb08-p2-tenth-preparation-';
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    const resolved = fs.realpathSync(directory);
    assert.equal(path.dirname(resolved), fs.realpathSync(os.tmpdir()));
    assert.ok(path.basename(resolved).startsWith(prefix));
    fs.rmSync(resolved, {recursive:true, force:true});
  });
  return directory;
}

function closureFixture(t) {
  const config = read(path.join(priorTools, 'config.json'));
  Object.assign(config, {run, guestRoot, outputRoot});
  config.protection.additionalRoots = [...prepare.protectedRoots];
  const localMembers = ['diagnose.ps1', 'driver.mjs', 'prepare.mjs', 'transport.mjs'];
  const sources = prepare.required.filter(name => name !== 'config.json').map(name => ({
    name, source:path.join(localMembers.includes(name) ? local : priorTools, name),
  }));
  return {root:path.join(temporaryRoot(t), 'tools'), config, sources};
}

test('tenth uses fresh main and precheck identities and preserves 32 guest roots', () => {
  const previous = read(path.join(priorTools, 'config.json'));
  assert.deepEqual([prepare.run, prepare.guestRoot, prepare.outputRoot], [run, guestRoot, outputRoot]);
  assert.deepEqual([network.run, network.guestRoot, network.task], [run, networkRoot, networkTask]);
  assert.deepEqual(prepare.protectedRoots, [
    ...previous.protection.additionalRoots,
    previous.guestRoot,
    previous.outputRoot,
    path.win32.join(guestBase, 'p2-getowner-measurement-20261119-01'),
    networkRoot,
  ]);
  assert.equal(prepare.protectedRoots.length, 32);
  assert.equal(previous.protection.directories.length + previous.protection.files.length +
    previous.installPins.length + prepare.protectedRoots.length, 885);
  assert.deepEqual(prepare.flatEvidencePaths, previous.protection.flatEvidenceFiles.map(pin => pin.path));
  assert.equal(prepare.flatEvidencePaths.length, 10);
  const diagnose = fs.readFileSync(path.join(local, 'diagnose.ps1'), 'utf8');
  const rootsFunction = diagnose.match(/function Get-P2TenthAdditionalRoots \{[\s\S]*?(?=\nfunction )/u)[0];
  const psRoots = Array.from(rootsFunction.matchAll(/'(C:\\[^']+)'/gu), match => match[1]);
  assert.deepEqual(psRoots, prepare.protectedRoots);
});

test('build input audit pins the archived P1 and frame guard without creating a run', t => {
  const cwd = temporaryRoot(t);
  const archivedInputs = path.join(cwd, path.relative(process.cwd(), priorTools));
  fs.cpSync(priorTools, archivedInputs, {recursive:true});
  const recorderRoot = path.join(cwd, 'tools', 'wb08', 'p2-recorder');
  fs.mkdirSync(recorderRoot, {recursive:true});
  fs.copyFileSync(path.join(archivedInputs, 'recorder.ps1'), path.join(recorderRoot, 'recorder.ps1'));
  const audit = spawnSync(process.execPath, [path.join(tenth, 'build.mjs'), 'audit-inputs'], {
    cwd, encoding:'utf8', timeout:15000, windowsHide:true,
  });
  assert.equal(audit.status, 0, audit.stderr);
  assert.deepEqual(JSON.parse(audit.stdout), {run, sources:13, protectedRoots:32, p1Sha256:p1Sha});
  const archivedRecorder = fs.readFileSync(path.join(priorTools, 'recorder.ps1'));
  assert.equal(prepare.digest(archivedRecorder), recorderSha);
  assert.deepEqual(archivedRecorder, fs.readFileSync(path.join(tenth, run, 'tools', 'recorder.ps1')));
});

test('a fresh manifest retains exact P1 and recorder bytes and rejects an old manifest or reused tool root', t => {
  const fixture = closureFixture(t);
  const report = prepare.writeDiagnostic(fixture);
  const manifestPath = path.join(fixture.root, 'manifest.json');
  const manifest = read(manifestPath);
  assert.equal(report.files, 14);
  assert.equal(report.vmActions, 0);
  assert.equal(manifest.run, run);
  assert.deepEqual(fs.readdirSync(fixture.root).sort(), [...prepare.required, 'manifest.json'].sort());
  for (const [name, sha256] of [['readiness.ps1', p1Sha], ['recorder.ps1', recorderSha]]) {
    const bytes = fs.readFileSync(path.join(fixture.root, name));
    assert.equal(prepare.digest(bytes), sha256);
    assert.deepEqual(bytes, fs.readFileSync(path.join(priorTools, name)));
    assert.equal(manifest.files.find(row => row.name === name).sha256, sha256);
  }
  assert.throws(() => prepare.writeDiagnostic(fixture), /P2_ROOT_COLLISION/u);
  fs.copyFileSync(path.join(priorTools, 'manifest.json'), manifestPath);
  assert.throws(() => prepare.verifyClosure(fixture.root), /P2_MANIFEST/u);
});

test('dispatch requires current cable proof, current ordinary-session readback and its frozen task binding', t => {
  const fixture = closureFixture(t);
  const report = prepare.writeDiagnostic(fixture);
  const manifest = read(path.join(fixture.root, 'manifest.json'));
  const task = prepare.taskCommand(fixture.config, report.manifestSha256,
    manifest.files.find(row => row.name === 'diagnose.ps1').sha256);
  assert.equal(task.taskName, 'WB08-P2-READINESS-DIAG-20261119-10');
  const networkSha256 = '1'.repeat(64);
  const xmlSha256 = '2'.repeat(64);
  const proof = {
    manifest, networkSha256, xmlSha256,
    authorization:{run, approvedSingleDiagnostic:true, notR18:true, p3Authorized:false, maxStarts:1, maxSamples:1,
      vmwareCable:{disconnected:true, source:'USER_CONFIRMED_THIS_TURN'}},
    deployment:{run, guestRoot, outputRoot, networkSha256, manifestSha256:report.manifestSha256,
      protectionPaths:885, flatEvidenceFiles:10, sourcePins:structuredClone(manifest.files.filter(row => row.name !== 'config.json'))},
    network:{run, kind:'WB08_P2_TENTH_NETWORK_PREREQUISITE', status:'P2_TENTH_OFFLINE_CONTEXT_PASS',
      productStarts:0, uiaSamples:0, networkChanged:false, diagnosticGuestRootExists:false, outputRootExists:false,
      error:null, candidateProcesses:[], network:[{name:'Ethernet0', status:'Disconnected'}],
      flatEvidenceFiles:fixture.config.protection.flatEvidenceFiles,
      context:{identity:fixture.config.account, session:1, elevated:false, psVersion:'5.1.26100.9818', apartment:'STA',
        effectivePolicy:'Restricted', processPolicy:null,
        scopes:['CurrentUser','LocalMachine','MachinePolicy','Process','UserPolicy'].map(scope => ({scope,policy:'Undefined'}))}},
    cleanup:{task:networkTask, remaining:false, forceUsed:false, productStarts:0, uiaSamples:0, xmlSha256},
    preDispatch:{run, manifestSha256:report.manifestSha256, task:task.taskName,
      taskArgumentSha256:prepare.digest(task.argument), hostOldFrozen:true, networkFrozen:true},
  };
  const validate = (value, mode = 'run') => prepare.assertDispatchProof(value, fixture.config, report, task, mode);
  assert.doesNotThrow(() => validate(proof, 'stage'));
  assert.doesNotThrow(() => validate(proof));
  const blockers = [
    [p => {p.authorization.run = priorRun;}, /P2_DISPATCH_AUTHORIZATION/u],
    [p => {p.authorization.vmwareCable.disconnected = false;}, /P2_DISPATCH_AUTHORIZATION/u],
    [p => {p.deployment.sourcePins[0].sha256 = '3'.repeat(64);}, /P2_DEPLOYMENT_MEMBER_PINS/u],
    [p => {p.network.run = priorRun;}, /P2_NETWORK_PROOF/u],
    [p => {p.network.network[0].status = 'Up';}, /P2_NETWORK_DISCONNECTED_REQUIRED/u],
    [p => {p.network.context.elevated = true;}, /P2_NETWORK_CONTEXT_REQUIRED/u],
    [p => {p.network.context.scopes[3].policy = 'Bypass';}, /P2_NETWORK_POLICY_REQUIRED/u],
    [p => {p.cleanup.task = 'WB08-P2-NINTH-NETWORK-20261119-09';}, /P2_NETWORK_CLEANUP_PROOF/u],
    [p => {p.preDispatch.networkFrozen = false;}, /P2_PRE_DISPATCH_PROOF/u],
  ];
  for (const [mutate, expected] of blockers) {
    const changed = structuredClone(proof);
    mutate(changed);
    assert.throws(() => validate(changed), expected);
  }
});

test('precheck rejects reused claims and dispatch without a current stage before broker calls', t => {
  const hostRoot = path.join(temporaryRoot(t), 'precheck');
  let brokerCalls = 0;
  const tool = network.createNetworkPrecheck({hostRoot, invokeBroker:() => {
    brokerCalls++;
    throw Error('Unexpected broker call');
  }});
  tool.prepare();
  assert.throws(() => tool.run(), /P2_NETWORK_STAGE_REQUIRED/u);
  const oldClaim = JSON.stringify({run:priorRun});
  for (const name of ['stage.claim.json', 'dispatch.claim.json']) {
    fs.writeFileSync(path.join(hostRoot, name), oldClaim, {flag:'wx'});
  }
  assert.throws(() => tool.stage(), {code:'EEXIST'});
  const manifestSha256 = prepare.digest(fs.readFileSync(path.join(hostRoot, 'manifest.json')));
  const staged = path.join(hostRoot, 'stage-complete.json');
  fs.writeFileSync(staged, JSON.stringify({run:priorRun, manifestSha256}), {flag:'wx'});
  assert.throws(() => tool.run(), /P2_NETWORK_TASK_BINDING/u);
  fs.writeFileSync(staged, JSON.stringify({run, manifestSha256}));
  assert.throws(() => tool.run(), {code:'EEXIST'});
  assert.equal(brokerCalls, 0);
  for (const name of ['stage.claim.json', 'dispatch.claim.json']) {
    assert.equal(fs.readFileSync(path.join(hostRoot, name), 'utf8'), oldClaim);
  }
});
