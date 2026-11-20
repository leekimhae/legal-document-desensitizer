import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as prepare from '../../artifacts/WB-08/p3-readiness-verify-20261120/local-tools/prepare.mjs';
import * as network from '../../artifacts/WB-08/p3-readiness-verify-20261120/local-tools/network.mjs';
import {mirrorArchivedBuild} from './fixtures/wb08-p2-archived-build.mjs';

const base = path.resolve('artifacts/WB-08');
const root = path.join(base, 'p3-readiness-verify-20261120');
const previous = path.join(base, 'p2-seventeenth-20261120');
const previousRun = 'p2-readiness-diag-20261120-17';
const run = 'p3-readiness-verify-20261120-01';
const task = 'WB08-P3-READINESS-VERIFY-20261120-01';
const networkTask = 'WB08-P3-VERIFY-NETWORK-20261120-01';
const guestBase = String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks`;
const networkRoot = path.win32.join(guestBase, 'p3-verify-network-precheck-20261120-01');
const frozenP1 = 'tools/wb08/r4-round17/initial-readiness.ps1';
const p3Source = 'tools/wb08/r4-round18/initial-readiness-p3.ps1';
const archivedP3 = path.join(root, run, 'tools', 'initial-readiness-p3.ps1');
const guestSource = path.join(root, 'local-tools', 'diagnose.ps1');
const quote = value => "'" + value.replaceAll("'", "''") + "'";
const read = name => JSON.parse(fs.readFileSync(name, 'utf8'));
const manifestSha256 = '1404596a987437f77925dfcb75ee202040d091fdda69e5f2b80fc9861da696b5';
const node = args => spawnSync(process.execPath, args, {encoding:'utf8', windowsHide:true, timeout:15000});

function mirrorP3Archive(t) {
  const copy = mirrorArchivedBuild(t, root, run, [previous], []);
  const mirrorRepo = path.resolve(copy.artifactRoot, '../..');
  for (const [name,source] of [[frozenP1,frozenP1],[p3Source,archivedP3]]) {
    fs.mkdirSync(path.dirname(path.join(mirrorRepo,name)), {recursive:true});
    fs.copyFileSync(source, path.join(mirrorRepo,name));
  }
  return {...copy,mirrorRepo};
}

test('the local audit reproduces the deployed closure without changing the execution archive', t => {
  const before = prepare.snapshotTrees([root]);
  const result = node([mirrorP3Archive(t).script, 'audit-inputs']);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    run, sources:8, protectedRoots:61, protectionPaths:914, flatEvidenceFiles:10,
    p3Commit:'076f750e27ec5cbffcd803d68dbae7ca3d2d1c0b', sourceBytePins:prepare.sourceBytePins,
    closeoutCommit:'56872016399fa7c87d3616e4a51491459da42507', closeoutFiles:102,
    closeoutSha256:'56f91e565c3d842c4eff9807092e3562826bab9067ac8e6e9c067512fc401788',
    manifestSha256, vmActions:0,
  });
  assert.equal(prepare.verifyClosure(path.join(root,run,'tools')).manifestSha256, manifestSha256);
  assert.deepEqual(prepare.snapshotTrees([root]), before);
});

test('closeout, frozen P1 and standalone P3 byte drift each prevent preparation', async t => {
  const copy = mirrorP3Archive(t);
  const {mirrorRepo} = copy;
  const {auditInputs: audit} = await copy.load();
  assert.equal(audit().manifestSha256, manifestSha256);
  const unauthorized = node([copy.script, 'build']);
  assert.notEqual(unauthorized.status, 0);
  assert.match(unauthorized.stderr, /ENOENT[^\n]*authorization\.json/u);
  assert.deepEqual(fs.readdirSync(copy.mirror).sort(), ['build.mjs','local-tools']);
  const archive = path.join(copy.artifactRoot,path.basename(previous));
  for (const [file, error] of [
    [path.join(archive,'manual-close-confirmation.json'), /P3_CLOSEOUT_PIN/u],
    [path.join(archive,'authorization.json'), /P3_CLOSEOUT_ARCHIVE_PIN/u],
    [path.join(mirrorRepo,frozenP1), /P3_FROZEN_P1_DRIFT/u],
    [path.join(mirrorRepo,p3Source), /P3_INPUT_PIN initial-readiness-p3\.ps1/u],
  ]) {
    const original = fs.readFileSync(file);
    fs.appendFileSync(file, '\n');
    assert.throws(audit, error);
    fs.writeFileSync(file, original);
  }
});

test('the manifest appends exactly three roots and binds a P3-only dispatch to the offline proof', async t => {
  const {auditInputs} = await mirrorP3Archive(t).load();
  const {config,manifest,protectionPaths} = auditInputs();
  const prior = read(path.join(previous,previousRun,'tools','config.json'));
  assert.deepEqual(config.protection.additionalRoots,
    [...prior.protection.additionalRoots, prior.guestRoot, prior.outputRoot, networkRoot]);
  assert.equal(new Set(config.protection.additionalRoots).size, 61);
  assert.deepEqual([prepare.run, config.guestRoot, config.outputRoot, network.run, network.guestRoot, network.task],
    [run,path.win32.join(guestBase,run),String.raw`C:\Users\小李\Desktop\WB08只读验证-P3-20261120-01`,run,networkRoot,networkTask]);
  assert.deepEqual(config.budget, {maxStarts:1,maxSamples:1});
  assert.equal(config.maxWaitSeconds, 30);
  assert.equal(Object.hasOwn(config,'recorder'), false);
  assert.deepEqual(manifest.files.map(row => row.name), prepare.required);
  const pins = new Map(manifest.files.map(row => [row.name,row.sha256]));
  assert.equal(pins.get('initial-readiness-p3.ps1'), prepare.digest(fs.readFileSync(archivedP3)));
  assert.equal(pins.get('readiness.ps1'), prepare.digest(fs.readFileSync(frozenP1)));
  const command = prepare.taskCommand(config,manifestSha256,pins.get('diagnose.ps1'));
  assert.equal(command.taskName,task);
  assert.match(command.script, /-LogonType Interactive -RunLevel Limited/u);
  const networkSha256 = 'a'.repeat(64), xmlSha256 = 'b'.repeat(64);
  const authorization = {run,manifestSha256,approvedSingleDiagnostic:true,notR18:true,p3Authorized:true,
    maxStarts:1,maxSamples:1,vmwareCable:{disconnected:true,source:'USER_CONFIRMED_THIS_TURN'}};
  const deployment = {run,manifestSha256,networkSha256,guestRoot:config.guestRoot,outputRoot:config.outputRoot,
    protectionPaths,p3Commit:prepare.p3Commit,flatEvidenceFiles:10,sourcePins:manifest.files.slice(1)};
  const offline = {kind:'WB08_P3_VERIFY_NETWORK_PREREQUISITE',run,status:'P3_VERIFY_OFFLINE_CONTEXT_PASS',
    productStarts:0,uiaSamples:0,networkChanged:false,diagnosticGuestRootExists:false,outputRootExists:false,error:null,
    candidateProcesses:[],network:[{name:'Ethernet0',status:'Disconnected'}],flatEvidenceFiles:config.protection.flatEvidenceFiles,
    context:{identity:config.account,session:1,elevated:false,psVersion:'5.1.0',apartment:'STA',effectivePolicy:'Restricted',
      processPolicy:null,scopes:['CurrentUser','LocalMachine','MachinePolicy','Process','UserPolicy'].map(scope=>({scope,policy:'Undefined'}))}};
  const cleanup = {task:networkTask,remaining:false,forceUsed:false,productStarts:0,uiaSamples:0,xmlSha256};
  const proof = {authorization,deployment,network:offline,networkSha256,cleanup,xmlSha256,manifest,
    preDispatch:{run,manifestSha256,task,taskArgumentSha256:prepare.digest(command.argument),hostOldFrozen:true,networkFrozen:true}};
  const validate = value => prepare.assertDispatchProof(value,config,{manifestSha256},command,'run');
  assert.doesNotThrow(() => validate(proof));
  assert.throws(() => validate({...proof,authorization:{...authorization,p3Authorized:false}}), /P3_DISPATCH_AUTHORIZATION/u);
  assert.throws(() => validate({...proof,authorization:{...authorization,manifestSha256:networkSha256}}), /P3_DISPATCH_AUTHORIZATION/u);
  assert.throws(() => validate({...proof,cleanup:{...cleanup,remaining:true}}), /P3_NETWORK_CLEANUP_PROOF/u);
  assert.throws(() => validate({...proof,preDispatch:null}), /P3_PRE_DISPATCH_PROOF/u);
});

function powerShell(body) {
  const bootstrap = '[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);' +
    '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);& ([scriptblock]::Create([Console]::In.ReadToEnd()))';
  const result = spawnSync('powershell.exe', ['-NoProfile','-NonInteractive','-STA','-EncodedCommand',
    Buffer.from(bootstrap,'utf16le').toString('base64')], {
    input:body, encoding:'utf8', windowsHide:true, timeout:15000,
  });
  assert.equal(result.status, 0, result.stderr || String(result.error));
  return JSON.parse(result.stdout.replace(/^\uFEFF/u,''));
}

test('the two pinned native sources compile together without the P2 recorder or runner', async t => {
  const {auditInputs} = await mirrorP3Archive(t).load();
  const {sources} = auditInputs();
  const nativePaths = ['query-pin.cs','window-metadata.cs'].map(name=>sources.find(row=>row.name===name).source);
  const types = powerShell("$ErrorActionPreference='Stop'; Add-Type -Path @(" +
    nativePaths.map(quote).join(',') + "); @{queryPin=[bool]('Wb08.P2Recorder.QueryPin' -as [type]); " +
    "windowReader=[bool]('Wb08.P2Recorder.WindowMetadataReader' -as [type])}|ConvertTo-Json -Compress");
  assert.deepEqual(types,{queryPin:true,windowReader:true});
});

test('PowerShell 5.1 parses the closure and the observer uses only the original launch, a single sample and graceful close', async t => {
  const {auditInputs} = await mirrorP3Archive(t).load();
  const {config,sources,manifest} = auditInputs();
  const command = prepare.taskCommand(config,manifestSha256,manifest.files.find(row=>row.name==='diagnose.ps1').sha256);
  const scripts = Object.fromEntries(sources.filter(row=>row.name.endsWith('.ps1'))
    .map(row=>[row.name,fs.readFileSync(row.source,'utf8')]));
  Object.assign(scripts,{bootstrap:command.bootstrap,dispatch:command.script,cleanup:prepare.cleanupCommand(config,command),
    precheck:network.createNetworkPrecheck().probeSource('a'.repeat(64))});
  const powershell = powerShell(String.raw`
$ErrorActionPreference='Stop'
if($PSVersionTable.PSVersion.ToString() -notlike '5.1.*'){throw 'Powershell 5.1 required'}
$scripts=`+quote(JSON.stringify(scripts))+String.raw`|ConvertFrom-Json
foreach($script in $scripts.PSObject.Properties){
 $tokens=$null;$errors=$null
 $ast=[Management.Automation.Language.Parser]::ParseInput($script.Value,[ref]$tokens,[ref]$errors)
 if($errors.Count){throw ($script.Name+': '+($errors -join '; '))}
 if($script.Name-ceq'diagnose.ps1'){$guest=$ast}
}
$commands=@($guest.FindAll({param($item) $item-is[Management.Automation.Language.CommandAst]},$true)|
 ForEach-Object {$_.GetCommandName()})
$methods=@($guest.FindAll({param($item) $item-is[Management.Automation.Language.InvokeMemberExpressionAst]},$true)|
 ForEach-Object {$_.Member.Value})
$rootReader=$guest.Find({param($item) $item-is[Management.Automation.Language.FunctionDefinitionAst]-and$item.Name-ceq'Get-P3AdditionalRoots'},$true)
. ([scriptblock]::Create($rootReader.Extent.Text))
@{commands=$commands;methods=$methods;roots=@(Get-P3AdditionalRoots)}|ConvertTo-Json -Depth 6
`);
  assert.deepEqual(powershell.roots,config.protection.additionalRoots);
  for (const commandName of ['Start-Process','Get-P3ReadinessTree','Start-P3OriginalEntry','Invoke-P3SingleTree','Close-P3Gui']) {
    assert.equal(powershell.commands.filter(name=>name===commandName).length,1,commandName);
  }
  assert.equal(powershell.methods.filter(name=>name==='CloseMainWindow').length,1);
  assert.ok(powershell.methods.includes('Acquire') && powershell.methods.includes('ExitProof'));
  assert.doesNotMatch(JSON.stringify(powershell.commands), /Stop-Process|Start-P2Recorder|Set-ExecutionPolicy|taskkill/iu);
  assert.equal(powershell.methods.some(name=>['Kill','SetFocus','Invoke','SendKeys','SetValue'].includes(name)),false);
});

test('graceful close requires the retained GUI binding and records same-instance exit proof', () => {
  const fixture = powerShell(String.raw`
$ErrorActionPreference='Stop'
$t=$null;$e=$null
$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText(`+quote(guestSource)+String.raw`,[Text.Encoding]::UTF8),[ref]$t,[ref]$e)
if($e.Count){throw 'P3 fixture parse failed'}
$fn=$ast.Find({param($item) $item-is[Management.Automation.Language.FunctionDefinitionAst]-and$item.Name-ceq'Close-P3Gui'},$true)
. ([scriptblock]::Create($fn.Extent.Text))
$birth=[DateTime]::new(2026,11,20,7,0,0,[DateTimeKind]::Utc)
$anchor=@{mainPid=7120;startedUtc=$birth.ToString('o');handle=[long]1234;windowClass='Chrome_WidgetWin_1';session=1}
$pin=[pscustomobject]@{Pid=7120;StartedUtc=$anchor.startedUtc;Birth=$birth}
$track=@{bind=0;closed=0;disposed=0;proofs=0}
$pin|Add-Member ScriptMethod BirthUtc {$this.Birth}
$pin|Add-Member ScriptMethod ExitProof {
 $track.proofs++
 @{Checked=$true;Exited=($track.closed-eq1);ExitUtc=$birth.AddSeconds(1).ToString('o');Source='GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE'}
}
$api=[pscustomobject]@{}
$api|Add-Member ScriptMethod OwnerPid {param($handle)7120}
$api|Add-Member ScriptMethod ClassName {param($handle)'Chrome_WidgetWin_1'}
$process=[pscustomobject]@{StartTime=$birth;MainWindowHandle=[intptr]1234}
$process|Add-Member ScriptMethod CloseMainWindow {$track.closed++;$true}
$process|Add-Member ScriptMethod Dispose {$track.disposed++}
function Get-P3LiveGui { $track.bind++ }
function Get-Process { $process }
function Get-P3CandidateSnapshot { @{remaining=@()} }
function Assert-P3CandidateSnapshot {}
$receipt=@{status='UNKNOWN';forceUsed=$false;closeCalls=0;normalCloseRequested=$false;exitProof=$null;
 remaining=$null;remainingChecked=$false;anchor=$anchor;error=$null}
$failure=$null
try{Close-P3Gui @{} $anchor $null 'sid' $api $receipt}catch{$failure=$_.Exception.Message}
Close-P3Gui @{} $anchor $pin 'sid' $api $receipt
@{failure=$failure;receipt=$receipt;track=$track}|ConvertTo-Json -Depth 8
`);
  assert.equal(fixture.failure,'P3_CLOSE_GUI_ANCHOR_REQUIRED');
  assert.deepEqual(fixture.track,{bind:1,closed:1,disposed:1,proofs:2});
  assert.deepEqual([fixture.receipt.status,fixture.receipt.closeCalls,fixture.receipt.forceUsed],['CLOSED',1,false]);
  const result = {kind:'WB08_P3_READINESS_VERIFICATION_RESULT',run,starts:1,samples:1,cleanup:{verified:true},close:fixture.receipt};
  assert.doesNotThrow(() => prepare.assertCloseProof(result,{close:fixture.receipt}));
  assert.throws(() => prepare.assertCloseProof(result,{close:{...fixture.receipt,status:'UNKNOWN'}}), /P3_CLOSE_NOT_PROVEN/u);
});

test('a mocked launch and sample each claim their budget before crossing the side-effect boundary', () => {
  const fixture = powerShell(String.raw`
$ErrorActionPreference='Stop'
$t=$null;$e=$null
$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText(`+quote(guestSource)+String.raw`,[Text.Encoding]::UTF8),[ref]$t,[ref]$e)
if($e.Count){throw 'P3 fixture parse failed'}
foreach($name in @('Start-P3OriginalEntry','Invoke-P3SingleTree')){
 $fn=$ast.Find({param($item) $item-is[Management.Automation.Language.FunctionDefinitionAst]-and$item.Name-ceq$name},$true)
 . ([scriptblock]::Create($fn.Extent.Text))
}
$track=[Collections.Generic.List[string]]::new()
$config=@{run='p3-readiness-verify-20261120-01';install='C:\PaddleCandidate-05\CaseRedactor-Paddle'}
$budget=@{starts=0;samples=0}
$session=@{anchor=@{mainPid=7120;handle=1234};pin=$null}
$existing=$true
function Get-P3CandidateSnapshot { @{remaining=if($existing){@(1)}else{@()}} }
function Assert-P3CandidateSnapshot {}
function Write-P3NewJson($Path,$Record) { $track.Add([IO.Path]::GetFileName($Path)) }
function Start-Process {
 param($FilePath,$WorkingDirectory,$ArgumentList,$WindowStyle)
 if($budget.starts-ne1-or$FilePath-cne(Join-Path $env:SystemRoot 'System32\cmd.exe')-or
    $WorkingDirectory-cne$config.install-or$ArgumentList-cne'/d /c start-portable.cmd'){throw 'BAD_COMMAND_OR_CLAIM'}
 $track.Add('start')
}
function Get-P3LiveGui { $track.Add('bind'); 'fixture-root' }
function Get-P3ReadinessTree {
 if($budget.samples-ne1){throw 'BAD_SAMPLE_CLAIM'}
 $track.Add('sample'); @{status='OBSERVED';ownedChildCount=2;caseLabelCount=1;createButtonCount=1;elements=@('PRIVATE')}
}
$failed=@()
try{Start-P3OriginalEntry $config 'C:\receipt' $budget}catch{$failed+=@($_.Exception.Message)}
$existing=$false
Start-P3OriginalEntry $config 'C:\receipt' $budget
try{Start-P3OriginalEntry $config 'C:\receipt' $budget}catch{$failed+=@($_.Exception.Message)}
$sample=Invoke-P3SingleTree $config $session 'sid' $null 'C:\receipt' $budget
try{$null=Invoke-P3SingleTree $config $session 'sid' $null 'C:\receipt' $budget}catch{$failed+=@($_.Exception.Message)}
@{track=$track.ToArray();failed=$failed;sample=$sample}|ConvertTo-Json -Depth 7
`);
  assert.deepEqual(fixture.failed,['P3_EXISTING_PRODUCT','P3_START_BUDGET_SPENT','P3_SAMPLE_BUDGET_SPENT']);
  assert.deepEqual(fixture.track,['start.claim.json','start','bind','sample.claim.json','sample','sample.json','bind']);
  assert.deepEqual([fixture.sample.ownedChildCount,fixture.sample.caseLabelCount,fixture.sample.createButtonCount],[2,1,1]);
  assert.equal(Object.hasOwn(fixture.sample,'elements'),false);
});
