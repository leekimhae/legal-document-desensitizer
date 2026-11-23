import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const runDir = fileURLToPath(new URL('../../artifacts/WB-08/r4-round18-20261123-30/payload/runner/', import.meta.url));
const windows = process.platform === 'win32';
const quote = value => "'" + value.replaceAll("'", "''") + "'";
const psArgs = body => ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(String.raw`
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
if($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1){throw 'POWERSHELL_51_REQUIRED'}
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
$RunDir=${quote(runDir)}
foreach($file in 'controls.ps1','review-ui.ps1','preview-ui.ps1','later-ui.ps1','fault.ps1'){
    $tokens=$null;$errors=$null
    $ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText((Join-Path $RunDir $file),[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)
    if($errors.Count){throw "RUNNER_PARSE_FAILED $file"}
    foreach($fn in $ast.FindAll({param($item) $item -is [Management.Automation.Language.FunctionDefinitionAst]},$false)){
        . ([scriptblock]::Create($fn.Extent.Text))
    }
}
$stepProgress=@{phase='release-ready';readbackFacts=@{}}
$config=[IO.File]::ReadAllText((Join-Path $RunDir 'runner-config.json'))|ConvertFrom-Json
${body}`, 'utf16le').toString('base64')];

function runPowerShell(body, timeout = 10000) {
  const result = spawnSync('powershell.exe', psArgs(body), { encoding: 'utf8', windowsHide: true, timeout });
  assert.equal(result.status, 0, [result.error?.message, result.stderr].filter(Boolean).join(' '));
  return JSON.parse(result.stdout);
}

test('PowerShell 5.1 binds PID-only import evidence to the live HWND and follows the B09 reopen anchor', { skip: !windows }, () => {
  const importReceipt = fileURLToPath(new URL(
    '../../artifacts/WB-08/r4-round18-20261123-28/state/main/step01-materials.json', import.meta.url));
  const runner = fileURLToPath(new URL('../../artifacts/WB-08/r4-round18-20261123-30/src/runner.ps1', import.meta.url));
  const scratch = mkdtempSync(join(realpathSync(tmpdir()), 'wb08-r430-binding-'));
  try {
    const result = runPowerShell(String.raw`
$Root=${quote(scratch)}
$RunDir=$Root
$proof=[IO.File]::ReadAllText(${quote(importReceipt)})|ConvertFrom-Json
if($proof.product.PSObject.Properties['handle'] -or !$proof.product.mainPid){throw 'FIXTURE_NOT_PID_ONLY'}
$proof.workspace.caseLabel='WB08-R18-20261123-30-正例'
$proof.workspace.publishRoot=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'WB08-R4-Round18-20261123-30\positive\02_Agent脱敏材料'
[IO.File]::WriteAllText((Join-Path $Root 'step01-materials.json'),($proof|ConvertTo-Json -Depth 20))
$first=@{mainPid=$proof.product.mainPid;handle=7441;startedUtc=$proof.product.startedUtc}
$reopened=@{mainPid=$proof.product.mainPid+1;handle=8652;startedUtc='2026-11-23T10:50:00Z'}
$life=@{active=$true;anchor=$first;pin=$null}
$browser=@{pid=$first.mainPid;hwnd=$first.handle}
$used=[Collections.Generic.List[long]]::new()
$control=[pscustomobject]@{Current=@{IsEnabled=$true;IsPassword=$false;IsOffscreen=$false}}
$control|Add-Member ScriptMethod GetRuntimeId { @(1,2,3) }
$panel=[pscustomobject]@{target=$control}
$panel|Add-Member ScriptMethod FindAll {
    param($scope,$condition)
    if($condition -is [Windows.Automation.AndCondition]){ $this.target }
}
function Get-R18Area { $panel }
function Get-R18Main { [pscustomobject]@{Current=@{ProcessId=$browser.pid;NativeWindowHandle=$browser.hwnd}} }
function Get-R18Tree { @{count=2;elements=@(@{name=$proof.workspace.workspaceId},@{name=$proof.workspace.caseLabel})} }
function Test-R18NativeSecretPrompt { $false }
function Set-R18Edit($Pattern,$Value,$Area,[scriptblock]$GetCaseScope={Assert-R18ActiveCase}){
    $bound=& $GetCaseScope
    $used.Add([long]$bound.product.handle)
}
function Invoke-R18Button($Pattern,$ActionId,$Area,[scriptblock]$GetCaseScope={Assert-R18ActiveCase},[switch]$AllowNoScrollPattern){
    $bound=& $GetCaseScope
    $used.Add([long]$bound.product.handle)
    @{status='INVOKED';intent=@{actionId=$ActionId}}
}
function Observe-GuardFailure([scriptblock]$Action) {
    try { $null=& $Action;throw 'EXPECTED_GUARD_FAILURE' } catch { $_.Exception.Message }
}
Set-R18ReleaseReviewer
$null=Invoke-R18ReleaseAction plan
$initial=Get-R18Scope
if($initial.product.identity -cne $proof.product.identity){throw 'IMPORT_ACCOUNT_BINDING_LOST'}
$browser.hwnd=7551
$wrongSamePid=Observe-GuardFailure {Wait-R18EngineControl '复核人标识' $initial -EngineControlType Edit}
$browser.hwnd=$first.handle
$first.handle=$null
$missingHandle=Observe-GuardFailure {Get-R18Scope}
$first.handle=$browser.hwnd
$first.startedUtc='2026-11-23T10:49:00Z'
$reusedPid=Observe-GuardFailure {Get-R18Scope}
$first.startedUtc=$proof.product.startedUtc
$life.active=$false
$inactive=Observe-GuardFailure {Get-R18Scope}
$runnerAst=[Management.Automation.Language.Parser]::ParseFile(${quote(runner)},[ref]$null,[ref]$null)
$start=$runnerAst.Find({param($item) $item -is [Management.Automation.Language.FunctionDefinitionAst] -and $item.Name -ceq 'Start-Current'},$false)
. ([scriptblock]::Create($start.Extent.Text))
function Start-P3OriginalEntry { }
function Wait-P3Gui { $reopened }
Start-Current 'reopen'
$pickerStepProgress=@{}
$wrongReopen=Observe-GuardFailure {Open-R18PositiveCase 'step09-open-positive'}
$staleScope=Observe-GuardFailure {Wait-R18EngineControl '复核人标识' $initial -EngineControlType Edit}
$browser.pid=$reopened.mainPid;$browser.hwnd=$reopened.handle
$opened=Open-R18PositiveCase 'step09-open-positive'
$null=Invoke-R18LaterAction '读取当前版本' 'step09-current'
$null=Invoke-R18LaterAction '校验映射三项完整性' 'step09-mapping-verify'
@{used=$used.ToArray();wrongSamePid=$wrongSamePid;missingHandle=$missingHandle;reusedPid=$reusedPid;inactive=$inactive;wrongReopen=$wrongReopen;
  staleScope=$staleScope;reopened=$opened.workspaceId;expected=$proof.workspace.workspaceId} | ConvertTo-Json -Compress
`);
    assert.deepEqual(result.used, [7441, 7441, 8652, 8652]);
    assert.deepEqual([result.wrongSamePid, result.staleScope], ['R18_ENGINE_WINDOW_CHANGED', 'R18_ENGINE_WINDOW_CHANGED']);
    assert.deepEqual([result.inactive, result.missingHandle, result.reusedPid],
      ['R18_PRODUCT_BINDING', 'R18_PRODUCT_BINDING', 'R18_PRODUCT_BINDING']);
    assert.equal(result.wrongReopen, 'R18_LATER_PRODUCT_BINDING');
    assert.equal(result.reopened, result.expected);
  } finally {
    assert.equal(dirname(realpathSync(scratch)), realpathSync(tmpdir()));
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('PowerShell 5.1 wires all engine waits to one guarded invocation and exposes only safe fault fields', { skip: !windows }, () => {
  const result = runPowerShell(String.raw`
$observed=@{budget=$null;invokes=0;waits=0}
function Wait-R18UiRead([scriptblock]$Probe,[string]$Code,[int]$Budget){
    $observed.budget=$Budget;$observed.waits++
    Set-R18ReadbackFacts @{engineMatches=1;engineEnabled=0;engineOffscreen=1;engineAlertCount=0;
        enginePlanBlocked=$false;uiReadAttempts=137;uiTransientReads=3;rawName='PRIVATE-SYNTHETIC'}
    if($observed.waits -eq 1){throw $Code}
}
function Get-R18Scope { 'bound-scope' }
function Get-R18LaterButtonScope { 'bound-scope' }
function Invoke-R18Button {
    $observed.invokes++
    if($stepProgress.phase -cne 'release-invoke' -or $stepProgress.readbackFacts.engineMatches){throw 'UNSAFE_TRANSITION'}
    @{status='INVOKED'}
}
function Test-R18NativeSecretPrompt { $false }
try{Invoke-R18ReleaseAction publish;throw 'TIMEOUT_EXPECTED'}catch{$fault=Get-R18StepFault $_ 'step06-publish'}
$before=$observed.invokes
$null=Invoke-R18ReleaseAction publish
$null=Invoke-R18ReleaseAction sign
$prompts=@(foreach($control in '检查发布计划','发布当前计划','创建加密映射','校验映射三项完整性','输入口令并恢复映射'){
    (Invoke-R18LaterAction $control 'synthetic-engine-action').requiresUserLocalInput
})
@{fault=$fault;budget=$observed.budget;before=$before;invokes=$observed.invokes;waits=$observed.waits;
  prompts=$prompts} | ConvertTo-Json -Compress -Depth 6
`);
  assert.deepEqual([result.budget, result.before, result.invokes, result.waits], [600000, 0, 7, 8]);
  assert.deepEqual(result.prompts, [false, false, true, true, true]);
  assert.deepEqual([result.fault.phase, result.fault.code], ['release-ready', 'R18_ENGINE_CONTROL_TIMEOUT']);
  assert.deepEqual(result.fault.readbackDiagnostics, {
    engineMatches: 1, engineEnabled: 0, engineOffscreen: 1, engineAlertCount: 0, enginePlanBlocked: false,
    uiReadAttempts: 137, uiTransientReads: 3,
  });
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE-SYNTHETIC|rawName/u);
});

test('Chromium UIA waits for the actual renderer to enable publication, signing, mapping and recovery controls', {
  skip: !windows || process.env.WB08_RUN_R430_UIA !== '1', timeout: 120000,
}, async () => {
  const electron = (await import('electron')).default;
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'wb08-r430-engine-'));
  const entry = fileURLToPath(new URL('fixtures/wb08-r4-round18-28-chromium.cjs', import.meta.url));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const browser = spawn(electron, [entry, dir], { env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  const exited = new Promise(resolve => browser.once('exit', resolve));
  let error = '';
  browser.stderr.setEncoding('utf8').on('data', value => { error += value; });
  const signal = () => { if (!existsSync(join(dir, 'done'))) writeFileSync(join(dir, 'done'), ''); };
  const browserOutcome = () => JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8'));
  try {
    const ownerPath = join(dir, 'owner.json');
    for (let attempt = 0; attempt < 100 && !existsSync(ownerPath) && browser.exitCode === null; attempt++)
      await delay(100);
    assert.ok(existsSync(ownerPath), error);
    const owner = JSON.parse(readFileSync(ownerPath, 'utf8'));
    const result = runPowerShell(String.raw`
$life=@{active=$true;anchor=@{mainPid=${owner.pid};handle=${owner.handle};startedUtc='2026-11-23T11:00:00Z'}}
$binding=@{product=(Get-R18LiveProductBinding)}
function Get-R18Main { [Windows.Automation.AutomationElement]::FromHandle([intptr]${owner.handle}) }
function Use-FixtureButton([string]$Label){
    [Console]::Error.WriteLine("invoke: "+$Label)
    $button=Wait-R18EngineControl $Label $binding
    $provider=Get-R18ActionPattern $button 'Invoke'
    if(!$provider){throw 'FIXTURE_INVOKE_UNAVAILABLE'}
    $provider.Invoke()
}
function Ready([string]$Label) {
    [Console]::Error.WriteLine("ready: "+$Label)
    $timer=[Diagnostics.Stopwatch]::StartNew()
    $control=Wait-R18EngineControl $Label $binding
    if(!$control.Current.IsEnabled){throw 'FIXTURE_NOT_ENABLED'}
    $timer.ElapsedMilliseconds
}
function Expect-Refusal([string]$Expected){
    [Console]::Error.WriteLine("refusal: "+$Expected)
    $timer=[Diagnostics.Stopwatch]::StartNew()
    try{$null=Wait-R18EngineControl '发布当前计划' $binding;throw 'FIXTURE_REFUSAL_EXPECTED'}
    catch{
        if($_.Exception.Message -cne $Expected){throw}
        @{ms=$timer.ElapsedMilliseconds;fault=(Get-R18StepFault $_ 'step06-publish')}
    }
}
Use-FixtureButton '检查发布计划'
$publishMs=Ready '发布当前计划'
Use-FixtureButton '发布当前计划'
Use-FixtureButton '签署'
Use-FixtureButton '读取当前版本'
$signMs=Ready '签署当前版本'
Use-FixtureButton '签署当前版本'
Use-FixtureButton '发布'
Use-FixtureButton '检查发布计划'
$v2Ms=Ready '发布当前计划'
Use-FixtureButton '发布当前计划'
Use-FixtureButton '恢复'
Use-FixtureButton '读取映射状态'
$createMs=Ready '创建加密映射'
Use-FixtureButton '创建加密映射'
$verifyMs=Ready '校验映射三项完整性'
Use-FixtureButton '校验映射三项完整性'
Use-FixtureButton '读取恢复警示'
$null=Wait-R18EngineControl '操作人标识' $binding -EngineControlType Edit
$panel=Get-R18Area '受控发布' (Get-R18Main)
foreach($label in '事实一','事实二','事实三','事实四','事实五'){
    $choice=Find-R18Element $panel ('^'+$label+'$') CheckBox
    (Get-R18ActionPattern $choice 'Toggle').Toggle()
}
Use-FixtureButton '确认五项警示'
$recoverMs=Ready '输入口令并恢复映射'
Use-FixtureButton '输入口令并恢复映射'
Use-FixtureButton '读取映射状态'
$reopenVerifyMs=Ready '校验映射三项完整性'
Use-FixtureButton '校验映射三项完整性'
Use-FixtureButton '发布'
Use-FixtureButton '检查发布计划'
$blocked=Expect-Refusal 'R18_ENGINE_PLAN_BLOCKED'
Use-FixtureButton '检查发布计划'
$alert=Expect-Refusal 'R18_ENGINE_PRODUCT_ALERT'
@{publish=$publishMs;sign=$signMs;v2=$v2Ms;create=$createMs;verify=$verifyMs;
  recover=$recoverMs;reopenVerify=$reopenVerifyMs;blocked=$blocked;alert=$alert} | ConvertTo-Json -Compress -Depth 7
`, 105000);
    signal();
    assert.equal(await exited, 0, error);
    const { calls } = browserOutcome();
    assert.deepEqual(calls, [
      'review.readiness', 'release.plan', 'release.publish', 'release.status',
      'release.status', 'release.sign', 'review.readiness', 'release.plan', 'release.publish', 'release.status',
      'vault.status', 'vault.seal', 'audit.verify', 'recovery.warning', 'recovery.confirm', 'recovery.run',
      'vault.status', 'audit.verify', 'review.readiness', 'release.plan', 'review.readiness', 'release.plan',
    ]);
    assert.ok(result.publish >= 20000, JSON.stringify(result));
    for (const stage of ['sign', 'v2', 'create', 'verify', 'recover', 'reopenVerify'])
      assert.ok(result[stage] >= 200, JSON.stringify(result));
    assert.ok(result.blocked.ms < 5000 && result.alert.ms < 5000);
    assert.equal(result.blocked.fault.readbackDiagnostics.enginePlanBlocked, true);
    assert.ok(result.alert.fault.readbackDiagnostics.engineAlertCount >= 1);
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE-SYNTHETIC-ALERT|TEST_REFUSAL|TEST_BLOCKER/u);
    console.log(JSON.stringify({ chromium: owner.chromium, ...result }));
  } catch (failure) {
    signal();
    if (await Promise.race([exited, delay(2000)]) === 0)
      throw new Error(failure.message + ' ' + JSON.stringify(browserOutcome()), { cause: failure });
    throw failure;
  } finally {
    signal();
    await Promise.race([exited, delay(3000)]);
    if (browser.exitCode === null) browser.kill();
    await exited;
    const scratch = realpathSync(dir);
    assert.equal(dirname(scratch), realpathSync(tmpdir()));
    rmSync(scratch, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  }
});
