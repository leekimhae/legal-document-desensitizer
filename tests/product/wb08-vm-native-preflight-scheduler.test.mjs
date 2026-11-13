import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

const sourcePath = resolve('tools/wb08/vm-native-preflight/run-limited.ps1');
const quote = value => "'" + value.replaceAll("'", "''") + "'";
function ps(code) {
  const script = `$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); . ([scriptblock]::Create([IO.File]::ReadAllText(${quote(sourcePath)}))); ${code}`;
  const result = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', timeout: 30_000 });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(result.stdout.trim().replace(/^\uFEFF/u, ''));
}
const id = '8f91a7ee-a4c2-4b50-a48b-5c780ce2babc';
const root = `C:\\Users\\Public\\Documents\\WB08-Acceptance\\tools\\native-preflight-r4\\${id}`;
const manifest = (changes = {}) => ({ schemaVersion: 1, task: 'WB08-VM-NATIVE-PREFLIGHT-R4-COMPONENT-20261113', scope: 'r4-component', runId: id, sourceCommit: '1'.repeat(40), reviewed: true,
  softwareManifestSha256: '8f2c89c6503b1bbc540ee4b7c3f10d2ee502bcf148aad215f50cb0308aa4d997',
  files: Object.fromEntries(['main.mjs', 'policy.mjs', 'lifecycle.mjs', 'token-proof.ps1', 'run-limited.ps1'].map(x => [x, '2'.repeat(64)])), ...changes });
function planCode(value = manifest(), pathRoot = root) {
  const bytes = Buffer.from(JSON.stringify(value));
  return `$raw=[Convert]::FromBase64String('${bytes.toString('base64')}'); $plan=New-R4SchedulerPlan -ManifestBytes $raw -QaManifestPath ${quote(pathRoot + '\\qa-manifest.json')} -QaManifestSha256 '${createHash('sha256').update(bytes).digest('hex')}' -ScriptRoot ${quote(pathRoot)}; `;
}

test('scheduler PowerShell parses and can be loaded without scheduling or executing a child', () => {
  const source = readFileSync(sourcePath, 'utf8');
  assert.match(source, /QaManifestPath/u);
  assert.deepEqual(ps(`$t=$null;$e=$null;$ast=[Management.Automation.Language.Parser]::ParseFile(${quote(sourcePath)},[ref]$t,[ref]$e);@{errors=@($e).Count;parameters=@($ast.ParamBlock.Parameters|ForEach-Object{$_.Name.VariablePath.UserPath})}|ConvertTo-Json -Compress`), { errors: 0, parameters: ['QaManifestPath', 'QaManifestSha256'] });
});

test('plan is bound to R4, fixed identity, five pinned sources, exact deployment and unique run', () => {
  const actual = ps(planCode() + `$plan|ConvertTo-Json -Depth 10 -Compress`);
  assert.equal(actual.taskName, `WB08-VM-NativePreflight-R4-${id}`);
  assert.equal(actual.identity, 'DESKTOP-NTBK127\\小李');
  assert.equal(actual.electron, 'C:\\WB08独立验收-R4-20261113\\WB08终测-20261112\\软件\\法律文书脱敏助手-便携版\\runtime\\electron\\electron.exe');
  assert.deepEqual(actual.arguments, [root + '\\main.mjs', '--scope', 'r4-component', '--qa-manifest', root + '\\qa-manifest.json', '--qa-sha256', actual.qaManifestSha256]);
  assert.equal(actual.workerPath, `C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\native-preflight-r4-${id}.worker.json`);
  assert.equal(actual.wrapperPath.endsWith(`native-preflight-r4-${id}.wrapper.json`), true);
  assert.equal(actual.candidatePinAuditReportSha256, '03fe7c65b2eb055b2725e0bb0e03831513dd4b9f9f26f0489e675009a05302a8');
});

for (const [name, changes] of [['R3', { scope: 'r3-historical' }], ['wrong task', { task: 'other' }], ['bad UUID', { runId: 'x' }], ['unreviewed', { reviewed: false }], ['candidate drift', { softwareManifestSha256: '0'.repeat(64) }], ['extra source', { files: { ...manifest().files, 'extra.ps1': '2'.repeat(64) } }]]) {
  test(`manifest refuses ${name} before scheduling`, () => {
    assert.equal(ps(`try{${planCode(manifest(changes))} throw 'UNEXPECTED_SUCCESS'}catch{@{rejected=($_.Exception.Message -ne 'UNEXPECTED_SUCCESS')}|ConvertTo-Json -Compress}`).rejected, true);
  });
}

test('manifest bytes SHA and the exact deployment directory are mandatory', () => {
  assert.equal(ps(`try{${planCode().replace(/-QaManifestSha256 '[a-f0-9]{64}'/u, "-QaManifestSha256 '" + '0'.repeat(64) + "'")}throw 'UNEXPECTED_SUCCESS'}catch{@{rejected=($_.Exception.Message -ne 'UNEXPECTED_SUCCESS')}|ConvertTo-Json -Compress}`).rejected, true);
  for (const wrong of [root + '-other', 'C:\\arbitrary\\' + id, root + '\\nested']) {
    assert.equal(ps(`try{${planCode(manifest(), wrong)}throw 'UNEXPECTED_SUCCESS'}catch{@{rejected=($_.Exception.Message -ne 'UNEXPECTED_SUCCESS')}|ConvertTo-Json -Compress}`).rejected, true);
  }
});

test('all five source hashes including the wrapper are actually checked', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wb08-scheduler-pins-'));
  const files = {};
  for (const name of Object.keys(manifest().files)) { const data = Buffer.from(`fixture:${name}`); writeFileSync(join(dir, name), data); files[name] = createHash('sha256').update(data).digest('hex'); }
  assert.equal(ps(`$pins=ConvertFrom-Json ${quote(JSON.stringify(files))}; Assert-R4SourcePins -Root ${quote(dir)} -Pins $pins; @{ok=$true}|ConvertTo-Json -Compress`).ok, true);
  writeFileSync(join(dir, 'run-limited.ps1'), 'changed');
  assert.equal(ps(`try{$pins=ConvertFrom-Json ${quote(JSON.stringify(files))};Assert-R4SourcePins -Root ${quote(dir)} -Pins $pins;throw 'UNEXPECTED_SUCCESS'}catch{@{rejected=($_.Exception.Message -ne 'UNEXPECTED_SUCCESS')}|ConvertTo-Json -Compress}`).rejected, true);
});

test('worker bootstrap is below 25K and preserves its fixed arguments after decompression', () => {
  const actual = ps(planCode() + `$b=Get-R4TaskActionArguments -Plan $plan;$worker=Get-R4WorkerSource -Plan $plan;$t=$null;$e=$null;[Management.Automation.Language.Parser]::ParseInput($worker,[ref]$t,[ref]$e)|Out-Null;@{argument=$b;worker=$worker;errors=@($e).Count}|ConvertTo-Json -Compress`);
  assert.ok(actual.argument.length + 100 < 25_000);
  assert.match(actual.argument, /^-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand [A-Za-z0-9+/=]+$/u);
  assert.match(actual.worker, /Invoke-R4Worker/u);
  const embeddedPlan = actual.worker.match(/FromBase64String\('([A-Za-z0-9+/=]+)'\)\)\);Invoke-R4Worker/u);
  assert.ok(embeddedPlan);
  assert.equal(JSON.parse(Buffer.from(embeddedPlan[1], 'base64').toString('utf8')).runId, id);
  const encoded = actual.argument.split(' ').at(-1);
  const bootstrap = Buffer.from(encoded, 'base64').toString('utf16le');
  assert.match(bootstrap, /GZipStream/u);
  const packed = bootstrap.match(/FromBase64String\('([A-Za-z0-9+/=]+)'\)/u);
  assert.equal(gunzipSync(Buffer.from(packed[1], 'base64')).toString('utf8'), actual.worker);
  assert.equal(actual.errors, 0);
});

test('900s observation keeps pending task, PID and evidence; only a natural terminal permits cleanup', () => {
  const actual = ps(planCode() + `
    $script:removed=0;$script:ticks=0;
    function Get-R4TaskSnapshot($Plan){[pscustomobject]@{state='Running';lastTaskResult=267009}}
    function Read-R4WorkerRecord($Plan){[pscustomobject]@{state='RUNNING';runId=$Plan.runId;pid=1234}}
    function Get-R4ElapsedSeconds($Clock){$script:ticks++;return 901}
    function Unregister-ScheduledTask { $script:removed++; throw 'MUST_NOT_UNREGISTER' }
    $result=Wait-R4ScheduledResult -Plan $plan; @{result=$result;removed=$script:removed}|ConvertTo-Json -Depth 10 -Compress`);
  assert.equal(actual.result.status, 'PENDING');
  assert.equal(actual.result.pid, 1234);
  assert.equal(actual.result.cleanup, false);
  assert.equal(actual.removed, 0);
  assert.match(actual.result.observeCommand, /Get-ScheduledTaskInfo/u);
  assert.doesNotMatch(actual.result.observeCommand, /Start-ScheduledTask|Register-ScheduledTask|Stop-Process|Kill/u);
});

test('registration uses Interactive/Limited, unlimited execution and exactly one start', () => {
  const actual = ps(planCode() + `
    $factory=(Get-Command Get-R4Fixed).ScriptBlock.ToString().Replace('CandidatePinAuditAllConsistent=$false','CandidatePinAuditAllConsistent=$true');Set-Item Function:Get-R4Fixed -Value ([scriptblock]::Create($factory));
    $script:calls=@();
    function Get-ScheduledTask {return $null}
    function New-ScheduledTaskPrincipal {param($UserId,$LogonType,$RunLevel) $script:calls+=@{name='principal';user=$UserId;logon=$LogonType;level=$RunLevel};$script:principal=[pscustomobject]@{UserId=$UserId;LogonType=$LogonType;RunLevel=$RunLevel};$script:principal}
    function New-ScheduledTaskAction {param($Execute,$Argument,$WorkingDirectory) $script:calls+=@{name='action';execute=$Execute;arguments=$Argument;cwd=$WorkingDirectory};'action'}
    function New-ScheduledTaskSettingsSet {param($ExecutionTimeLimit,$MultipleInstances,[switch]$AllowStartIfOnBatteries,[switch]$DontStopIfGoingOnBatteries,[switch]$DisallowHardTerminate) $script:calls+=@{name='settings';seconds=$ExecutionTimeLimit.TotalSeconds;multiple=$MultipleInstances;hardTerminateDisabled=[bool]$DisallowHardTerminate};$script:settings=[pscustomobject]@{ExecutionTimeLimit='PT0S';AllowHardTerminate=$false;MultipleInstances=$MultipleInstances;DisallowStartIfOnBatteries=$false;StopIfGoingOnBatteries=$false};$script:settings}
    function Register-ScheduledTask {param($TaskName,$TaskPath,$Principal,$Action,$Settings,$Description,$ErrorAction) $script:calls+=@{name='register';task=$TaskName;description=$Description};[pscustomobject]@{Principal=[pscustomobject]@{UserId='S-1-5-21-1-2-3-1001';LogonType=$Principal.LogonType;RunLevel=$Principal.RunLevel};Settings=$Settings}}
    function Start-ScheduledTask {param($TaskName,$TaskPath,$ErrorAction) $script:calls+=@{name='start';task=$TaskName}}
    Register-R4ScheduledPlan -Plan $plan; ConvertTo-Json -InputObject $script:calls -Depth 10 -Compress`);
  assert.deepEqual(actual.map(x => x.name), ['principal', 'action', 'settings', 'register', 'start']);
  assert.deepEqual(actual[0], { name: 'principal', user: 'DESKTOP-NTBK127\\小李', logon: 'Interactive', level: 'Limited' });
  assert.equal(actual[2].seconds, 0);
  assert.equal(actual[2].hardTerminateDisabled, true);
});

test('raw asynchronous process capture keeps exact bytes from both streams and natural exit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wb08-scheduler-capture-'));
  const fake = `[Console]::OpenStandardOutput().Write([byte[]](0,255,65,13,10),0,5);[Console]::OpenStandardError().Write([byte[]](254,0,66),0,3);exit 7`;
  const actual = ps(`$r=Invoke-R4CapturedProcess -FilePath (Join-Path $env:WINDIR 'System32\\WindowsPowerShell\\v1.0\\powershell.exe') -Arguments @('-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand','${Buffer.from(fake, 'utf16le').toString('base64')}') -WorkingDirectory ${quote(dir)} -StdoutPath ${quote(join(dir, 'out.bin'))} -StderrPath ${quote(join(dir, 'err.bin'))};$r|ConvertTo-Json -Compress`);
  assert.equal(actual.exitCode, 7);
  assert.equal(actual.naturalExit, true);
  assert.equal(actual.captureComplete, true);
  assert.deepEqual(readFileSync(join(dir, 'out.bin')), Buffer.from([0, 255, 65, 13, 10]));
  assert.deepEqual(readFileSync(join(dir, 'err.bin')), Buffer.from([254, 0, 66]));
});

test('Windows argument quoting round-trips Unicode spaces quotes and terminal backslashes; injection env is cleared', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wb08 scheduler 中文-'));
  const args = ['', '普通 桌面', '"', 'quoted"tail\\', 'C:\\space dir\\', 'two\\\\\"quoted'];
  const code = 'process.stdout.write(JSON.stringify({args:process.argv.slice(1),node:process.env.ELECTRON_RUN_AS_NODE,clear:["NODE_OPTIONS","NODE_PATH","ELECTRON_RENDERER_URL","T011_SMOKE","VITE_DEV_SERVER_URL"].every(k=>process.env[k]===undefined)}))';
  const actual = ps(`$env:NODE_OPTIONS='--invalid-test-option';$env:NODE_PATH='test';$env:ELECTRON_RENDERER_URL='test';$env:T011_SMOKE='test';$env:VITE_DEV_SERVER_URL='test';$r=Invoke-R4CapturedProcess -FilePath ${quote(process.execPath)} -Arguments @(${['-e', code, '--', ...args].map(quote).join(',')}) -WorkingDirectory ${quote(dir)} -StdoutPath ${quote(join(dir, 'out.bin'))} -StderrPath ${quote(join(dir, 'err.bin'))};$r|ConvertTo-Json -Compress`);
  assert.equal(actual.exitCode, 0);
  assert.equal(actual.naturalExit, true);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'out.bin'), 'utf8')), { args, node: '1', clear: true });
});

for (const exitCode of [0, 7]) {
  test(`only natural terminal task is unregistered once, child exit ${exitCode} is retained`, () => {
    const actual = ps(planCode() + `
      $script:removed=0;$script:snapshots=0;$script:sleeps=0;
      function Get-R4ElapsedSeconds($Clock){return 1}
      function Get-R4TaskSnapshot($Plan){$script:snapshots++;[pscustomobject]@{state=($(if($script:snapshots -eq 1){'Running'}else{'Ready'}));lastTaskResult=${exitCode}}}
      function Read-R4WorkerRecord($Plan){[pscustomobject]@{state='NATURAL_EXIT';pid=1234;exitCode=${exitCode};naturalExit=$true;streamsSettled=$true;captureComplete=$true}}
      function Start-Sleep {param($Milliseconds)$script:sleeps++}
      function Unregister-ScheduledTask {param($TaskName,$TaskPath,$Confirm,$ErrorAction)$script:removed++}
      function Get-ScheduledTask {return $null}
      $r=Wait-R4ScheduledResult -Plan $plan;@{result=$r;removed=$script:removed;sleeps=$script:sleeps;snapshots=$script:snapshots}|ConvertTo-Json -Depth 10 -Compress`);
    assert.equal(actual.result.status, 'COMPLETE');
    assert.equal(actual.result.cleanup, true);
    assert.equal(actual.result.passed, exitCode === 0);
    assert.equal(actual.result.worker.exitCode, exitCode);
    assert.equal(actual.removed, 1);
    assert.equal(actual.sleeps, 1);
    assert.equal(actual.snapshots, 3);
  });
}

test('missing real child PID cannot become green or permit cleanup', () => {
  const actual = ps(planCode() + `
    $script:removed=0;function Get-R4ElapsedSeconds($Clock){return 1}
    function Get-R4TaskSnapshot($Plan){[pscustomobject]@{state='Ready';lastTaskResult=0}}
    function Read-R4WorkerRecord($Plan){[pscustomobject]@{state='NATURAL_EXIT';pid=$null;exitCode=0;naturalExit=$true;streamsSettled=$true;captureComplete=$true}}
    function Unregister-ScheduledTask {$script:removed++}
    try{$null=Wait-R4ScheduledResult -Plan $plan;throw 'UNEXPECTED_SUCCESS'}catch{@{code=$_.Exception.Message;removed=$script:removed}|ConvertTo-Json -Compress}`);
  assert.equal(actual.code, 'CHILD_TERMINAL_NOT_PROVEN');
  assert.equal(actual.removed, 0);
});

test('unknown task state remains pending instead of being mistaken for a natural terminal', () => {
  const actual = ps(planCode() + `
    $script:removed=0;$script:ticks=0;
    function Get-R4ElapsedSeconds($Clock){$script:ticks++;if($script:ticks -eq 1){return 1}else{return 901}}
    function Get-R4TaskSnapshot($Plan){[pscustomobject]@{state='Unknown';lastTaskResult=0}}
    function Read-R4WorkerRecord($Plan){[pscustomobject]@{state='NATURAL_EXIT';pid=1234;exitCode=0;naturalExit=$true;streamsSettled=$true;captureComplete=$true}}
    function Start-Sleep {param($Milliseconds)}
    function Unregister-ScheduledTask {$script:removed++}
    $r=Wait-R4ScheduledResult -Plan $plan;@{status=$r.status;removed=$script:removed;cleanup=$r.cleanup}|ConvertTo-Json -Compress`);
  assert.deepEqual(actual, { status: 'PENDING', removed: 0, cleanup: false });
});

test('foreign task replacement is rejected without unregistering it', () => {
  const actual = ps(planCode() + `
    $plan|Add-Member -NotePropertyName expectedTaskArguments -NotePropertyValue 'expected';$script:removed=0;
    function Get-ScheduledTask { [pscustomobject]@{Description='FOREIGN';Actions=@([pscustomobject]@{Execute=$plan.powershell;Arguments='expected';WorkingDirectory=$plan.sourceRoot});State='Ready'} }
    function Unregister-ScheduledTask {$script:removed++}
    try{$null=Wait-R4ScheduledResult -Plan $plan;throw 'UNEXPECTED_SUCCESS'}catch{@{code=$_.Exception.Message;removed=$script:removed}|ConvertTo-Json -Compress}`);
  assert.equal(actual.code, 'TASK_OWNERSHIP_CHANGED');
  assert.equal(actual.removed, 0);
});

test('existing task is never overwritten or started', () => {
  const actual = ps(planCode() + `
    $script:started=0;$script:registered=0;
    function Get-ScheduledTask { [pscustomobject]@{TaskName=$plan.taskName} }
    function Register-ScheduledTask {$script:registered++}
    function Start-ScheduledTask {$script:started++}
    try{Register-R4ScheduledPlan -Plan $plan;throw 'UNEXPECTED_SUCCESS'}catch{@{code=$_.Exception.Message;started=$script:started;registered=$script:registered}|ConvertTo-Json -Compress}`);
  assert.deepEqual(actual, { code: 'TASK_NAME_COLLISION', started: 0, registered: 0 });
});

test('a false source audit gate blocks before files or tasks and has no caller override', () => {
  const actual = ps(`
    $factory=(Get-Command Get-R4Fixed).ScriptBlock.ToString().Replace('CandidatePinAuditAllConsistent=$true','CandidatePinAuditAllConsistent=$false');Set-Item Function:Get-R4Fixed -Value ([scriptblock]::Create($factory));
    $script:touched=0;function Assert-R4PlainPath {$script:touched++;throw 'FILE_TOUCHED'}
    function Get-ScheduledTask {$script:touched++;throw 'TASK_TOUCHED'}
    try{$null=Invoke-R4Scheduler -QaManifestPath 'C:\\arbitrary.json' -QaManifestSha256 ('1'*64) -ScriptRoot 'C:\\arbitrary';throw 'UNEXPECTED_SUCCESS'}catch{@{code=$_.Exception.Message;touched=$script:touched}|ConvertTo-Json -Compress}`);
  assert.deepEqual(actual, { code: 'CANDIDATE_PIN_AUDIT_INCONSISTENT', touched: 0 });
});

for (const field of ['Principal', 'ExecutionTimeLimit']) {
  test(`normalized registered ${field} drift is refused before cleanup`, () => {
    const actual = ps(planCode() + `
      $plan|Add-Member -NotePropertyName expectedTaskArguments -NotePropertyValue 'expected';$script:removed=0;
      $script:fake=[pscustomobject]@{Description=$plan.description;Actions=@([pscustomobject]@{Execute=$plan.powershell;Arguments='expected';WorkingDirectory=$plan.sourceRoot});State='Ready';Principal=[pscustomobject]@{UserId='S-1-5-21-1-2-3-1001';LogonType='Interactive';RunLevel='Limited'};Settings=[pscustomobject]@{ExecutionTimeLimit='PT0S';AllowHardTerminate=$false;MultipleInstances='IgnoreNew';DisallowStartIfOnBatteries=$false;StopIfGoingOnBatteries=$false}}
      $fingerprint=Get-R4TaskDefinitionFingerprint $script:fake;$plan|Add-Member -NotePropertyName expectedTaskDefinition -NotePropertyValue $fingerprint;
      ${field === 'Principal' ? "$script:fake.Principal.RunLevel='Highest'" : "$script:fake.Settings.ExecutionTimeLimit='PT15M'"};
      function Get-ScheduledTask {return $script:fake}
      function Get-ScheduledTaskInfo {throw 'INFO_MUST_NOT_BE_READ'}
      function Unregister-ScheduledTask {$script:removed++}
      try{$null=Wait-R4ScheduledResult -Plan $plan;throw 'UNEXPECTED_SUCCESS'}catch{@{code=$_.Exception.Message;removed=$script:removed}|ConvertTo-Json -Compress}`);
    assert.equal(actual.code, 'TASK_OWNERSHIP_CHANGED');
    assert.equal(actual.removed, 0);
  });
}

test('ParseFile GetScriptBlock preserves file context without changing execution policy', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wb08-scheduler-context-'));
  const path = join(dir, 'context.ps1');
  writeFileSync(path, '[pscustomobject]@{root=$PSScriptRoot;path=$PSCommandPath}|ConvertTo-Json -Compress');
  const actual = ps(`$t=$null;$e=$null;$ast=[Management.Automation.Language.Parser]::ParseFile(${quote(path)},[ref]$t,[ref]$e);if(@($e).Count){throw 'CONTEXT_PARSE'};& ($ast.GetScriptBlock())`);
  assert.deepEqual(actual, { root: dir, path });
});
