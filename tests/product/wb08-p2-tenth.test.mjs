import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import test from 'node:test';
import {verifyOutcome} from '../../artifacts/WB-08/p2-tenth-20261119/verify-result.mjs';
import {cleanupDisposition, verifyTaskCleanup} from '../../artifacts/WB-08/p2-tenth-20261119/closeout.mjs';
import {assertAdministrativeCloseout, buildAdministrativeScript} from '../../artifacts/WB-08/p2-tenth-20261119/completed-task-closeout.mjs';

const run = 'p2-readiness-diag-20261119-10';
const quiet = Object.fromEntries([
  'forceUsed', 'caseCreated', 'businessReplayed', 'fullR4PassClaimed', 'nextRoundAllowed',
  'functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady',
].map(key => [key, false]));

function fixture() {
  const config = {run, install: String.raw`C:\PaddleCandidate-05\CaseRedactor-Paddle`, account: 'DESKTOP-NTBK127\\小李', session: 1, protection: {
    directories: [{}], files: [{}], additionalRoots: ['old'], flatEvidenceFiles: [{}],
  }};
  const manifestSha256 = 'a'.repeat(64);
  const node = {role: 'GUI', mainPid: 100, startedUtc: '2026-11-18T16:00:00.0000000Z', parentPid: 99, handle: 200,
    visible: true, account: config.account, session: 1, exe: 'candidate/electron.exe'};
  const {visible, ...binding} = node;
  const anchor = {...binding, run, bindingStage: 'WINDOW', lineage: [node], entry: config.install + '\\start-portable.cmd',
    launcher: String.raw`C:\Windows\System32\cmd.exe`, parameters: '/d /c start-portable.cmd'};
  const close = {status: 'CLOSED', forceUsed: false, anchor, normalCloseRequested: true, closeCalls: 1, before: {...binding, visible},
    remainingChecked: true, remaining: [], error: null, remainingError: null, errors: [], exitProof: {
      checked: true, exited: true, pid: 100, startedUtc: anchor.startedUtc, exitUtc: '2026-11-18T16:00:30.0000000Z',
      source: 'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE',
    }};
  const recorder = {cleanup: {verified: true}, records: [], frameCount: 5, productStarts: 0, uiaSamples: 0,
    nextStageAllowed: false, p1DecisionChanged: false};
  const result = {schemaVersion: 1, kind: 'WB08_P2_READINESS_DIAGNOSTIC_RESULT', run, status: 'DIAGNOSTIC_COMPLETED',
    maxStarts: 1, starts: 1, maxSamples: 1, samples: 1, anchor, close, recorder, callerCleanup: {verified: true},
    error: null, laterErrors: [], verdict: {status: 'FAIL', reasons: ['COMPLETE_TREE_REQUIRED']},
    protection: {beforeVerified: true, afterVerified: true, oldDirectories: 1, oldFiles: 1, additionalRoots: 1, flatEvidenceFiles: 1},
    ...quiet};
  const network = [{Name: 'Ethernet0', Status: 'Disconnected'}];
  const context = {identity: config.account, session: config.session, elevated: false, psVersion: '5.1.1',
    apartment: 'STA', effectivePolicy: 'Restricted', processPolicy: null, originalCommandVerified: true,
    scopes: ['CurrentUser', 'LocalMachine', 'MachinePolicy', 'Process', 'UserPolicy'].map(scope => ({scope, policy: 'Undefined'}))};
  const documents = {
    'result.json': result,
    'before.json': {kind: 'WB08_P2_BEFORE', run, protection: {id: 'prior'}, network, context, manifest: {sha256: manifestSha256}},
    'after.json': {kind: 'WB08_P2_AFTER', run, protection: {id: 'prior'}, network, context, protectionUnchanged: true,
      output: {directories: [{}], files: []}},
    'start.claim.json': {run, maxStarts: 1, maxSamples: 1},
    'sample.claim.json': {run, maxSamples: 1, anchor},
    'anchor.json': anchor,
    'sample.json': {kind: 'WB08_P2_SINGLE_SAMPLE', run, samples: 1, observation: {sample: {
      anchor, mainPid: 100, treeComplete: false,
      treeDiagnostics: {stage: 'NODE', failedIndex: 2, property: 'ProcessId', subCondition: 'PID_DIFFERS'},
      fieldCandidates: [], fieldCandidateDiagnostics: {}, visible: {mainRect: null, fields: [], buttons: []},
    }, verdict: result.verdict}},
    'close-proof.json': close,
    'recorder-report.json': recorder,
  };
  return {run, config, manifestSha256, documents};
}

test('one legitimate P1 diagnostic can close correctly while its tree verdict remains failed', () => {
  const evidence = fixture();
  const summary = verifyOutcome(evidence);
  assert.equal(summary.samePidStartExitVerified, true);
  assert.equal(summary.guestProtectionUnchanged, true);
  assert.equal(summary.p1.verdict.status, 'FAIL');
  assert.equal(summary.p1.treeDiagnostics.failedIndex, 2);
  assert.equal(summary.p1.windowVisible, true);
  assert.deepEqual(summary.p1.fieldCandidates, []);
});

test('a first-window failure preserves unknown close and zero samples', () => {
  const evidence = fixture();
  const docs = evidence.documents;
  const result = docs['result.json'];
  const close = {status: 'UNKNOWN', forceUsed: false, anchor: null, normalCloseRequested: false, closeCalls: 0,
    remainingChecked: true, remaining: [{ProcessId: 101}], error: {code: 'P2_CLOSE_GUI_ANCHOR_REQUIRED'}, exitProof: null};
  Object.assign(result, {status: 'FAIL', samples: 0, anchor: null, verdict: null,
    error: {stage: 'WINDOW', code: 'P2_RECORDER_ENTRY_UNPROVEN'}, close});
  docs['close-proof.json'] = close;
  for (const name of ['anchor.json', 'sample.claim.json', 'sample.json']) delete docs[name];
  const summary = verifyOutcome(evidence);
  assert.equal(summary.p1, null);
  assert.equal(summary.samePidStartExitVerified, false);
  assert.equal(summary.closeStatus, 'UNKNOWN');
  assert.equal(cleanupDisposition({summary, canUseBoundCleanup: false, hasCleanupReceipt: false}), 'HOLD_UNPROVEN_CLOSE');
});

test('nonadmission can preserve 0/0 without guest protection being verified', () => {
  const evidence = fixture();
  const docs = evidence.documents;
  const close = {status: 'NOT_STARTED', forceUsed: false, anchor: null, normalCloseRequested: false, closeCalls: 0,
    exitProof: null};
  const result = docs['result.json'];
  Object.assign(result, {status: 'FAIL', starts: 0, samples: 0, anchor: null, verdict: null,
    error: {stage: 'ADMISSION', code: 'P2_ORDINARY_CONTEXT_REQUIRED'}, close, recorder: null});
  Object.assign(result.protection, {beforeVerified: false, afterVerified: false});
  for (const name of ['start.claim.json', 'anchor.json', 'sample.claim.json', 'sample.json', 'before.json', 'after.json']) delete docs[name];
  docs['close-proof.json'] = close;
  docs['recorder-report.json'] = null;
  const summary = verifyOutcome(evidence);
  assert.equal(summary.guestProtectionUnchanged, false);
  assert.equal(cleanupDisposition({summary, canUseBoundCleanup: false, hasCleanupReceipt: false}), 'HOLD_BOUND_CLEANUP_UNVERIFIED');
});

test('verification rejects scope drift, a foreign run and a false same-instance claim', () => {
  for (const change of [
    d => { d['result.json'].samples = 2; },
    d => { d['result.json'].nextRoundAllowed = true; },
    d => { d['sample.claim.json'].run = 'p2-readiness-diag-20261119-09'; },
    d => { d['result.json'].anchor.run = 'p2-readiness-diag-20261119-09'; },
    d => { d['result.json'].anchor.parameters = '/d /c unrelated.cmd'; },
    d => { d['close-proof.json'].exitProof = {...d['close-proof.json'].exitProof, pid: 101}; },
    d => { d['sample.json'].observation.sample.mainPid = 101; },
    d => { d['after.json'].network = [{Name: 'Ethernet0', Status: 'Up'}]; },
  ]) {
    const evidence = fixture();
    change(evidence.documents);
    assert.throws(() => verifyOutcome(evidence));
  }
});

test('cleanup evidence binds the guest XML hash, actual task name and exact argument', () => {
  const task = {taskName: 'WB08-P2-READINESS-DIAG-20261119-10', argument: '-NoProfile -EncodedCommand AAA='};
  const command = String.raw`C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe`;
  const xml = `<Task><RegistrationInfo><URI>\\${task.taskName}</URI></RegistrationInfo><UserId>S-1-5-21-2495684262-3924623351-999977332-1001</UserId><LogonType>InteractiveToken</LogonType><Actions><Exec><Command>${command}</Command><Arguments>${task.argument}</Arguments></Exec></Actions></Task>`;
  const xmlBytes = Buffer.from(xml);
  const xmlSha256 = createHash('sha256').update(xmlBytes).digest('hex');
  const receipt = {ok: true, data: {exitCode: 0}};
  assert.deepEqual(verifyTaskCleanup({receipt, xmlBytes, task}), {taskUnregistered: true, xmlSha256});
  assert.throws(() => verifyTaskCleanup({receipt, xmlBytes: Buffer.from(xml.replace('-NoProfile', '-ExecutionPolicy Bypass')), task}));
  assert.throws(() => verifyTaskCleanup({receipt, xmlBytes: Buffer.from(xml.replace('-10', '-09')), task}));
  assert.throws(() => verifyTaskCleanup({receipt, xmlBytes: Buffer.from(xml.replace('-1001', '-500')), task}));
  assert.equal(cleanupDisposition({summary: {samePidStartExitVerified: true}, canUseBoundCleanup: true,
    hasCleanupReceipt: false}), 'BOUND_TASK_CLEANUP_READY');
});

test('administrative task cleanup requires current user confirmation and preserves unproven same-instance exit', () => {
  const folder = new URL('../../artifacts/WB-08/p2-tenth-20261119/', import.meta.url);
  const bytes = file => fs.readFileSync(new URL(file, folder));
  const hash = file => createHash('sha256').update(bytes(file)).digest('hex');
  const received = run + '/received/';
  const result = JSON.parse(bytes(received + 'result.json'));
  const confirmation = {run, source: 'USER_MESSAGE_THIS_TURN', userStatement: '已用窗口右上角正常关闭', normalClosed: true,
    recordedUtc: new Date(Date.parse(result.utc) + 1000).toISOString(), originalCloseStatus: 'UNKNOWN', samePidStartExitVerified: false};
  const bindings = {result, confirmation, resultSha: hash(received + 'result.json'), closeSha: hash(received + 'close-proof.json'),
    manifestSha: hash(run + '/tools/manifest.json'), argumentSha: JSON.parse(bytes('host-pre-dispatch.json')).taskArgumentSha256};
  for (const invalid of [null, {...confirmation, userStatement: ''}, {...confirmation, recordedUtc: result.utc},
    {...confirmation, source: 'PREVIOUS_USER_MESSAGE'}, {...confirmation, samePidStartExitVerified: true}]) {
    assert.throws(() => assertAdministrativeCloseout(result, invalid), /P2_ADMIN_CLOSEOUT/u);
  }
  assert.throws(() => buildAdministrativeScript({...bindings, resultSha: '0'.repeat(64)}), /P2_ADMIN_CLOSEOUT/u);
  const script = buildAdministrativeScript(bindings);
  assert.ok(script.includes(hash(received + 'recorder-report.json')));
  assert.match(script, /Unregister-ScheduledTask/u);
  assert.match(script, /originalCloseStatus='UNKNOWN';productCloseSource='USER_REPORTED_NORMAL_CLOSE';processExitVerified=\$false/u);
  assert.doesNotMatch(script, /Stop-Process|CloseMainWindow|Get-NetAdapter|AutomationElement|Start-Process/u);
  const parse = "$errors=$null;$tokens=$null;$null=[Management.Automation.Language.Parser]::ParseInput([Console]::In.ReadToEnd(),[ref]$tokens,[ref]$errors);if($errors.Count){exit 1}";
  const parsed = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(parse, 'utf16le').toString('base64')],
    {input: script, encoding: 'utf8', windowsHide: true});
  assert.equal(parsed.status, 0, parsed.stderr || parsed.error?.message);
});
