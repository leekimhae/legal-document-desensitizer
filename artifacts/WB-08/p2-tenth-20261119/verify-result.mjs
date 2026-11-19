import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {digest, planCollection, run, taskCommand, verifyClosure} from './local-tools/prepare.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const fieldsThatMustStayFalse = [
  'forceUsed', 'caseCreated', 'businessReplayed', 'fullR4PassClaimed', 'nextRoundAllowed',
  'functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady',
];
const policyScopes = ['CurrentUser', 'LocalMachine', 'MachinePolicy', 'Process', 'UserPolicy'];
const utc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}Z$/u;

function assertContext(context, config) {
  assert.equal(context.identity, config.account);
  assert.equal(context.session, config.session);
  assert.equal(context.elevated, false);
  assert.match(context.psVersion, /^5\.1\./u);
  assert.equal(context.apartment, 'STA');
  assert.equal(context.effectivePolicy, 'Restricted');
  assert.equal(context.processPolicy, null);
  assert.equal(context.originalCommandVerified, true);
  assert.equal(Object.hasOwn(context, 'commandLine'), false);
  assert.deepEqual(context.scopes.map(row => row.scope).sort(), policyScopes);
  assert.ok(context.scopes.every(row => row.policy === 'Undefined'));
}

function assertNetwork(network) {
  assert.equal(network.filter(row => row.Name === 'Ethernet0').length, 1);
  assert.ok(network.every(row => row.Status === 'Disconnected'));
}

function assertGuiAnchor(anchor, config) {
  assert.equal(anchor.run, config.run);
  assert.equal(anchor.role, 'GUI');
  assert.equal(anchor.bindingStage, 'WINDOW');
  assert.equal(anchor.account, config.account);
  assert.equal(anchor.session, config.session);
  assert.equal(anchor.entry, path.win32.join(config.install, 'start-portable.cmd'));
  assert.equal(anchor.launcher.toLowerCase(), String.raw`c:\windows\system32\cmd.exe`);
  assert.equal(anchor.parameters, '/d /c start-portable.cmd');
  assert.ok(Number.isSafeInteger(anchor.mainPid) && anchor.mainPid > 0);
  assert.ok(Number.isSafeInteger(anchor.handle) && anchor.handle > 0);
  assert.ok(utc.test(anchor.startedUtc) && Number.isFinite(Date.parse(anchor.startedUtc)));
  const windows = anchor.lineage.filter(node => node.role === 'GUI' && node.mainPid === anchor.mainPid &&
    node.startedUtc === anchor.startedUtc && node.handle === anchor.handle);
  assert.equal(windows.length, 1);
  assert.equal(windows[0].visible, true);
}

function assertNormalExit(anchor, close) {
  assert.equal(close.normalCloseRequested, true);
  assert.equal(close.closeCalls, 1);
  assert.equal(close.remainingChecked, true);
  assert.deepEqual(close.remaining, []);
  assert.equal(close.error, null);
  assert.equal(close.remainingError, null);
  assert.deepEqual(close.errors, []);
  for (const key of ['mainPid', 'startedUtc', 'handle', 'session', 'account', 'exe']) {
    assert.equal(close.before[key], anchor[key], key);
  }
  assert.equal(close.before.visible, true);
  const proof = close.exitProof;
  assert.equal(proof.checked, true);
  assert.equal(proof.exited, true);
  assert.equal(proof.pid, anchor.mainPid);
  assert.equal(proof.startedUtc, anchor.startedUtc);
  assert.equal(proof.source, 'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE');
  assert.ok(utc.test(proof.exitUtc) && Number.isFinite(Date.parse(proof.exitUtc)) && proof.exitUtc >= anchor.startedUtc);
}

export function verifyOutcome({run: expectedRun, config, manifestSha256, documents}) {
  const result = documents['result.json'];
  assert.equal(config.run, expectedRun);
  assert.equal(result.run, expectedRun);
  assert.equal(result.schemaVersion, 1);
  assert.equal(result.kind, 'WB08_P2_READINESS_DIAGNOSTIC_RESULT');
  assert.ok(['FAIL', 'DIAGNOSTIC_COMPLETED'].includes(result.status));
  for (const field of fieldsThatMustStayFalse) assert.equal(result[field], false, field);
  assert.equal(result.maxStarts, 1);
  assert.equal(result.maxSamples, 1);
  assert.ok([0, 1].includes(result.starts) && [0, 1].includes(result.samples) && result.samples <= result.starts);

  const startClaim = documents['start.claim.json'];
  if (result.starts === 1) assert.ok(startClaim);
  if (startClaim) assert.deepEqual([startClaim.run, startClaim.maxStarts, startClaim.maxSamples], [expectedRun, 1, 1]);
  const sampleClaim = documents['sample.claim.json'];
  assert.equal(Boolean(sampleClaim), result.samples === 1);
  if (sampleClaim) {
    assert.deepEqual([sampleClaim.run, sampleClaim.maxSamples], [expectedRun, 1]);
    assert.deepEqual(sampleClaim.anchor, result.anchor);
  }
  if (result.anchor) assertGuiAnchor(result.anchor, config);
  if (documents['anchor.json']) assert.deepEqual(documents['anchor.json'], result.anchor);
  if (result.samples === 1) assert.deepEqual(documents['anchor.json'], result.anchor);

  const sample = documents['sample.json'];
  let p1 = null;
  if (sample) {
    assert.deepEqual([sample.kind, sample.run, sample.samples, result.samples], ['WB08_P2_SINGLE_SAMPLE', expectedRun, 1, 1]);
    const {sample: observation, verdict} = sample.observation;
    assert.deepEqual(observation.anchor, result.anchor);
    if (observation.mainPid !== null) assert.equal(observation.mainPid, result.anchor.mainPid);
    assert.deepEqual(verdict, result.verdict);
    for (const key of ['treeDiagnostics', 'fieldCandidateDiagnostics', 'visible']) {
      assert.ok(observation[key] && typeof observation[key] === 'object' && !Array.isArray(observation[key]), key);
    }
    assert.equal(typeof observation.treeComplete, 'boolean');
    assert.ok(Array.isArray(observation.fieldCandidates));
    p1 = {verdict, treeComplete: observation.treeComplete, treeDiagnostics: observation.treeDiagnostics,
      fieldCandidates: observation.fieldCandidates, fieldCandidateDiagnostics: observation.fieldCandidateDiagnostics,
      windowVisible: true, visibilityEvidence: observation.visible};
  }

  const close = documents['close-proof.json'];
  assert.deepEqual(close, result.close);
  assert.equal(close.forceUsed, false);
  assert.deepEqual(close.anchor, result.anchor);
  assert.ok(result.starts === 0 ? close.status === 'NOT_STARTED' : ['CLOSED', 'UNKNOWN'].includes(close.status));
  if (close.status === 'CLOSED') assertNormalExit(result.anchor, close);
  if (close.status === 'NOT_STARTED' || !result.anchor) {
    assert.deepEqual([close.normalCloseRequested, close.closeCalls, close.exitProof], [false, 0, null]);
  }
  const recorder = documents['recorder-report.json'];
  assert.deepEqual(recorder, result.recorder);
  if (recorder) {
    for (const field of ['nextStageAllowed', 'p1DecisionChanged']) assert.equal(recorder[field], false, field);
    assert.equal(recorder.productStarts, 0);
    assert.equal(recorder.uiaSamples, 0);
  }

  const before = documents['before.json'];
  const after = documents['after.json'];
  assert.deepEqual(result.protection, {
    beforeVerified: Boolean(before), afterVerified: after?.protectionUnchanged === true,
    oldDirectories: config.protection.directories.length, oldFiles: config.protection.files.length,
    additionalRoots: config.protection.additionalRoots.length, flatEvidenceFiles: config.protection.flatEvidenceFiles.length,
  });
  if (before) {
    assert.deepEqual([before.kind, before.run, before.manifest.sha256], ['WB08_P2_BEFORE', expectedRun, manifestSha256]);
    assertContext(before.context, config);
    assertNetwork(before.network);
  }
  if (after) assert.deepEqual([after.kind, after.run], ['WB08_P2_AFTER', expectedRun]);
  if (result.protection.afterVerified) {
    assert.ok(before);
    assert.deepEqual(after.protection, before.protection);
    assert.deepEqual(after.network, before.network);
    assertContext(after.context, config);
    assert.equal(after.output.directories.length, 1);
    assert.deepEqual(after.output.files, []);
  }
  if (result.status === 'DIAGNOSTIC_COMPLETED') {
    assert.ok(p1 && close.status === 'CLOSED' && result.protection.afterVerified);
    assert.equal(recorder.cleanup.verified, true);
    assert.equal(result.callerCleanup.verified, true);
    assert.equal(result.error, null);
    assert.deepEqual(result.laterErrors, []);
  }

  return {run: expectedRun, status: result.status, starts: result.starts, samples: result.samples, anchor: result.anchor,
    error: result.error, entryFailure: result.entryFailure ?? null, recorderFailure: recorder?.failure ?? null,
    frameCount: recorder?.frameCount ?? null, readyAtMs: recorder?.records.find(row => row.kind === 'READY')?.atMs ?? null,
    permitAtMs: recorder?.records.find(row => row.kind === 'REFERENCE_PERMIT')?.atMs ?? null,
    p1, closeStatus: close.status, closeCalls: close.closeCalls,
    samePidStartExitVerified: close.status === 'CLOSED', exitProof: close.exitProof,
    remainingChecked: close.remainingChecked ?? false, remaining: close.remaining ?? null,
    guestProtectionUnchanged: result.protection.afterVerified, guestOfflineVerified: Boolean(before)};
}

export function readVerifiedResult(directory = root) {
  const attempt = path.join(directory, run);
  const received = path.join(attempt, 'received');
  const tools = path.join(attempt, 'tools');
  const closure = verifyClosure(tools);
  const config = read(path.join(tools, 'config.json'));
  const manifest = read(path.join(tools, 'manifest.json'));
  const task = taskCommand(config, closure.manifestSha256, manifest.files.find(row => row.name === 'diagnose.ps1').sha256);
  const binding = read(path.join(directory, 'deployment-binding.json'));
  const dispatch = read(path.join(attempt, 'run-dispatch.claim.json'));
  assert.deepEqual([binding.run, binding.manifestSha256], [run, closure.manifestSha256]);
  assert.deepEqual([dispatch.run, dispatch.manifestSha256, dispatch.task], [run, closure.manifestSha256, task.taskName]);

  const reply = read(path.join(attempt, 'run-dispatch.json'));
  assert.equal(reply.ok, true);
  assert.equal(reply.data.exitCode, 0);
  const transport = fs.readdirSync(attempt).filter(name => name.startsWith('transport-run-'));
  assert.equal(transport.length, 1);
  assert.deepEqual(read(path.join(attempt, transport[0])), reply);

  const inventories = fs.readdirSync(received).filter(name => /^return-inventory-[0-9a-f-]+\.json$/u.test(name));
  assert.ok(inventories.length > 0);
  const originals = planCollection(read(path.join(received, inventories[0])));
  for (const name of inventories.slice(1)) assert.deepEqual(planCollection(read(path.join(received, name))), originals);
  const documents = {};
  for (const pin of originals.available) {
    const file = path.join(received, pin.name);
    const stat = fs.lstatSync(file);
    assert.ok(stat.isFile() && !stat.isSymbolicLink(), pin.name);
    const bytes = fs.readFileSync(file);
    assert.equal(bytes.length, pin.bytes, pin.name);
    assert.equal(digest(bytes), pin.sha256, pin.name);
    if (pin.name.endsWith('.json')) documents[pin.name] = JSON.parse(bytes);
  }
  assert.ok(originals.missing.every(name => !fs.existsSync(path.join(received, name))));
  const summary = verifyOutcome({run, config, manifestSha256: closure.manifestSha256, documents});
  const hostBefore = read(path.join(directory, 'host-before.json'));
  const hostAfter = read(path.join(directory, 'host-after.json'));
  const hostProtectionUnchanged = hostAfter.matches === true;
  if (hostProtectionUnchanged) {
    assert.deepEqual(hostBefore.inventory, hostAfter.inventory);
    assert.deepEqual(hostBefore.counts, hostAfter.counts);
  }
  return {summary: {...summary, manifestSha256: closure.manifestSha256,
    resultSha256: originals.available.find(row => row.name === 'result.json').sha256,
    originalsVerified: originals.available.length, missing: originals.missing, hostProtectionUnchanged},
  documents, attempt, received, task};
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  assert.ok([undefined, 'archive'].includes(process.argv[2]));
  const {summary} = readVerifiedResult();
  if (process.argv[2] === 'archive') {
    fs.writeFileSync(path.join(root, 'result-verification.json'), JSON.stringify({...summary, utc: new Date().toISOString()}, null, 2) + '\n', {flag: 'wx'});
  }
  console.log(JSON.stringify(summary));
}
