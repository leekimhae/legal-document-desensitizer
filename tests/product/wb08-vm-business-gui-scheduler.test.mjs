import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

const sourcePath = resolve('tools/wb08/vm-full-batch/run-limited-gui.ps1');
const quote = value => "'" + value.replaceAll("'", "''") + "'";
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function ps(code) {
  const script = `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);. ([scriptblock]::Create([IO.File]::ReadAllText(${quote(sourcePath)})));${code}`;
  const r = spawnSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', timeout: 30_000 });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return JSON.parse(r.stdout.trim().replace(/^\uFEFF/u, ''));
}
const id = '8f91a7ee-a4c2-4b50-a48b-5c780ce2babc';
const root = `C:\\Users\\Public\\Documents\\WB08-Acceptance\\tools\\business-r4\\${id}`;
const driverRoot = root + '\\tools\\wb08\\vm-full-batch';
const names = ['main.mjs', 'policy.mjs', 'flow.mjs', 'token-proof.ps1', 'package.json'];
const helpers = {
  'tools/portable/journey/ui-controls.mjs': '2b583a67d7d70d3878d5973adfe308b874470253eb4b88a7734ea4cb4b81b680',
  'tools/portable/journey/ui-ipc-observer.mjs': '7a46b4bf32987d44430cdf36f0a2ab4cbd6c0c3c469fbd2c23cb2e85b2f5a727',
  'tools/portable/journey/capture-page.mjs': 'da321d2e48e162b9457a9e6c37bc15899bea06061b11f4c5ef90d1e1e0f5bc9b',
};
const makeRun = () => ({ schemaVersion: 1, task: 'WB08-VM-FULL-BATCH-R4-20261113', runId: id, sourceCommit: '5c1108ac230d6e3c8e6edec9a8ff2bd92559b485', candidateZipSha256: '06fdc20782ea88567447defe24a88b605433cdf91bb997144ea13be0f96ae379', softwareManifestSha256: '8f2c89c6503b1bbc540ee4b7c3f10d2ee502bcf148aad215f50cb0308aa4d997', scanSha256: 'b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba', attemptBudget: 1, phase: 'import-parse-only', hostBudgetReceiptPath: `C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\host-budget-${id}.json`, hostBudgetReceiptSha256: '4'.repeat(64), driverFiles: Object.fromEntries(names.map(n => [n, '2'.repeat(64)])) });
function makeLaunch(run = makeRun()) { return { schemaVersion: 1, task: 'WB08-VM-BUSINESS-GUI-SCHEDULER-R4-20261113', runId: id, runManifestSha256: sha(Buffer.from(JSON.stringify(run))), wrapperSha256: '3'.repeat(64), files: { ...Object.fromEntries(names.map(n => ['tools/wb08/vm-full-batch/' + n, run.driverFiles[n]])), ...helpers } }; }
function planCode(run = makeRun(), launch = makeLaunch(run), deployed = driverRoot) {
  const r = Buffer.from(JSON.stringify(run)), l = Buffer.from(JSON.stringify(launch));
  return `$r=[Convert]::FromBase64String('${r.toString('base64')}');$l=[Convert]::FromBase64String('${l.toString('base64')}');$plan=New-BusinessPlan -RunBytes $r -RunManifestPath ${quote(root + '\\run-manifest.json')} -RunManifestSha256 '${sha(r)}' -LaunchBytes $l -LaunchManifestPath ${quote(root + '\\launch-manifest.json')} -LaunchManifestSha256 '${sha(l)}' -ScriptRoot ${quote(deployed)};`;
}

test('PS5 parses the GUI wrapper and loading only functions starts nothing', () => {
  readFileSync(sourcePath);
  const actual = ps(`$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseFile(${quote(sourcePath)},[ref]$t,[ref]$e);@{errors=@($e).Count;params=@($a.ParamBlock.Parameters|ForEach-Object{$_.Name.VariablePath.UserPath})}|ConvertTo-Json -Compress`);
  assert.deepEqual(actual, { errors: 0, params: ['RunManifestPath', 'RunManifestSha256', 'LaunchManifestPath', 'LaunchManifestSha256'] });
});

test('fixed GUI plan binds distinct manifests, candidate, nested driver and all eight sources', () => {
  const p = ps(planCode() + '$plan|ConvertTo-Json -Depth 20 -Compress');
  assert.equal(p.taskName, 'WB08-VM-BusinessGui-R4-' + id);
  assert.equal(p.identity, 'DESKTOP-NTBK127\\小李');
  assert.equal(p.sourceRoot, driverRoot);
  assert.deepEqual(p.arguments, [driverRoot, '--wb08-run-manifest', root + '\\run-manifest.json', '--wb08-run-sha256', p.runManifestSha256],
    'Electron must load the pinned QA package directory to establish productName/version before main.mjs');
  assert.equal(p.electron, 'C:\\WB08独立验收-R4-20261113\\WB08终测-20261112\\软件\\法律文书脱敏助手-便携版\\runtime\\electron\\electron.exe');
  assert.equal(Object.keys(p.files).length, 8);
  assert.equal(p.claimPath.includes(id), true);
});

for (const [name, modify] of [
  ['R3 task', r => { r.task = 'WB08-VM-FULL-BATCH-20261113'; }],
  ['candidate drift', r => { r.candidateZipSha256 = '0'.repeat(64); }],
  ['software drift', r => { r.softwareManifestSha256 = '0'.repeat(64); }],
  ['two attempts', r => { r.attemptBudget = 2; }],
  ['wider phase', r => { r.phase = 'full'; }],
]) test('plan rejects ' + name, () => {
  const r = makeRun(); modify(r);
  assert.equal(ps(`try{${planCode(r)}throw 'UNEXPECTED_SUCCESS'}catch{@{rejected=($_.Exception.Message -ne 'UNEXPECTED_SUCCESS')}|ConvertTo-Json -Compress}`).rejected, true);
});

test('launch sources reject missing helper, wrapper pin, driver mismatch and unrelated roots', () => {
  const run = makeRun();
  for (const mutate of [x => { delete x.files['tools/portable/journey/capture-page.mjs']; }, x => { x.wrapperSha256 = ''; }, x => { x.files['tools/wb08/vm-full-batch/main.mjs'] = '0'.repeat(64); }, x => { x.files['tools/wb08/vm-full-batch/package.json'] = '0'.repeat(64); }, x => { x.files['tools/portable/journey/capture-page.mjs'] = '0'.repeat(64); }, x => { x.files['../escape'] = '0'.repeat(64); }, x => { x.runManifestSha256 = '0'.repeat(64); }]) {
    const launch = makeLaunch(run); mutate(launch);
    assert.equal(ps(`try{${planCode(run, launch)}throw 'UNEXPECTED_SUCCESS'}catch{@{rejected=($_.Exception.Message -ne 'UNEXPECTED_SUCCESS')}|ConvertTo-Json -Compress}`).rejected, true);
  }
  assert.equal(ps(`try{${planCode(run, makeLaunch(run), 'C:\\other')}throw 'UNEXPECTED_SUCCESS'}catch{@{rejected=($_.Exception.Message -ne 'UNEXPECTED_SUCCESS')}|ConvertTo-Json -Compress}`).rejected, true);
});

test('all eight deployed files and the separate wrapper are hashed as real files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wb08-gui-source-'));
  const files = {};
  for (const relative of [...names.map(n => 'tools/wb08/vm-full-batch/' + n), ...Object.keys(helpers)]) {
    const path = join(dir, ...relative.split('/'));
    mkdirSync(resolve(path, '..'), { recursive: true });
    const bytes = readFileSync(resolve(relative)); writeFileSync(path, bytes); files[relative] = sha(bytes);
  }
  const wrapper = join(dir, 'tools/wb08/vm-full-batch/run-limited-gui.ps1');
  const bytes = readFileSync(sourcePath); writeFileSync(wrapper, bytes);
  const setup = `$p=[pscustomobject]@{runRoot=${quote(dir)};sourceRoot=${quote(resolve(wrapper, '..'))};wrapperSha256='${sha(bytes)}';files=(ConvertFrom-Json ${quote(JSON.stringify(files))})};`;
  assert.equal(ps(setup + 'Assert-BusinessSources $p;@{ok=$true}|ConvertTo-Json -Compress').ok, true);
  writeFileSync(wrapper, 'changed wrapper');
  assert.equal(ps(setup + "try{Assert-BusinessSources $p;throw 'UNEXPECTED_SUCCESS'}catch{@{code=$_.Exception.Message}|ConvertTo-Json -Compress}").code, 'WRAPPER_PIN_MISMATCH');
  writeFileSync(wrapper, bytes); writeFileSync(join(dir, 'tools/portable/journey/capture-page.mjs'), 'changed helper');
  assert.equal(ps(setup + "try{Assert-BusinessSources $p;throw 'UNEXPECTED_SUCCESS'}catch{@{code=$_.Exception.Message}|ConvertTo-Json -Compress}").code, 'SOURCE_PIN_MISMATCH');
});

test('receipt bytes, run identity and consumed=true are validated before any claim or registration', () => {
  const run = makeRun();
  const good = { schemaVersion: 1, task: run.task, runId: id, candidateZipSha256: run.candidateZipSha256, scanSha256: run.scanSha256, consumedBeforeLaunch: true };
  const check = value => { const b = Buffer.from(JSON.stringify(value)); return `$receipt=[Convert]::FromBase64String('${b.toString('base64')}');$p=[pscustomobject]@{runId='${id}';hostBudgetReceiptSha256='${sha(b)}'};Assert-BusinessReceiptBytes $receipt $p;`; };
  assert.equal(ps(check(good) + '@{ok=$true}|ConvertTo-Json -Compress').ok, true);
  for (const bad of [{ ...good, consumedBeforeLaunch: false }, { ...good, runId: 'wrong' }, { ...good, candidateZipSha256: '0'.repeat(64) }]) {
    assert.equal(ps(`try{${check(bad)}throw 'UNEXPECTED_SUCCESS'}catch{@{code=$_.Exception.Message}|ConvertTo-Json -Compress}`).code, 'HOST_RECEIPT_NOT_CONSUMED_OR_BOUND');
  }
  const dir = mkdtempSync(join(tmpdir(), 'wb08-gui-receipt-'));
  const path = join(dir, 'x.json'); writeFileSync(path, '{}');
  const actual = ps(planCode() + `
    $script:p=$plan;$script:writes=0;
    function New-BusinessPlan {return $script:p};function Assert-BusinessPlainPath {};function Assert-BusinessSources {}
    function Assert-BusinessReceipt {throw 'RECEIPT_REJECTED'};function Write-BusinessAtomicJson {$script:writes++}
    function Register-BusinessPlan {throw 'MUST_NOT_REGISTER'}
    try{$null=Invoke-BusinessScheduler -RunManifestPath ${quote(path)} -LaunchManifestPath ${quote(path)} -RunManifestSha256 ('1'*64) -LaunchManifestSha256 ('2'*64) -ScriptRoot 'unused';throw 'UNEXPECTED_SUCCESS'}catch{@{code=$_.Exception.Message;writes=$script:writes}|ConvertTo-Json -Compress}`);
  assert.deepEqual(actual, { code: 'RECEIPT_REJECTED', writes: 0 });
});

test('gzip worker round-trips its actual serialized plan and parses below the 25K command bound', () => {
  const actual = ps(planCode() + `$s=Get-BusinessWorkerSource $plan;$a=Get-BusinessTaskActionArguments $plan;$t=$null;$e=$null;[Management.Automation.Language.Parser]::ParseInput($s,[ref]$t,[ref]$e)|Out-Null;@{source=$s;arguments=$a;characters=($plan.powershell.Length+$a.Length+3);errors=@($e).Count}|ConvertTo-Json -Compress`);
  assert.equal(actual.errors, 0); assert.ok(actual.characters < 25_000);
  const bootstrap = Buffer.from(actual.arguments.split(' ').at(-1), 'base64').toString('utf16le');
  const packed = bootstrap.match(/FromBase64String\('([A-Za-z0-9+/=]+)'\)/u);
  assert.equal(gunzipSync(Buffer.from(packed[1], 'base64')).toString('utf8'), actual.source);
  const embedded = actual.source.match(/\$plan=ConvertFrom-Json '((?:[^']|'')*)';Invoke-BusinessWorker/u);
  const plan = JSON.parse(embedded[1].replaceAll("''", "'"));
  assert.equal(plan.runId, id); assert.equal(plan.hostBudgetReceiptSha256, '4'.repeat(64));
  assert.deepEqual(plan.arguments, [driverRoot, '--wb08-run-manifest', root + '\\run-manifest.json', '--wb08-run-sha256', plan.runManifestSha256]);
  assert.equal(plan.files['tools/wb08/vm-full-batch/package.json'], '2'.repeat(64));
  assert.doesNotMatch(actual.source, /GetNewClosure|\.Kill\(|Stop-ScheduledTask|Stop-Process/u);
});

test('PS5 atomic replacement preserves UTF8 JSON and creates no NullString binding error', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wb08-gui-atomic-'));
  const file = join(dir, 'record.json');
  assert.equal(ps(`Write-BusinessAtomicJson -Path ${quote(file)} -Value @{step=0} -NewFile;for($i=1;$i -le 3;$i++){Write-BusinessAtomicJson -Path ${quote(file)} -Value @{step=$i}};[IO.File]::ReadAllText(${quote(file)})`).step, 3);
});

test('exact serialized PS5 task bootstrap reaches a fake child natural terminal with raw streams', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wb08-gui-bootstrap-'));
  const out = join(dir, 'out.bin'), err = join(dir, 'err.bin'), terminal = join(dir, 'terminal.json');
  const code = 'process.stdout.write(Buffer.from([0,255,65]));process.stderr.write(Buffer.from([254,0,66]));process.exitCode=7';
  // Only the worker endpoint is replaced with a local fixture. The exact task
  // serializer, gzip bootstrap, PS5 invocation, capture and atomic writer run.
  const endpoint = `param($Plan)$r=Invoke-BusinessCapturedProcess -FilePath ${quote(process.execPath)} -Arguments @('-e',${quote(code)}) -WorkingDirectory ${quote(dir)} -StdoutPath ${quote(out)} -StderrPath ${quote(err)};Write-BusinessAtomicJson -Path ${quote(terminal)} -Value $r -NewFile;exit $r.exitCode`;
  const generated = ps(planCode() + `Set-Item Function:Invoke-BusinessWorker -Value ([scriptblock]::Create(${quote(endpoint)}));@{arguments=(Get-BusinessTaskActionArguments $plan)}|ConvertTo-Json -Compress`);
  const r = spawnSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', generated.arguments.split(' '), { encoding: 'utf8', timeout: 30_000 });
  assert.equal(r.status, 7, r.stderr);
  assert.equal(r.stderr, '');
  const captured = JSON.parse(readFileSync(terminal, 'utf8'));
  assert.equal(captured.exitCode, 7); assert.equal(captured.naturalExit, true); assert.equal(captured.captureComplete, true);
  assert.deepEqual(readFileSync(out), Buffer.from([0, 255, 65])); assert.deepEqual(readFileSync(err), Buffer.from([254, 0, 66]));
});

test('natural fake process captures raw streams over pipe capacity without a deadline or forced exit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wb08-gui-capture-'));
  const out = join(dir, 'out.bin'), err = join(dir, 'err.bin');
  const childCode = 'process.stdout.write(Buffer.alloc(200000,255));process.stderr.write(Buffer.alloc(160000,254));process.exitCode=7';
  const actual = ps(`Invoke-BusinessCapturedProcess -FilePath ${quote(process.execPath)} -Arguments @('-e',${quote(childCode)}) -WorkingDirectory ${quote(dir)} -StdoutPath ${quote(out)} -StderrPath ${quote(err)}|ConvertTo-Json -Compress`);
  assert.equal(actual.exitCode, 7); assert.equal(actual.naturalExit, true); assert.equal(actual.captureComplete, true);
  assert.deepEqual(readFileSync(out), Buffer.alloc(200000, 255)); assert.deepEqual(readFileSync(err), Buffer.alloc(160000, 254));
});

test('GUI launch clears Node mode and injected renderer flags while exact Windows arguments survive', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wb08 gui 中文-'));
  const args = ['', '普通 桌面', 'quote"then\\', 'C:\\space dir\\'];
  const childCode = 'process.stdout.write(JSON.stringify({args:process.argv.slice(1),clear:["ELECTRON_RUN_AS_NODE","NODE_OPTIONS","NODE_PATH","ELECTRON_RENDERER_URL","T011_SMOKE","VITE_DEV_SERVER_URL"].every(k=>process.env[k]===undefined)}))';
  const out = join(dir, 'out.bin');
  const r = ps(`$env:ELECTRON_RUN_AS_NODE='1';$env:NODE_OPTIONS='--invalid-test';$env:NODE_PATH='test';$env:ELECTRON_RENDERER_URL='test';$env:T011_SMOKE='test';$env:VITE_DEV_SERVER_URL='test';Invoke-BusinessCapturedProcess -FilePath ${quote(process.execPath)} -Arguments @(${['-e', childCode, '--', ...args].map(quote).join(',')}) -WorkingDirectory ${quote(dir)} -StdoutPath ${quote(out)} -StderrPath ${quote(join(dir, 'err.bin'))}|ConvertTo-Json -Compress`);
  assert.equal(r.exitCode, 0); assert.equal(r.captureComplete, true);
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), { args, clear: true });
});

test('900s yields pending and preserves task, claim, source locks and false business gates', () => {
  const r = ps(planCode() + `
    $script:removed=0;function Get-BusinessElapsedSeconds($Clock){901}
    function Get-BusinessTaskSnapshot($Plan){[pscustomobject]@{state='Running';lastTaskResult=267009}}
    function Read-BusinessWorkerRecord($Plan){[pscustomobject]@{state='STARTING';pid=$null}}
    function Unregister-ScheduledTask {$script:removed++;throw 'MUST_NOT_UNREGISTER'}
    $r=Wait-BusinessResult $plan;@{r=$r;removed=$script:removed}|ConvertTo-Json -Depth 10 -Compress`);
  assert.equal(r.r.status, 'PENDING'); assert.equal(r.r.cleanup, false); assert.equal(r.removed, 0);
  assert.equal(r.r.dispatchAccepted, true); assert.equal(r.r.businessPassed, false); assert.equal(r.r.ocrPassed, false);
  assert.equal(r.r.hostBudgetReceiptSha256, '4'.repeat(64));
  assert.doesNotMatch(r.r.observeCommand, /Start-ScheduledTask|Register-ScheduledTask|Stop-Process|Kill/u);
});

for (const exit of [0, 7]) test(`natural process exit ${exit} permits only owned task cleanup and never asserts business success`, () => {
  const r = ps(planCode() + `
    $script:removed=0;function Get-BusinessElapsedSeconds($Clock){1}
    function Get-BusinessTaskSnapshot($Plan){[pscustomobject]@{state='Ready';lastTaskResult=${exit}}}
    function Read-BusinessWorkerRecord($Plan){[pscustomobject]@{state='NATURAL_EXIT';pid=1234;exitCode=${exit};naturalExit=$true;streamsSettled=$true;captureComplete=$true}}
    function Unregister-ScheduledTask {param($TaskName,$TaskPath,$Confirm,$ErrorAction)$script:removed++}
    function Get-ScheduledTask {return $null}
    $r=Wait-BusinessResult $plan;@{r=$r;removed=$script:removed}|ConvertTo-Json -Depth 10 -Compress`);
  assert.equal(r.removed, 1); assert.equal(r.r.status, 'COMPLETE'); assert.equal(r.r.cleanup, true);
  assert.equal(r.r.processSucceeded, exit === 0); assert.equal(r.r.businessPassed, false); assert.equal(r.r.ocrPassed, false);
});

for (const drift of ['principal', 'timeout']) test('changed task ' + drift + ' is retained and rejected', () => {
  const r = ps(planCode() + `
    $plan|Add-Member -NotePropertyName expectedTaskArguments -NotePropertyValue 'expected';$script:removed=0;
    $script:fake=[pscustomobject]@{Description=$plan.description;Actions=@([pscustomobject]@{Execute=$plan.powershell;Arguments='expected';WorkingDirectory=$plan.sourceRoot});State='Ready';Principal=[pscustomobject]@{UserId='S-1-5-21-1-2-3-1001';LogonType='Interactive';RunLevel='Limited'};Settings=[pscustomobject]@{ExecutionTimeLimit='PT0S';AllowHardTerminate=$false;MultipleInstances='IgnoreNew';DisallowStartIfOnBatteries=$false;StopIfGoingOnBatteries=$false}}
    $plan|Add-Member -NotePropertyName expectedTaskDefinition -NotePropertyValue (Get-BusinessTaskDefinitionFingerprint $script:fake);
    ${drift === 'principal' ? "$script:fake.Principal.RunLevel='Highest'" : "$script:fake.Settings.ExecutionTimeLimit='PT15M'"};
    function Get-ScheduledTask {return $script:fake};function Get-ScheduledTaskInfo {throw 'MUST_NOT_READ_INFO'}
    function Unregister-ScheduledTask {$script:removed++}
    try{$null=Wait-BusinessResult $plan;throw 'UNEXPECTED_SUCCESS'}catch{@{code=$_.Exception.Message;removed=$script:removed}|ConvertTo-Json -Compress}`);
  assert.deepEqual(r, { code: 'TASK_OWNERSHIP_CHANGED', removed: 0 });
});

test('already existing task cannot be started or overwritten', () => {
  const r = ps(planCode() + `$script:started=0;function Get-ScheduledTask {return 'EXISTING'};function Start-ScheduledTask {$script:started++};try{Register-BusinessPlan $plan;throw 'UNEXPECTED_SUCCESS'}catch{@{code=$_.Exception.Message;started=$script:started}|ConvertTo-Json -Compress}`);
  assert.deepEqual(r, { code: 'TASK_NAME_COLLISION', started: 0 });
});

test('registration serializes one exact Interactive Limited action with an unlimited nonterminating task', () => {
  const r = ps(planCode() + `
    $script:calls=@();function Get-ScheduledTask {return $null}
    function New-ScheduledTaskPrincipal {param($UserId,$LogonType,$RunLevel)$script:calls+=@{name='principal';user=$UserId;logon=$LogonType;level=$RunLevel};[pscustomobject]@{UserId=$UserId;LogonType=$LogonType;RunLevel=$RunLevel}}
    function New-ScheduledTaskAction {param($Execute,$Argument,$WorkingDirectory)$script:calls+=@{name='action';execute=$Execute;arguments=$Argument;cwd=$WorkingDirectory};'action'}
    function New-ScheduledTaskSettingsSet {param($ExecutionTimeLimit,$MultipleInstances,[switch]$AllowStartIfOnBatteries,[switch]$DontStopIfGoingOnBatteries,[switch]$DisallowHardTerminate)$script:calls+=@{name='settings';seconds=$ExecutionTimeLimit.TotalSeconds;hardTerminateDisabled=[bool]$DisallowHardTerminate};[pscustomobject]@{ExecutionTimeLimit='PT0S';AllowHardTerminate=$false;MultipleInstances=$MultipleInstances;DisallowStartIfOnBatteries=$false;StopIfGoingOnBatteries=$false}}
    function Register-ScheduledTask {param($TaskName,$TaskPath,$Principal,$Action,$Settings,$Description,$ErrorAction)$script:calls+=@{name='register';task=$TaskName};[pscustomobject]@{Principal=[pscustomobject]@{UserId='S-1-5-21-1-2-3-1001';LogonType=$Principal.LogonType;RunLevel=$Principal.RunLevel};Settings=$Settings}}
    function Start-ScheduledTask {param($TaskName,$TaskPath,$ErrorAction)$script:calls+=@{name='start';task=$TaskName}}
    Register-BusinessPlan $plan;@{calls=$script:calls;normalized=$plan.expectedTaskDefinition}|ConvertTo-Json -Depth 12 -Compress`);
  assert.deepEqual(r.calls.map(x => x.name), ['principal', 'action', 'settings', 'register', 'start']);
  assert.deepEqual(r.calls[0], { name: 'principal', user: 'DESKTOP-NTBK127\\小李', logon: 'Interactive', level: 'Limited' });
  assert.equal(r.calls[1].cwd, driverRoot); assert.equal(r.calls[2].seconds, 0); assert.equal(r.calls[2].hardTerminateDisabled, true);
  assert.equal(JSON.parse(r.normalized).userId, 'S-1-5-21-1-2-3-1001');
});

test('dispatch ACK is atomically emitted after one register and carries all three SHA bindings', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wb08-gui-ack-'));
  const manifest = join(dir, 'm.json'); writeFileSync(manifest, '{}');
  const r = ps(planCode() + `
    $plan.stdoutPath=${quote(join(dir, 'out.bin'))};$plan.stderrPath=${quote(join(dir, 'err.bin'))};$plan.workerPath=${quote(join(dir, 'worker.json'))};$plan.wrapperPath=${quote(join(dir, 'wrapper.json'))};$plan.claimPath=${quote(join(dir, 'claim.json'))};$script:plan=$plan;$script:registered=0;$script:snapshots=@();
    function New-BusinessPlan {return $script:plan};function Assert-BusinessPlainPath {};function Assert-BusinessSources {};function Assert-BusinessReceipt {}
    function Write-BusinessAtomicJson {param($Path,$Value,[switch]$NewFile)$script:snapshots+=@{path=$Path;value=($Value|ConvertTo-Json -Depth 20 -Compress)}}
    function Register-BusinessPlan {$script:registered++}
    function Wait-BusinessResult($Plan){[pscustomobject]@{status='PENDING';dispatchAccepted=$true;runManifestSha256=$Plan.runManifestSha256;launchManifestSha256=$Plan.launchManifestSha256;hostBudgetReceiptSha256=$Plan.hostBudgetReceiptSha256;taskName=$Plan.taskName;businessPassed=$false;ocrPassed=$false}}
    $null=Invoke-BusinessScheduler -RunManifestPath ${quote(manifest)} -RunManifestSha256 'unused' -LaunchManifestPath ${quote(manifest)} -LaunchManifestSha256 'unused' -ScriptRoot 'unused';@{registered=$script:registered;snapshots=$script:snapshots}|ConvertTo-Json -Depth 20 -Compress`);
  assert.equal(r.registered, 1);
  const snapshots = r.snapshots.filter(x => x.path.endsWith('wrapper.json')).map(x => JSON.parse(x.value));
  assert.deepEqual(snapshots.map(x => x.status), ['SCHEDULING', 'TASK_DISPATCH_ACCEPTED', 'PENDING']);
  const ack = snapshots[1];
  assert.equal(ack.dispatchAccepted, true); assert.equal(ack.runManifestSha256, sha(Buffer.from(JSON.stringify(makeRun()))));
  assert.equal(ack.launchManifestSha256, sha(Buffer.from(JSON.stringify(makeLaunch()))));
  assert.equal(ack.hostBudgetReceiptSha256, '4'.repeat(64));
  assert.equal(ack.taskName, 'WB08-VM-BusinessGui-R4-' + id); assert.equal(ack.businessPassed, false); assert.equal(ack.ocrPassed, false);
});

const approvedPath = resolve('artifacts/WB-08/r4-full-candidate-20261113/business-preparation/d8434752-3f46-4f49-828e-ca6ae05f81bb/run-manifest.json');
test('approved manifest original bytes bind to the existing results receipt without calling any launch port', { skip: !existsSync(approvedPath) }, t => {
  const raw = readFileSync(approvedPath), run = JSON.parse(raw);
  assert.equal(raw.length, 4035);
  assert.equal(sha(raw), '11e95de14c98f8be71f503b77943db7154faf3fde69ff2a660bfd8a6750c532e');
  const deployedRoot = `C:\\Users\\Public\\Documents\\WB08-Acceptance\\tools\\business-r4\\${run.runId}`;
  const launch = { ...makeLaunch(run), runId: run.runId, runManifestSha256: sha(raw), wrapperSha256: sha(readFileSync(sourcePath)) };
  const l = Buffer.from(JSON.stringify(launch));
  const actual = ps(`$p=New-BusinessPlan -RunBytes ([Convert]::FromBase64String('${raw.toString('base64')}')) -RunManifestPath ${quote(deployedRoot + '\\run-manifest.json')} -RunManifestSha256 '${sha(raw)}' -LaunchBytes ([Convert]::FromBase64String('${l.toString('base64')}')) -LaunchManifestPath ${quote(deployedRoot + '\\launch-manifest.json')} -LaunchManifestSha256 '${sha(l)}' -ScriptRoot ${quote(deployedRoot + '\\tools\\wb08\\vm-full-batch')};$a=Get-BusinessTaskActionArguments $p;@{runManifestSha256=$p.runManifestSha256;receiptPath=$p.hostBudgetReceiptPath;receiptSha=$p.hostBudgetReceiptSha256;characters=($p.powershell.Length+$a.Length+3)}|ConvertTo-Json -Compress`);
  assert.equal(actual.runManifestSha256, sha(raw));
  assert.equal(actual.receiptPath, `C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\host-budget-${run.runId}.json`);
  assert.equal(actual.receiptSha, '10cbd93178a39c56cced5c1d6442facfe7e5978875ddc24e9c79a525b2736cf4');
  assert.ok(actual.characters < 25_000);
  t.diagnostic(`APPROVED_PLAN_TASK_COMMAND_CHARACTERS=${actual.characters}`);
});
