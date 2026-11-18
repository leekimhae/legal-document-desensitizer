import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

const artifact = path.resolve('artifacts/WB-08/p2-ninth-20261119');
const directory = path.join(artifact, 'local-tools');
const prior = path.resolve('artifacts/WB-08/p2-eighth-20261118');
const priorRun = 'p2-readiness-diag-20261118-08';
const previousTools = path.join(prior, priorRun, 'tools');
const run = 'p2-readiness-diag-20261119-09';
const guestBase = String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks`;
const guestRoot = path.win32.join(guestBase, run);
const outputRoot = String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261119-09`;
const networkRoot = path.win32.join(guestBase, 'p2-ninth-network-precheck-20261119-09');
const networkTask = 'WB08-P2-NINTH-NETWORK-20261119-09';
const additionalRoots = [
  path.win32.join(guestBase, priorRun),
  String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261118-08`,
  path.win32.join(guestBase, 'p2-baseline-measurement-20261118-01'),
  networkRoot,
];
const localMembers = ['diagnose.ps1', 'driver.mjs', 'prepare.mjs', 'transport.mjs'];
const defaults = {pollMs:20,maxGapMs:100,maxCallMs:100,maxCaptureMs:1500,maxFrames:50,maxPins:32,maxRecords:200};
const recorder = path.resolve('tools/wb08/p2-recorder/recorder.ps1');
const recorderSha = 'd714b3a46815b3e8987b76c8634e64501211e7f0aaaa8991b50b008569498682';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const load = file => import(pathToFileURL(file));
const q = s => "'" + s.replaceAll("'", "''") + "'";

function fixture(t, api) {
  const prefix = 'wb08-p2-ninth-preparation-';
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    const target = fs.realpathSync(temporary);
    assert.equal(path.dirname(target), fs.realpathSync(os.tmpdir()));
    assert.ok(path.basename(target).startsWith(prefix));
    fs.rmSync(target, {recursive:true, force:true});
  });
  const config = read(path.join(previousTools, 'config.json'));
  Object.assign(config, {run, guestRoot, outputRoot, recorder:{...defaults}});
  config.protection.additionalRoots = [...api.protectedRoots];
  const sources = api.required.filter(name => name !== 'config.json').map(name => {
    const base = localMembers.includes(name) ? directory : previousTools;
    return {name, source:name === 'recorder.ps1' ? recorder : path.join(base, name)};
  });
  return {root:path.join(temporary, 'fixture-tools'), config, sources};
}

function ps(body, payload = null) {
  const code = `
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$text=[IO.File]::ReadAllText(${q(path.join(directory, 'diagnose.ps1'))},[Text.UTF8Encoding]::new($false,$true))
$tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'NINTH_PARSE_FAILED'}
foreach($definition in $ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true)){
 . ([scriptblock]::Create($definition.Extent.Text))
}
$inputText=[Console]::In.ReadToEnd();$payload=if($inputText){$inputText|ConvertFrom-Json}else{$null}
${body}`;
  // Load definitions only. The owning guest entry and generated task commands never execute.
  const result = spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(code, 'utf16le').toString('base64'),
  ], {input:payload === null ? '' : JSON.stringify(payload), encoding:'utf8', windowsHide:true, timeout:20000});
  assert.equal(result.status, 0, String(result.error ?? '') + result.stderr + result.stdout);
  return JSON.parse(result.stdout.replace(/^\uFEFF/u, ''));
}

test('ninth uses fresh identities and preserves all 877 prior occurrences plus four known roots and ten independent pins', async () => {
  const [api, old, network] = await Promise.all([
    load(path.join(directory, 'prepare.mjs')),
    load(path.join(prior, 'local-tools', 'prepare.mjs')),
    load(path.join(directory, 'network.mjs')),
  ]);
  assert.deepEqual({run:api.run, guestRoot:api.guestRoot, outputRoot:api.outputRoot}, {run, guestRoot, outputRoot});
  assert.deepEqual(api.recorderDefaults, defaults);
  assert.deepEqual(api.required, old.required);
  assert.equal(api.required.length, 14);
  assert.deepEqual(api.protectedRoots, [...old.protectedRoots, ...additionalRoots]);
  assert.equal(api.protectedRoots.length, 28);
  assert.equal(197 + 651 + 5 + api.protectedRoots.length, 881);
  assert.deepEqual(api.flatEvidencePaths, old.flatEvidencePaths);
  assert.equal(api.flatEvidencePaths.length, 10);
  assert.ok(!api.protectedRoots.includes(guestRoot) && !api.protectedRoots.includes(outputRoot));
  assert.equal(network.run, run);
  assert.equal(network.guestRoot, networkRoot);
  assert.equal(network.task, networkTask);
  assert.equal(network.hostRoot, path.join(artifact, 'network-prerequisite'));
});

test('ninth refuses older scope, changed budgets and changed protection before creating a closure', async t => {
  const api = await load(path.join(directory, 'prepare.mjs'));
  const mutations = {
    run: c => { c.run = priorRun; },
    guestRoot: c => { c.guestRoot = additionalRoots[0]; },
    outputRoot: c => { c.outputRoot = additionalRoots[1]; },
    starts: c => { c.budget.maxStarts = 2; },
    samples: c => { c.budget.maxSamples = 2; },
    shortRoots: c => { c.protection.additionalRoots.pop(); },
    order: c => { c.protection.additionalRoots.reverse(); },
    flat: c => { c.protection.flatEvidenceFiles[0].bytes = true; },
  };
  for (const key of Object.keys(defaults)) mutations[key] = c => { c.recorder[key]++; };
  for (const [name, mutate] of Object.entries(mutations)) {
    const f = fixture(t, api);
    mutate(f.config);
    assert.throws(() => api.writeDiagnostic(f), /P2_SCOPE|P2_FLAT_EVIDENCE_SCHEMA/u, name);
    assert.equal(fs.existsSync(f.root), false, name);
  }
});

test('closure pins the approved recorder alone among frozen production members and retains exact P1 bytes', async t => {
  const api = await load(path.join(directory, 'prepare.mjs'));
  const f = fixture(t, api);
  const report = api.writeDiagnostic(f);
  const manifestPath = path.join(f.root, 'manifest.json');
  const manifest = read(manifestPath);
  assert.equal(report.run, run);
  assert.equal(report.vmActions, 0);
  assert.equal(report.files, 14);
  assert.equal(report.manifestSha256, sha(fs.readFileSync(manifestPath)));
  const oldBytes = fs.readFileSync(path.join(previousTools, 'manifest.json'));
  assert.equal(sha(oldBytes), '16bef82a9dae62b8f6d56bdda19e5ba999eeaa7c77a0ea55102cfeeac4f71c03');
  const old = JSON.parse(oldBytes);
  const unchangedSources = ({files}) => files.filter(row => !['config.json', 'recorder.ps1', ...localMembers].includes(row.name));
  assert.deepEqual(unchangedSources(manifest), unchangedSources(old));
  const patched = manifest.files.find(row => row.name === 'recorder.ps1');
  assert.equal(patched.sha256, recorderSha);
  assert.notEqual(patched.sha256, old.files.find(row => row.name === 'recorder.ps1').sha256);
  assert.equal(manifest.files.find(row => row.name === 'readiness.ps1').sha256, '6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850');
  assert.ok(!manifest.files.some(row => row.name.includes('observation')));
  const config = read(path.join(f.root, 'config.json'));
  const priorConfig = read(path.join(previousTools, 'config.json'));
  for (const key of ['directories', 'files', 'flatEvidenceFiles']) {
    assert.deepEqual(config.protection[key], priorConfig.protection[key], key);
  }
  assert.deepEqual(config.installPins, priorConfig.installPins);
  assert.throws(() => api.writeDiagnostic(f), /P2_ROOT_COLLISION/u);
  assert.equal(sha(fs.readFileSync(manifestPath)), report.manifestSha256);
});

test('task commands use only the new root, unchanged ordinary principal and pinned PowerShell 5.1 entry', async t => {
  const api = await load(path.join(directory, 'prepare.mjs'));
  const f = fixture(t, api);
  const report = api.writeDiagnostic(f);
  const manifest = read(path.join(f.root, 'manifest.json'));
  const task = api.taskCommand(f.config, report.manifestSha256, manifest.files.find(row => row.name === 'diagnose.ps1').sha256);
  assert.equal(task.taskName, 'WB08-' + run.toUpperCase());
  assert.ok(task.bootstrap.includes(q(guestRoot)));
  assert.ok(!task.bootstrap.includes(q(additionalRoots[0])));
  assert.match(task.argument, /^-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand /u);
  assert.match(task.script, /-UserId 'DESKTOP-NTBK127\\小李' -LogonType Interactive -RunLevel Limited/u);
  assert.doesNotMatch(task.script + task.bootstrap, /Bypass|Stop-Process|\.Kill\(/iu);
  const rows = [
    {name:'bootstrap', text:task.bootstrap}, {name:'register', text:task.script},
    {name:'cleanup', text:api.cleanupCommand(f.config, task)},
  ];
  const r = ps(`
$rows=@(foreach($row in $payload){
 $t=$null;$e=$null;$null=[Management.Automation.Language.Parser]::ParseInput($row.text,[ref]$t,[ref]$e)
 @{name=$row.name;errors=$e.Count}
});@{version=$PSVersionTable.PSVersion.ToString();rows=$rows}|ConvertTo-Json -Depth 5`, rows);
  assert.match(r.version, /^5\.1\./u);
  assert.deepEqual(r.rows, rows.map(row => ({name:row.name, errors:0})));
});

test('guest admits one original entry attempt before the Fake start and preserves the single-sample and close call sites', async () => {
  const api = await load(path.join(directory, 'prepare.mjs'));
  const r = ps(`
$config=@{install='C:\\fixture';account='fixture\\user';session=1;recorder=$payload}
$budget=@{starts=[int]0;launchAttempted=$false};$script:seen=0
$start={param($i,$r)$script:seen=$budget.starts;throw 'FAKE_START_FAILURE'}
$errors=@(foreach($i in 1..2){try{$null=Start-P2NinthOriginalEntry 'C:\\fixture' $budget $start 'C:\\tool'}catch{$_.Exception.Message}})
$commands=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.CommandAst]},$true)|ForEach-Object{$_.GetCommandName()})
$members=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.InvokeMemberExpressionAst]},$true)|ForEach-Object{$_.Member.Value})
@{roots=@(Get-P2NinthAdditionalRoots);recorder=(Get-P2NinthRecorderConfig $config);starts=$budget.starts;attempted=$budget.launchAttempted;seen=$script:seen;errors=$errors;original=($text-match"-ArgumentList '/d /c start-portable.cmd' -WindowStyle Hidden");startCommands=@($commands|Where-Object{$_-ceq'Start-Process'}).Count;samples=@($commands|Where-Object{$_-ceq'Read-R17InitialSample'}).Count;closes=@($members|Where-Object{$_-ceq'CloseMainWindow'}).Count;forbidden=@($commands|Where-Object{$_-match'^(Stop-Process|Wait-R17InitialReadiness|Register-CimIndicationEvent|Set-ExecutionPolicy|Set-NetAdapter)$'})}|ConvertTo-Json -Depth 8`, defaults);
  assert.deepEqual(r.roots, api.protectedRoots);
  for (const [key, value] of Object.entries(defaults)) assert.equal(r.recorder[key], value);
  assert.equal(r.starts, 1);
  assert.equal(r.seen, 1);
  assert.equal(r.attempted, true);
  assert.deepEqual(r.errors, ['FAKE_START_FAILURE', 'P2_START_BUDGET_SPENT']);
  assert.equal(r.original, true);
  assert.equal(r.startCommands, 1);
  assert.equal(r.samples, 1);
  assert.equal(r.closes, 1);
  assert.deepEqual(r.forbidden, []);
});

test('normal close uses one bound GUI instance and rejects a mismatched process start before a close call', () => {
  const outcome = ps(`
$start='2026-11-19T00:00:00.0000000Z';$end='2026-11-19T00:00:01.0000000Z'
$anchor=[pscustomobject]@{role='GUI';bindingStage='WINDOW';mainPid=91;parentPid=90;startedUtc=$start;session=1;exe='C:\\fixture\\electron.exe';account='fixture\\user';handle=[long]712}
$pin=[pscustomobject]@{Pid=91;StartedUtc=$start};$script:closeCalls=0;$script:metadataCalls=0
$pin|Add-Member ScriptMethod ExitProof { if($script:closeCalls){[pscustomobject]@{Checked=$true;Exited=$true;ExitUtc=$end;Source='GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE'}}else{[pscustomobject]@{Checked=$true;Exited=$false}} }
$wrapper=[pscustomobject]@{Id=91;MainWindowHandle=[IntPtr]712}
$wrapper|Add-Member ScriptMethod CloseMainWindow {$script:closeCalls++;$true}
$wrapper|Add-Member ScriptMethod Dispose {}
$provider=@{Metadata={param($p,$r)$script:metadataCalls++;$anchor}}
$deps=@{ReadProcess={param($id)$wrapper};Snapshot={param($i)@{completed=$true;remaining=@();error=$null;errors=@()}};Sleep={throw 'UNEXPECTED_SLEEP'}}
$good=Close-P2NinthOwnedProcess $anchor 'C:\\fixture' $pin $provider $deps
$pin.StartedUtc=$end
$wrongBirth=Close-P2NinthOwnedProcess $anchor 'C:\\fixture' $pin $provider $deps
@{good=$good;wrongBirth=$wrongBirth;closeCalls=$script:closeCalls;metadataCalls=$script:metadataCalls}|ConvertTo-Json -Depth 16`);
  assert.equal(outcome.closeCalls, 1);
  assert.equal(outcome.metadataCalls, 2);
  assert.equal(outcome.good.status, 'CLOSED');
  assert.equal(outcome.good.closeCalls, 1);
  assert.equal(outcome.good.exitProof.startedUtc, outcome.good.anchor.startedUtc);
  assert.equal(outcome.good.exitProof.pid, outcome.good.anchor.mainPid);
  assert.deepEqual(outcome.good.remaining, []);
  assert.equal(outcome.wrongBirth.status, 'UNKNOWN');
  assert.equal(outcome.wrongBirth.closeCalls, 0);
  assert.equal(outcome.wrongBirth.error.code, 'P2_CLOSE_GUI_ANCHOR_REQUIRED');
});

test('a single Fake P1 sample keeps tree diagnostics, field candidates and visibility with a fresh claim', async t => {
  const api = await load(path.join(directory, 'prepare.mjs'));
  const f = fixture(t, api);
  fs.mkdirSync(f.root);
  const r = ps(`
$script:P2Root=$payload.root;$script:P2Samples=0;$script:sampleCalls=0
function Read-R17InitialSample($Anchor){
 $script:sampleCalls++
 [pscustomobject]@{context=$null;product=$null;mainRect=@{width=100};fields=@();buttons=@();contextError=$null;
 treeDiagnostics=@{stage='FIXTURE_PROPERTY';processId=91};fieldCandidates=@(@{type='Edit';pid=91;offscreen=$false});
 fieldCandidateDiagnostics=@{complete=$true}}
}
function Get-R17InitialVerdict($Sample){@{stage='FIXTURE_VERDICT'}}
$observation=Invoke-P2SingleSample @{mainPid=91}
$repeat=$null;try{$null=Invoke-P2SingleSample @{mainPid=91}}catch{$repeat=$_.Exception.Message}
@{observation=$observation;repeat=$repeat;samples=$script:P2Samples;calls=$script:sampleCalls}|ConvertTo-Json -Depth 12`, {root:f.root});
  assert.equal(r.samples, 1);
  assert.equal(r.calls, 1);
  assert.equal(r.repeat, 'P2_SAMPLE_BUDGET_SPENT');
  assert.deepEqual(r.observation.sample.treeDiagnostics, {stage:'FIXTURE_PROPERTY', processId:91});
  assert.deepEqual(r.observation.sample.fieldCandidates, [{type:'Edit',pid:91,offscreen:false}]);
  assert.deepEqual(r.observation.sample.fieldCandidateDiagnostics, {complete:true});
  assert.deepEqual(r.observation.sample.visible, {mainRect:{width:100}, fields:[], buttons:[]});
  const claim = read(path.join(f.root, 'sample.claim.json'));
  assert.equal(claim.run, run);
  assert.equal(claim.maxSamples, 1);
  assert.equal(claim.anchor.mainPid, 91);
});

test('dispatch authorization requires current cable confirmation, ordinary readback, cleanup and a frozen run task', async t => {
  const api = await load(path.join(directory, 'prepare.mjs'));
  const f = fixture(t, api);
  const report = api.writeDiagnostic(f);
  const manifest = read(path.join(f.root, 'manifest.json'));
  const task = api.taskCommand(f.config, report.manifestSha256, manifest.files.find(row => row.name === 'diagnose.ps1').sha256);
  const networkSha256 = '1'.repeat(64);
  const xmlSha256 = '2'.repeat(64);
  const proof = {
    manifest, networkSha256, xmlSha256,
    authorization:{run, approvedSingleDiagnostic:true, notR18:true, p3Authorized:false, maxStarts:1, maxSamples:1,
      vmwareCable:{disconnected:true, source:'USER_CONFIRMED_THIS_TURN'}},
    deployment:{run, guestRoot, outputRoot, networkSha256, manifestSha256:report.manifestSha256,
      protectionPaths:881, flatEvidenceFiles:10, sourcePins:manifest.files.filter(row => row.name !== 'config.json')},
    network:{run, kind:'WB08_P2_NINTH_NETWORK_PREREQUISITE', status:'P2_NINTH_OFFLINE_CONTEXT_PASS',
      productStarts:0, uiaSamples:0, networkChanged:false, diagnosticGuestRootExists:false, outputRootExists:false,
      error:null, candidateProcesses:[], network:[{name:'Ethernet0', status:'Disconnected'}],
      flatEvidenceFiles:f.config.protection.flatEvidenceFiles,
      context:{identity:f.config.account, session:1, elevated:false, psVersion:'5.1.26100.9818', apartment:'STA',
        effectivePolicy:'Restricted', processPolicy:null,
        scopes:['CurrentUser','LocalMachine','MachinePolicy','Process','UserPolicy'].map(scope => ({scope,policy:'Undefined'}))}},
    cleanup:{task:networkTask, remaining:false, forceUsed:false, productStarts:0, uiaSamples:0, xmlSha256},
    preDispatch:{run, manifestSha256:report.manifestSha256, task:task.taskName,
      taskArgumentSha256:sha(Buffer.from(task.argument,'utf8')), hostOldFrozen:true, networkFrozen:true},
  };
  const validate = (value, mode = 'run') => api.assertDispatchProof(value, f.config, report, task, mode);
  assert.doesNotThrow(() => validate(proof, 'stage'));
  assert.doesNotThrow(() => validate(proof));
  const blockers = [
    [p => { p.authorization.vmwareCable.source = 'OLD_RUN'; }, /P2_DISPATCH_AUTHORIZATION/u],
    [p => { p.network.run = priorRun; }, /P2_NETWORK_PROOF/u],
    [p => { p.network.network[0].status = 'Up'; }, /P2_NETWORK_DISCONNECTED_REQUIRED/u],
    [p => { p.network.context.elevated = true; }, /P2_NETWORK_CONTEXT_REQUIRED/u],
    [p => { p.network.context.scopes[3].policy = 'Bypass'; }, /P2_NETWORK_POLICY_REQUIRED/u],
    [p => { p.cleanup.remaining = true; }, /P2_NETWORK_CLEANUP_PROOF/u],
    [p => { p.deployment.sourcePins[0].sha256 = '3'.repeat(64); }, /P2_DEPLOYMENT_MEMBER_PINS/u],
    [p => { p.preDispatch.taskArgumentSha256 = '4'.repeat(64); }, /P2_PRE_DISPATCH_PROOF/u],
  ];
  for (const [mutate, error] of blockers) {
    const bad = structuredClone(proof);
    // Receipt members come from independently parsed JSON files in the actual driver.
    bad.deployment.sourcePins = structuredClone(bad.deployment.sourcePins);
    mutate(bad);
    assert.throws(() => validate(bad), error);
  }
});

test('closure rejects byte tampering, a prior manifest, duplicate members and unlisted files', async t => {
  const api = await load(path.join(directory, 'prepare.mjs'));
  for (const kind of ['tamper', 'old-manifest', 'duplicate', 'extra']) {
    const f = fixture(t, api);
    api.writeDiagnostic(f);
    const manifestPath = path.join(f.root, 'manifest.json');
    if (kind === 'tamper') fs.appendFileSync(path.join(f.root, 'recorder.ps1'), '\n# fixture changed\n');
    if (kind === 'old-manifest') fs.copyFileSync(path.join(previousTools, 'manifest.json'), manifestPath);
    if (kind === 'extra') fs.writeFileSync(path.join(f.root, 'extra.ps1'), '# fixture', {flag:'wx'});
    if (kind === 'duplicate') {
      const manifest = read(manifestPath);
      manifest.files[1] = manifest.files[0];
      fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    }
    assert.throws(() => api.verifyClosure(f.root), /TOOL_SHA_DIFFERS|P2_MANIFEST|P2_LABEL_COLLISION|P2_UNLISTED_TOOL/u, kind);
  }
});
