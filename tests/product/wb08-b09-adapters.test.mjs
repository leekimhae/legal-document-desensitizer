import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { verifyBundle, verifyPostcheck, utc } from '../../tools/wb08/b09/verify-postcheck.mjs';
import { fixture, refreshIntegrity, root, time } from './fixtures/wb08-b09-evidence.mjs';

function withDynamicAcl() {
  const f = fixture();
  const target = `${root}\\runtime\\dynamic-output`;
  const [job] = f.spec.jobs;
  job.aclPaths.push(target);
  f.evidence.jobs[0].binding = structuredClone(job);
  f.evidence.jobs[0].preparedUtc = time(5);
  f.spec.dynamicAclPaths = [target];
  f.evidence.before.dynamicAclAbsent = [target];
  const row = { path: target, identity: '12345678:0000000000000002', sddl: 'O:SYG:SYD:PAI(A;;FA;;;SY)' };
  f.evidence.after.acl.push(row);
  f.evidence.aclCheckpoints = [{ jobId: job.jobId, userSid: f.spec.accountSid, startedUtc: time(4), endedUtc: time(4),
    firstGrantRequestedUtc: time(5), acl: [structuredClone(row)] }];
  return f;
}

test('postcheck accepts a bound pre-grant checkpoint alongside the unchanged static baseline', () => {
  const { spec, evidence } = withDynamicAcl();
  assert.equal(verifyPostcheck(spec, evidence).aclPaths, 3);
});

test('a runtime-discovered target can be enrolled after the original static snapshot', () => {
  const { spec, evidence } = withDynamicAcl();
  delete evidence.before.dynamicAclAbsent;
  assert.equal(verifyPostcheck(spec, evidence).aclPaths, 3);
});

test('predeclared absence evidence can coexist with another runtime-discovered target', () => {
  const { spec, evidence } = withDynamicAcl();
  const discovered = { ...evidence.after.acl.at(-1), path: `${root}\\runtime\\unplanned`, identity: '12345678:0000000000000003' };
  spec.dynamicAclPaths.push(discovered.path);
  spec.jobs[0].aclPaths.push(discovered.path);
  evidence.jobs[0].binding.aclPaths.push(discovered.path);
  evidence.after.acl.push(discovered);
  evidence.aclCheckpoints[0].acl.push(discovered);
  assert.equal(verifyPostcheck(spec, evidence).aclPaths, 4);
});

test('two native jobs cannot overlap the pre-grant baseline window for the same target', () => {
  const f = withDynamicAcl();
  const { spec, evidence } = f;
  const job = structuredClone(spec.jobs[0]);
  const originalJob = job.jobId;
  const originalSid = job.sid;
  job.jobId = '22222222-2222-4222-8222-222222222222';
  job.host.pid = 31;
  job.worker.pid = 32;
  job.sid = 'S-1-15-2-97-2-3-4-5-6-7';
  job.profileName = job.profileName.replace(originalJob, job.jobId);
  job.profilePath += '-second';
  job.journalPaths = job.journalPaths.map(p => p.replace(originalJob, job.jobId));
  const observed = structuredClone(evidence.jobs[0]);
  Object.assign(observed, { jobId: job.jobId, binding: job });
  Object.assign(observed.liveProfile, { profileName: job.profileName, sid: job.sid, path: job.profilePath });
  spec.jobs.push(job);
  evidence.jobs.push(observed);
  for (const snapshot of [evidence.before, evidence.after]) {
    const profile = snapshot.profiles.find(p => p.sid === originalSid);
    snapshot.profiles.push({ ...profile, profileName: job.profileName, sid: job.sid, path: job.profilePath });
    snapshot.residuals.push({ path: job.journalPaths[0], kind: 'journal', present: false, status: 'OBSERVED' });
  }
  const extra = evidence.processEvents.filter(e => e.process.pid === spec.jobs[0].host.pid || e.process.pid === spec.jobs[0].worker.pid)
    .map(e => ({ ...e, process: e.process.pid === spec.jobs[0].host.pid ? job.host : job.worker,
      parent: e.parent?.pid === spec.jobs[0].host.pid ? job.host : e.parent }));
  evidence.processEvents.push(...extra);
  evidence.processEvents.sort((a, b) => utc(a.utc) < utc(b.utc) ? -1 : utc(a.utc) > utc(b.utc) ? 1 : 0);
  evidence.processEvents.forEach((e, i) => { e.seq = i + 1; });
  refreshIntegrity(f);
  evidence.aclCheckpoints.push({ ...structuredClone(evidence.aclCheckpoints[0]), jobId: job.jobId });
  assert.throws(() => verifyPostcheck(spec, evidence), { message: 'B09_ACL_CHECKPOINT_OVERLAP' });
});

for (const [name, mutate, code] of [
  ['the job has no checkpoint', f => { f.evidence.aclCheckpoints = []; }, 'ACL_CHECKPOINT_COVERAGE'],
  ['the checkpoint predates job creation', f => { f.evidence.aclCheckpoints[0].startedUtc = time(3); }, 'ACL_CHECKPOINT_TIME'],
  ['the checkpoint ends at the first grant request', f => { f.evidence.aclCheckpoints[0].endedUtc = time(5); }, 'ACL_CHECKPOINT_TIME'],
  ['the first grant request is one tick after prepare', f => {
    f.evidence.aclCheckpoints[0].firstGrantRequestedUtc = time(5).replace(/(?:\.\d+)?Z$/u, '.0000001Z');
  }, 'ACL_CHECKPOINT_TIME'],
  ['the target was never observed absent', f => { f.evidence.before.dynamicAclAbsent = []; }, 'ACL_CHECKPOINT_ABSENCE'],
  ['the final target has replacement file identity', f => { f.evidence.after.acl.at(-1).identity = '12345678:0000000000000003'; }, 'ACL_DRIFT'],
  ['the final target retains changed ACL', f => { f.evidence.after.acl.at(-1).sddl = 'O:SYG:SYD:P(A;;FA;;;SY)'; }, 'ACL_DRIFT'],
  ['the same job SID is present before and after', f => {
    const sddl = `O:SYG:SYD:P(A;;FR;;;${f.spec.jobs[0].sid})`;
    f.evidence.after.acl.at(-1).sddl = sddl;
    f.evidence.aclCheckpoints[0].acl[0].sddl = sddl;
  }, 'RESIDUAL_SID_ACE'],
  ['a static target is dropped from the full before baseline', f => { f.evidence.before.acl.pop(); }, 'ACL_COVERAGE'],
]) {
  test(`dynamic ACL fails closed when ${name}`, () => {
    const f = withDynamicAcl();
    mutate(f);
    assert.throws(() => verifyPostcheck(f.spec, f.evidence), { message: `B09_${code}` });
  });
}

const withheld = 'never-archive-this-value';
const recorderPath = fileURLToPath(new URL('../../tools/wb08/b09/process-recorder.ps1', import.meta.url));
const nativeFixture = fileURLToPath(new URL('./fixtures/wb08-b09-adapters.ps1', import.meta.url));
const psArgs = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File'];

function runWithOpenStdin(script, args) {
  return new Promise((resolve, reject) => {
    const proc = spawn('powershell.exe', [...psArgs, script, ...args], { timeout: 20000, windowsHide: true });
    let stdout = '', stderr = '';
    proc.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    proc.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    proc.once('error', reject);
    proc.once('close', (status, signal) => resolve({ stdout, stderr, status, signal }));
  });
}

function assertEtwSessionAbsent() {
  const result = spawnSync('powershell.exe', [...psArgs, nativeFixture, '-Probe', 'session'], { encoding: 'utf8', timeout: 10000 });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(result.stdout.trim(), 'ABSENT');
}

test('B09 ETW decodes all eight manifest schemas and rejects truncated, unknown, and invalid records', { skip: process.platform !== 'win32' }, () => {
  const result = spawnSync('powershell.exe', [...psArgs, nativeFixture, '-Probe', 'codec'], { encoding: 'utf8', timeout: 15000 });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const { synthetic, registered } = JSON.parse(result.stdout);
  assert.equal(synthetic, 8);
  assert.ok(registered >= 2 && registered <= synthetic);
});

test('B09 ETW finish timeout closes an idle recorder and releases its owned session', { skip: process.platform !== 'win32' }, async () => {
  const control = await runWithOpenStdin(nativeFixture, ['-Probe', 'control']);
  assert.equal(control.signal, null);
  assert.equal(control.status, 0, control.stderr || control.stdout);
  assert.equal(control.stdout.trim(), 'B09_RECORDER_FINISH_TIMEOUT');
  if (process.env.B09_TEST_ETW === '1') {
    const recorder = await runWithOpenStdin(recorderPath, ['-FinishTimeoutSeconds', '1']);
    assert.equal(recorder.signal, null);
    assert.equal(recorder.status, 1);
    const [ready, error] = recorder.stdout.trim().split(/\r?\n/u).map(JSON.parse);
    assert.equal(ready.event, 'ready');
    assert.equal(error.code, 'B09_RECORDER_FINISH_TIMEOUT');
    assertEtwSessionAbsent();
  }
});

test('B09 ETW production recorder stops on EOF or explicitly refuses unavailable ETW', { skip: process.platform !== 'win32' }, () => {
  const run = spawnSync('powershell.exe', [...psArgs, recorderPath], { input: '', encoding: 'utf8', timeout: 30000 });
  assert.equal(run.error, undefined);
  const [first, last] = run.stdout.trim().split(/\r?\n/u).map(JSON.parse);
  if (first.event === 'ready') {
    assert.match(first.startedUtc, /\.\d{7}Z$/u);
    assert.equal(run.status, 1); // EOF must not sign an empty cohort.
    assert.equal(last.code, 'B09_RECORDER_CONTROL');
    assertEtwSessionAbsent();
  } else {
    assert.notEqual(process.env.B09_TEST_ETW, '1', run.stdout);
    assert.equal(first.event, 'error');
    assert.match(first.code, /^B09_ETW_(?:START|ENABLE)_5$/u);
    assert.equal(run.status, 1);
  }
});
function producerInputs({ spec, evidence }) {
  const [job] = evidence.jobs;
  const [exit] = evidence.processEvents.filter(e => e.kind === 'exit' && e.process.pid === job.binding.worker.pid);
  const frame = (utc, event, fields) => ({ utc, payload: { protocolVersion: 1, type: 'host', jobId: job.jobId, event, ...fields } });
  const { access, recovery, ...restart } = evidence.restart;
  const accessGrant = withheld + '-access';
  const recoveryGrant = withheld + '-recovery';
  const ipc = (c, input, result) => ({
    sessionId: c.sessionId, process: c.process, requestedUtc: c.requestedUtc, respondedUtc: c.respondedUtc,
    releaseId: c.request.releaseId,
    request: { protocolVersion: 1, action: c.request.action, requestId: c.request.requestId, workspaceId: c.request.workspaceId, ...input },
    response: c.response.ok ? { protocolVersion: 1, requestId: c.response.requestId, ok: true, result } :
      { protocolVersion: 1, requestId: c.response.requestId, ok: false, error: { code: c.response.error.code, message: withheld } },
  });
  spec.mainRecoveryRoot = `${spec.roots[0]}\\runtime`;
  return {
    spec, before: evidence.before, after: evidence.after, sessions: evidence.sessions, receipts: evidence.receipts,
    recorder: { coverage: evidence.coverage, processEvents: evidence.processEvents, remainingProcesses: evidence.remainingProcesses },
    native: { complete: true, errors: [], jobs: [{ binding: job.binding, liveProfile: job.liveProfile, createdUtc: job.createdUtc,
      prepareRequest: { utc: evidence.aclCheckpoints?.[0].firstGrantRequestedUtc ?? job.preparedUtc,
        payload: { protocolVersion: 1, type: 'host.prepare', jobId: job.jobId, recoveryRoot: spec.mainRecoveryRoot } },
      firstAuthorization: { source: 'MAIN_NATIVE_FIRST_ACL_REQUEST', jobId: job.jobId, process: spec.sessions[0].root,
        utc: evidence.aclCheckpoints?.[0].firstGrantRequestedUtc, aclPaths: job.binding.aclPaths },
      frames: [frame(job.preparedUtc, 'prepared', { sid: job.binding.sid }), frame(job.binding.worker.startedUtc, 'started', { pid: job.binding.worker.pid }),
        frame(job.exitedUtc, 'exited', { treeReaped: true, exitCode: exit.exitCode }),
        frame(job.cleanedUtc, 'cleaned', { runtimeAclRemoved: true, profileDeleted: true })] }] },
    aclCheckpoints: evidence.aclCheckpoints?.map(({ firstGrantRequestedUtc: _, ...checkpoint }) => checkpoint),
    main: {
      recoveryRoots: spec.sessions.map(s => ({ sessionId: s.id, process: s.root, utc: s.root.startedUtc, recoveryRoot: spec.mainRecoveryRoot, source: 'MAIN_EFFECTIVE_RECOVERY_ROOT' })),
      restart: { ...restart, access: {
        grant: ipc(access.grant, { ttlMs: access.grant.request.ttlMs, clientToken: withheld }, { ...access.grant.response, grantId: accessGrant }),
        positiveRead: ipc(access.positiveRead, { grantId: accessGrant, path: access.positiveRead.request.path }, { material: {
          path: access.positiveRead.request.path.split('/').slice(2).join('/'), digest: access.positiveRead.response.bodySha256,
          byteSize: access.positiveRead.response.bodyBytes, paragraphs: [withheld], heading: withheld } }),
        refusedRead: ipc(access.refusedRead, { grantId: accessGrant, path: access.refusedRead.request.path }),
      }, recovery: {
        confirmation: ipc(recovery.confirmation, { warningSha256: recovery.confirmation.request.warningSha256, warningText: withheld }, { ...recovery.confirmation.response, grantId: recoveryGrant }),
        completedRun: ipc(recovery.completedRun, { grantId: recoveryGrant, clientToken: withheld + '-old', passphrase: withheld }, { ...recovery.completedRun.response, body: withheld }),
        refusedRun: ipc(recovery.refusedRun, { grantId: recoveryGrant, clientToken: withheld + '-new' }),
      } },
    },
  };
}

test('assembler hash-binds a production-shaped projection and strips raw secrets', async () => {
  const { assembleB09Evidence, writeB09Bundle } = await import('../../tools/wb08/b09/evidence-assembler.mjs');
  const out = mkdtempSync(path.join(tmpdir(), 'b09-bundle-'));
  try {
    const input = producerInputs(withDynamicAcl());
    input.native.jobs[0].frames[1].payload.commandLine = withheld;
    input.recorder.processEvents[0].commandLine = withheld;
    const manifest = writeB09Bundle(out, input);
    assert.equal(verifyBundle(manifest).aclPaths, 3);
    for (const n of ['spec', 'evidence', 'bundle']) assert.doesNotMatch(readFileSync(path.join(out, `${n}.json`), 'utf8'),
      /never-archive-this-value|passphrase|paragraphs|grantId|"clientToken"|commandLine|"salt"/u);
    const archived = JSON.parse(readFileSync(path.join(out, 'evidence.json'), 'utf8'));
    assert.notEqual(archived.restart.access.grant.response.grantFingerprint, assembleB09Evidence(input).evidence.restart.access.grant.response.grantFingerprint);
    assert.throws(() => writeB09Bundle(out, input), { message: 'B09_BUNDLE_OUTPUT' });
  } finally { rmSync(out, { recursive: true, force: true }); }
});

for (const [name, mutate, code] of [
  ['dropped source events', input => { input.recorder.coverage.droppedEvents++; }, 'CONTINUITY_UNPROVEN'],
  ['source sampler error', input => { input.recorder.coverage.errors.push(withheld); }, 'CONTINUITY_UNPROVEN'],
  ['actual recovery root missing for the reopened Main', input => { input.main.recoveryRoots.pop(); }, 'MAIN_RECOVERY_ROOT_COVERAGE'],
  ['the reopened Main observed a different recovery root', input => { input.main.recoveryRoots[1].recoveryRoot = `${root}\\different`; }, 'MAIN_RECOVERY_ROOT_BINDING'],
  ['the Native journal is consistently rebound outside the observed Main root', input => {
    const job = input.native.jobs[0];
    const wrongRoot = `${root}\\different`;
    const wrongJournal = `${wrongRoot}\\${job.binding.jobId}.sidecar.json`;
    const originalJournal = job.binding.journalPaths[0];
    job.binding.journalPaths = input.spec.jobs[0].journalPaths = [wrongJournal];
    job.prepareRequest.payload.recoveryRoot = wrongRoot;
    for (const snapshot of [input.before, input.after]) snapshot.residuals.find(r => r.path === originalJournal).path = wrongJournal;
  }, 'JOURNAL_BINDING'],
  ['recording ends before the restarted Main', input => { input.recorder.coverage.endedUtc = time(14); }, 'EVENT_TIME'],
  ['omitted descendant even with a self-recomputed event digest', input => {
    input.recorder.processEvents = input.recorder.processEvents.filter(e => e.process.pid !== 21).map((e, i) => ({ ...e, seq: i + 1 }));
    const inventory = input.spec.processInventory;
    refreshIntegrity({ spec: input.spec, evidence: input.recorder });
    input.spec.processInventory = inventory;
  }, 'PROCESS_INVENTORY'],
  ['a denial containing a success result', input => { input.main.restart.access.refusedRead.response.result = withheld; }, 'MAIN_RESPONSE'],
  ['a credential copied into an otherwise valid metadata field', input => { input.spec.run = withheld; }, 'SECRET_IN_PROJECTION'],
  ['a data object with a custom JSON serializer', input => {
    Object.defineProperty(input.spec.processEvidence, 'toJSON', { value: () => ({ secret: withheld }) });
  }, 'PROJECTION_INPUT'],
  ['a foreign error that looks like a diagnostic code', input => {
    Object.defineProperty(input, 'main', { get() { throw new Error('B09_RAW_IPC_SECRET'); } });
  }, 'PROJECTION_INPUT'],
  ['a noncanonical account SID', input => { input.spec.accountSid = input.after.userSid = input.before.userSid = 'S-1-5-21-01-2-3-1001'; }, 'ACCOUNT_SID'],
  ['Native exit disagrees with the retained worker handle', input => { input.native.jobs[0].frames[2].payload.exitCode = 9; }, 'NATIVE_PROCESS_BINDING'],
  ['an invalid unarchived Native prepare timestamp', input => { input.native.jobs[0].prepareRequest.utc = time(5).replace('Z', '+00:00'); }, 'UTC'],
  ['a second journal claimed by the same Native prepare', input => {
    const job = input.native.jobs[0].binding;
    job.journalPaths.push(`${root}\\other\\${job.jobId}.sidecar.json`);
  }, 'NATIVE_PREPARE_REQUEST'],
  ['the first authorization claims an unrelated Main instance', input => { input.native.jobs[0].firstAuthorization.process = input.spec.sessions[1].root; }, 'ACL_GRANT_BINDING'],
  ['the Native prepare request was already sent before the claimed first authorization', input => { input.native.jobs[0].prepareRequest.utc = time(4); }, 'ACL_GRANT_BINDING'],
]) {
  test(`assembler rejects ${name}`, async () => {
    const { assembleB09Evidence } = await import('../../tools/wb08/b09/evidence-assembler.mjs');
    const input = producerInputs(withDynamicAcl());
    mutate(input);
    assert.throws(() => assembleB09Evidence(input), { message: `B09_${code}` });
  });
}

test('B09 ETW and real local process handles and native ACL snapshots flow through the bundle and verifier', { skip: process.platform !== 'win32' }, async t => {
  const { assembleB09Evidence, writeB09Bundle } = await import('../../tools/wb08/b09/evidence-assembler.mjs');
  const dir = mkdtempSync(path.join(tmpdir(), 'b09-native-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const testRoot = path.join(dir, 'scope');
  const out = path.join(dir, 'evidence');
  mkdirSync(out);
  const f = JSON.parse(JSON.stringify(withDynamicAcl()).replaceAll(JSON.stringify(root).slice(1, -1), () => JSON.stringify(testRoot).slice(1, -1)));
  const specPath = path.join(dir, 'plan.json');
  writeFileSync(specPath, JSON.stringify(f.spec), { flag: 'wx' });
  const capture = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', nativeFixture, specPath, dir, process.execPath,
    ...(process.env.B09_TEST_ETW === '1' ? ['-UseEtw'] : [])], { encoding: 'utf8', timeout: 40000 });
  assert.equal(capture.error, undefined);
  assert.equal(capture.status, 0, capture.stderr || capture.stdout);
  const sample = JSON.parse(capture.stdout);
  const { original, host, worker, reopened, helper } = sample.processes;
  const expected = [[original, null], [host, original], [worker, host], [reopened, null], [helper, reopened]];
  const byPid = (a, b) => a.pid - b.pid;
  const expectedLive = expected.map(([member, parent]) => ({
    pid: member.pid, parentPid: parent?.pid ?? capture.pid, name: path.basename(process.execPath),
  }));
  assert.deepEqual(sample.liveProcesses.sort(byPid), expectedLive.sort(byPid));
  const evidence = f.evidence;
  f.spec.accountSid = sample.before.userSid;
  f.spec.frozenUtc = sample.frozenUtc;
  f.spec.sessions[0].root = original;
  f.spec.sessions[1].root = reopened;
  f.spec.jobs[0].host = host;
  f.spec.jobs[0].worker = worker;
  f.spec.processInventory = expected.map(([process, parent], i) => ({ process, parent, sessionId: i < 3 ? 'original' : 'reopened', role: ['main', 'native-host', 'worker', 'main', 'helper'][i] }));
  f.spec.processEvidence = { eventCount: sample.report.coverage.rawEventCount, sha256: sample.report.coverage.rawEventSha256 };
  evidence.processEvents = sample.report.processEvents;
  evidence.coverage = sample.report.coverage;
  evidence.remainingProcesses = sample.report.remainingProcesses;
  evidence.sessions[0].root = original;
  evidence.sessions[1].root = reopened;
  evidence.sessions[0].closeRequestedUtc = sample.originalClose;
  evidence.sessions[1].closeRequestedUtc = sample.reopenedClose;
  evidence.before = sample.before;
  evidence.after = sample.after;
  const job = evidence.jobs[0];
  job.binding = structuredClone(f.spec.jobs[0]);
  Object.assign(job, { createdUtc: sample.created, preparedUtc: sample.prepared, exitedUtc: sample.workerReceipt, cleanedUtc: sample.cleaned });
  job.liveProfile.utc = sample.prepared;
  evidence.aclCheckpoints = [{ ...sample.checkpoint, firstGrantRequestedUtc: sample.firstGrant }];
  for (const call of [...Object.values(evidence.restart.access), ...Object.values(evidence.restart.recovery)]) {
    call.process = call.sessionId === 'original' ? original : reopened;
    call.requestedUtc = call.respondedUtc = call.sessionId === 'original' ? sample.oldCall : sample.newCall;
  }
  assert.equal(sample.report.coverage.errors.length, 0);
  assert.equal(sample.report.coverage.droppedEvents, 0);
  assert.equal(sample.report.coverage.rawEventCount, 10);
  assert.deepEqual(evidence.processEvents.filter(e => e.kind === 'start').map(e => [e.process, e.parent]), expected);
  assert.equal(evidence.processEvents.find(e => e.kind === 'exit' && e.process.pid === worker.pid).exitCode, 7);
  assert.equal(evidence.processEvents.find(e => e.kind === 'exit' && e.process.pid === helper.pid).exitCode, 259);
  assert.match(worker.startedUtc, /\.\d{7}Z$/u);
  assert.equal(sample.outsideVerified, true);
  assert.equal(sample.pinChecks, true);
  assert.deepEqual(sample.reuse.coverage.errors, ['B09_ETW_PARENT_SEQUENCE']);
  assert.deepEqual(sample.reuse.processEvents.map(e => [e.kind, e.process]), [['start', original], ['exit', original]]);
  const input = producerInputs(f);
  assert.equal(verifyBundle(writeB09Bundle(out, input)).processes, 5);
  assert.throws(() => assembleB09Evidence({ ...input, after: sample.drifted }), { message: 'B09_ACL_DRIFT' });
  assert.throws(() => assembleB09Evidence({ ...input, aclCheckpoints: [] }), { message: 'B09_ACL_CHECKPOINT_COVERAGE' });
  assert.equal(sample.unpinned.coverage.errors.includes('B09_PROCESS_HANDLE_IDENTITY'), true);
  assert.equal(sample.unpinned.coverage.droppedEvents, 1);
  assert.equal(sample.unpinned.processEvents.some(e => e.kind === 'exit'), false);
  assert.deepEqual(sample.missingStop.coverage.errors, ['B09_ETW_STOP_MISMATCH']);
  assert.equal(sample.missingStop.coverage.droppedEvents, 1);
  assert.equal(sample.missingStop.processEvents.some(e => e.kind === 'exit'), false);
});
