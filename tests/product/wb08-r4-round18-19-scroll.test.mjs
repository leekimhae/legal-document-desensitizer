import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const packageRoot=new URL('../../artifacts/WB-08/r4-round18-20261122-19/',import.meta.url);
const review=fileURLToPath(new URL('payload/runner/review-ui.ps1',packageRoot));
const later=fileURLToPath(new URL('payload/runner/later-ui.ps1',packageRoot));
const fault=JSON.parse(readFileSync(new URL('../r4-round18-20261122-18/state/main/group-first-fault.json',packageRoot)));
const quote=value=>"'"+value.replaceAll("'","''")+"'";

function runFixture(t,scenario){
 const prefix=join(realpathSync(tmpdir()),'wb08-r4-19-scroll-');
 const scratch=mkdtempSync(prefix);
 t.after(()=>{
  const resolved=realpathSync(scratch);
  assert(resolved===scratch&&resolved.startsWith(prefix)&&!resolved.slice(prefix.length).includes(sep));
  rmSync(resolved,{recursive:true,force:true});
 });
 const command=String.raw`
$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$RunDir=${quote(scratch)}
Add-Type -AssemblyName UIAutomationClient;Add-Type -AssemblyName UIAutomationTypes
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText(${quote(review)},[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'REVIEW_SCRIPT_PARSE'}
foreach($name in 'Save-R18Intent','Invoke-R18Button'){
 $fn=@($ast.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -ceq $name},$true))
 if($fn.Count -ne 1){throw 'FIXTURE_FUNCTION_COUNT'}
 . ([scriptblock]::Create($fn[0].Extent.Text))
}

$script:Scenario=${quote(scenario)};$script:Label=${quote(fault.target)};$script:Phase='initial'
$script:Events=[Collections.Generic.List[string]]::new();$script:ResolveCalls=0;$script:Invokes=0
$script:Visible=$false;$script:Identity=1904;$script:ProductPid=3388;$script:Diagnostics=@{}
$script:Scope=@{workspaceId='0b3fe8d6-d39f-4eb8-ace0-d471cfaa2461';product=@{mainPid=3388;handle=525234}}
$intentPath=Join-Path $RunDir 'step03-initial-groups.intent.json'
function Assert-R18ActiveCase {$script:Events.Add('case');$script:Scope}
function Get-R18Main {[pscustomobject]@{Current=[pscustomobject]@{ProcessId=$script:ProductPid;NativeWindowHandle=525234}}}
function Get-R18Area($Area,$Main) {$Main}
function Get-R18View {
 $script:Events.Add('view')
 if($script:Phase -ceq 'proof-checked'){
  $script:Phase='drifted';$script:Visible=$false
  if($script:Scenario -ceq 'replacement'){$script:Identity++}
  if($script:Scenario -ceq 'pid-drift'){$script:ProductPid++}
 }
 @{workspaceId=$script:Scope.workspaceId;rows=@(@{type='Group';name='逐项核对替换建议'});errors=@()}
}
function Assert-R18ViewScope($View,$Scope) {if($View.workspaceId -cne $Scope.workspaceId){throw 'WORKSPACE_DRIFT'}}
function Get-R18ReviewDiagnosticState {}
function Get-R18VisibilitySnapshot($Target,$Main){
 $script:Events.Add('measure')
 $visible=$script:Visible -and !($script:Scenario -ceq 'after-intent' -and [IO.File]::Exists($intentPath))
 [ordered]@{available=($visible -and $null -ne $Target);intersectsMeasuredClip=$visible;
  target=@{name=$script:Label;enabled=$true;offscreen=!$visible;processId=$script:ProductPid;runtimeId=@{status='available';value=@(42,$script:Identity)};
   bounds=@{status='available';y=$(if($visible){${fault.initial.y}}else{${fault.final.y}})}};
  main=@{processId=$Main.Current.ProcessId;handle=525234};foreground=@{status='available';matchesMain=$true};
  viewport=@{containerObserved=$true;bounds=@{status='available'};verticalPercent=@{value=$(if($visible){${fault.initial.scrollPercent}}else{${fault.final.scrollPercent}})}}}
}
$finder={param($Root,$Pattern) [pscustomobject]@{Current=[pscustomobject]@{Name=$script:Label};identity=$script:Identity}}
function Resolve-R18VisibleButton([string]$Pattern,[scriptblock]$GetRoot={Get-R18Main},[scriptblock]$FindTarget,[bool]$RequireScrollIntoView){
 $script:ResolveCalls++;$script:Events.Add('position')
 $script:Visible=$script:ResolveCalls -eq 1 -or $script:Scenario -cne 'persistent'
 $main=& $GetRoot
 $snapshot=Get-R18VisibilitySnapshot (& $finder $main $Pattern) $main
 [pscustomobject]@{canInvoke=$snapshot.available;diagnostic=@{snapshot=$snapshot;reason=$(if($snapshot.available){'READY'}else{'POSITION_NOT_READY'})}}
}
function Save-R18GuardEvidence($Phase,$Data){$script:Diagnostics[$Phase]=$Data;$Phase+'.json'}
$params=@{Pattern=('^'+[regex]::Escape($script:Label)+'$');ActionId='step03-initial-groups';Area='逐项核对替换建议';FindTargets=$finder;
 BeforeInvoke={param($Current) $script:Events.Add('proof');$script:Phase='proof-checked';if($script:Scenario -ceq 'bad-proof'){throw 'INVALID_SCAN_PROOF'}};
 Perform={param($Control) $script:Events.Add('invoke');$script:Invokes++;if(![IO.File]::Exists($intentPath)){throw 'INTENT_REQUIRED'};if($script:Scenario -ceq 'unknown'){throw 'INVOKE_RESULT_UNKNOWN'}}}
$result=$null;$failure=$null;$secondFailure=$null
try{$result=Invoke-R18Button @params}catch{$failure=$_.Exception.Message}
if($script:Scenario -cin 'unknown','after-intent'){
 try{$null=Invoke-R18Button @params}catch{$secondFailure=$_.Exception.Message}
}
[ordered]@{result=$result;failure=$failure;secondFailure=$secondFailure;events=@($script:Events);resolveCalls=$script:ResolveCalls;
 invokes=$script:Invokes;intents=@(Get-ChildItem -LiteralPath $RunDir -Filter '*.intent.json').Count;
 diagnostic=$script:Diagnostics['step03-visibility-before-intent']}|ConvertTo-Json -Depth 12`;
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],
  {encoding:'utf8',windowsHide:true,timeout:20000});
 assert.equal(result.status,0,result.error?.message??result.stderr);
 return JSON.parse(result.stdout);
}

test('R4-18 viewport drift is recovered after the proof check and before one durable intent and Invoke',
 {skip:process.platform!=='win32'},t=>{
  const r=runFixture(t,'drift');
  assert.equal(r.failure,null);
  assert.equal(r.result.status,'INVOKED');
  assert.deepEqual([r.resolveCalls,r.intents,r.invokes],[2,1,1]);
  assert.equal(r.diagnostic.position.snapshot.target.bounds.y,fault.initial.y);
  assert.equal(r.diagnostic.position.beforeRecovery.target.bounds.y,fault.final.y);
  assert.ok(r.events.indexOf('proof')<r.events.lastIndexOf('position'));
  assert.ok(r.events.lastIndexOf('case')<r.events.lastIndexOf('position'));
 });

for(const [scenario,reasons,positions] of [
 ['persistent',/FINAL_POSITION_NOT_AVAILABLE/u,2],['replacement',/TARGET_IDENTITY_CHANGED/u,1],
 ['pid-drift',/VISIBILITY_PRODUCT_WINDOW_CHANGED/u,1],
])test('pre-invoke '+scenario+' remains blocked with no intent or action',{skip:process.platform!=='win32'},t=>{
 const r=runFixture(t,scenario);
 assert.equal(r.result.status,'BLOCKED');
 assert.match(r.result.reason,reasons);
 assert.deepEqual([r.resolveCalls,r.intents,r.invokes],[positions,0,0]);
});

test('a changed proof still fails before writing or invoking',{skip:process.platform!=='win32'},t=>{
 const r=runFixture(t,'bad-proof');
 assert.equal(r.failure,'INVALID_SCAN_PROOF');
 assert.deepEqual([r.intents,r.invokes],[0,0]);
});

for(const [scenario,status,invokes] of [['after-intent','BLOCKED',0],['unknown','SUBMISSION_UNKNOWN',1]]){
 test('an existing intent forbids any replay after '+scenario,{skip:process.platform!=='win32'},t=>{
  const r=runFixture(t,scenario);
  assert.equal(r.result.status,status);
  assert.equal(r.result.automaticRetryAllowed,false);
  assert.deepEqual([r.resolveCalls,r.intents,r.invokes],[2,1,invokes]);
  assert.equal(r.secondFailure,'R18_ACTION_INTENT_EXISTS');
 });
}

test('later actions and tabs use the same guard and bind the reopened process before a native prompt',
 {skip:process.platform!=='win32'},()=>{
  const command=String.raw`
$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText(${quote(later)},[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'LATER_SCRIPT_PARSE'}
foreach($name in 'Get-R18LaterButtonScope','Invoke-R18LaterAction','Select-R18LaterTab'){
 $fn=@($ast.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -ceq $name},$true))
 if($fn.Count -ne 1){throw 'FIXTURE_FUNCTION_COUNT'}
 . ([scriptblock]::Create($fn[0].Extent.Text))
}
$stage=@{id='step09-recovery-tab'};$life=@{active=$true;anchor=@{mainPid=4106;handle=214137}}
$script:Calls=[Collections.Generic.List[object]]::new();$script:Next='INVOKED';$script:PromptChecks=0
function Get-R18LaterScope {@{workspaceId='fixture-case';product=@{mainPid=3388}}}
function Assert-R18LaterCase {Get-R18LaterScope}
function Assert-R18NoSecretPrompt {$script:PromptChecks++}
function Test-R18NativeSecretPrompt {$script:PromptChecks++;$true}
function Invoke-R18Button($Pattern,$ActionId,[scriptblock]$GetCaseScope,[switch]$AllowNoScrollPattern){
 $scope=& $GetCaseScope
 $script:Calls.Add(@{id=$ActionId;pattern=$Pattern;pid=$scope.product.mainPid;handle=$scope.product.handle;allowNoScroll=[bool]$AllowNoScrollPattern})
 @{status=$script:Next;intent=@{actionId=$ActionId}}
}
$opened=Get-R18LaterButtonScope -Opening
$tab=Select-R18LaterTab '恢复'
$action=Invoke-R18LaterAction '创建加密映射' 'step08-create'
$script:Next='BLOCKED'
$blocked=Invoke-R18LaterAction '输入口令并恢复映射' 'step08-recover'
@{opening=$opened.product;tab=$tab;action=$action;blocked=$blocked;calls=@($script:Calls);promptChecks=$script:PromptChecks}|ConvertTo-Json -Depth 9`;
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],
   {encoding:'utf8',windowsHide:true,timeout:20000});
  assert.equal(result.status,0,result.error?.message??result.stderr);
  const r=JSON.parse(result.stdout);
  assert.deepEqual(r.opening,{mainPid:4106,handle:214137});
  assert.deepEqual(r.calls.map(({id,pattern,pid,handle,allowNoScroll})=>[id,pattern,pid,handle,allowNoScroll]),[
   ['step09-recovery-tab','^恢复$',4106,214137,true],['step08-create','^创建加密映射$',4106,214137,true],
   ['step08-recover','^输入口令并恢复映射$',4106,214137,true],
  ]);
  assert.deepEqual(r.tab,{tab:'恢复',businessAction:false});
  assert.deepEqual(r.action,{status:'SUBMITTED',intent:{actionId:'step08-create'},requiresUserLocalInput:true,nativeSecretPromptVisible:true});
  assert.equal(r.blocked.status,'BLOCKED');
  assert.equal(r.promptChecks,2);
 });

test('review, preview and later stage loaders supply the shared guard and its evidence writer',
 {skip:process.platform!=='win32'},()=>{
  const directory=fileURLToPath(new URL('payload/runner/',packageRoot));
  const command=String.raw`
$ErrorActionPreference='Stop'
$RunDir=${quote(directory)}
foreach($script in 'step4-ui.ps1','preview-ui.ps1','later-ui.ps1'){
 & {
  . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir $script),[Text.Encoding]::UTF8)))
  foreach($function in 'Invoke-R18Button','Save-R18GuardEvidence','Get-R18ReviewDiagnosticState'){
   if(!(Get-Command -Name $function -CommandType Function -ErrorAction SilentlyContinue)){throw "$script missing $function"}
  }
 }
}
'PASS'`;
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],
   {encoding:'utf8',windowsHide:true,timeout:20000});
  assert.equal(result.status,0,result.error?.message??result.stderr);
  assert.equal(result.stdout.trim(),'PASS');
 });
