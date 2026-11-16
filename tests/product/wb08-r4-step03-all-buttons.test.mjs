import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const scripts=path.join(repo,'tools/wb08/r4-step03/scripts');
const quote=value=>"'"+value.replaceAll("'","''")+"'";
const sourceMap=JSON.parse(fs.readFileSync(path.join(scripts,'../source-map.json'),'utf8'));
function leaf(name){
 const found=sourceMap.sourceRoots.map(root=>path.join(repo,root,name)).find(file=>fs.existsSync(file));
 assert.ok(found,'source-map leaf missing: '+name);return found;
}
const imports=String.raw`
function Import-One([string]$Path,[string]$Name){
 $tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($Path,[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)
 if($errors.Count){throw 'FIXTURE_PARSE_ERROR'}
 $f=@($ast.FindAll({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq $Name},$true))
 if($f.Count-ne1){throw ('FIXTURE_FUNCTION_COUNT '+$Name)}
 . ([scriptblock]::Create($f[0].Extent.Text));Set-Item -Path ('function:script:'+ $Name) -Value (Get-Item ('function:'+ $Name)).ScriptBlock
}`;
function ps(t,body){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-all-buttons-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const command="$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$OutputEncoding=[Text.UTF8Encoding]::new($false);$RunDir="+quote(root)+';'+imports+body;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:20000,env:Object.fromEntries(Object.entries(process.env).filter(([key])=>key.toLowerCase()!=='psexecutionpolicypreference'))});
 assert.equal(r.error?.code,undefined,String(r.error));assert.equal(r.status,0,r.stderr||r.stdout);
 return JSON.parse(r.stdout.replace(/^\uFEFF/u,'').trim());
}
function invokeFixture(t,label,scenario='ready'){
 return ps(t,String.raw`
Add-Type -AssemblyName UIAutomationClient;Add-Type -AssemblyName UIAutomationTypes
Import-One ${quote(path.join(scripts,'review-ui.ps1'))} 'Invoke-R12Button'
$script:Label=${quote(label)};$script:Scenario=${quote(scenario)};$script:Events=[Collections.Generic.List[string]]::new();$script:IntentCount=0;$script:InvokeCount=0;$script:Visible=$false;$script:Focused=$false;$script:Enabled=$true;$script:TargetPid=4242;$script:Generation=0
$script:IntentIds=[Collections.Generic.HashSet[string]]::new();$script:Scope=[pscustomobject]@{workspaceId='00000000-0000-4000-8000-000000000001';product=@{mainPid=4242}}
switch($script:Scenario){'missing-pid'{$script:Scope.product.mainPid=$null};'zero-pid'{$script:Scope.product.mainPid=0};'string-pid'{$script:Scope.product.mainPid='4242'}}
if($script:Scenario-eq'initial-pid-drift'){$script:TargetPid=9999}
function Assert-R12ActiveCase {$script:Scope}
function Assert-R12ViewScope($View,$Scope) {if($View.workspaceId-cne$Scope.workspaceId){throw 'WRONG_WORKSPACE'}}
function New-Target {
 $script:Generation++;$target=[pscustomobject]@{generation=$script:Generation;Current=[pscustomobject]@{Name=$script:Label;ControlType=[pscustomobject]@{ProgrammaticName='ControlType.Button'};IsPassword=$false;IsEnabled=$script:Enabled;IsOffscreen=(!$script:Visible);HasKeyboardFocus=$script:Focused;ProcessId=$script:TargetPid}}
 if($script:Scenario-eq'name-stale'){$target.Current|Add-Member ScriptProperty Name {if($script:ThrowName){throw [Windows.Automation.ElementNotAvailableException]::new('FIXTURE_NAME_STALE')};$script:Label} -Force}
 $target|Add-Member ScriptMethod GetCurrentPattern {param($Pattern)
  $p=[pscustomobject]@{generation=$this.generation};$p|Add-Member ScriptMethod Invoke {$script:Events.Add('invoke');$script:InvokeCount++;if($this.generation-ne$script:Generation){throw 'STALE_TARGET'};if($script:Scenario-eq'unknown'){throw 'INVOKE_RESULT_UNKNOWN'}};return $p
 };$target
}
$script:Main=[pscustomobject]@{Current=[pscustomobject]@{ProcessId=4242;NativeWindowHandle=12}}
$script:Main|Add-Member ScriptMethod FindAll {param($Scope,$Condition) $script:Events.Add('reacquire');$this.Current.ProcessId=$script:TargetPid;$found=@(New-Target);if($script:Scenario-eq'duplicate-disabled'){$duplicate=New-Target;$duplicate.Current.IsEnabled=$false;$found+=@($duplicate)};$found}
function Get-R4Main {$script:Main.Current.ProcessId=$script:TargetPid;$script:Main}
function Get-R12Area([string]$Area,$Main) {$script:Events.Add('area-acquire');if($script:Scenario-eq'area-missing'){throw 'R12_AREA_COUNT=0 name=fixture'};if($script:Scenario-eq'area-duplicate'){throw 'R12_AREA_COUNT=2 name=fixture'};$areaRoot=[pscustomobject]@{Current=[pscustomobject]@{ProcessId=$script:TargetPid;NativeWindowHandle=0}};$areaRoot|Add-Member ScriptMethod FindAll {param($Scope,$Condition) $script:Events.Add('reacquire-area');if($script:Scenario-eq'raw-stale'){throw [Windows.Automation.ElementNotAvailableException]::new('FIXTURE_STALE_RAW_TARGET')};$found=@(New-Target);if($script:Scenario-eq'duplicate-disabled'){$duplicate=New-Target;$duplicate.Current.IsEnabled=$false;$found+=@($duplicate)};$found};$areaRoot}
function Find-R4Element($Root,[string]$Pattern,[string]$Type){$script:Events.Add('legacy-find');New-Target}
function Get-R12View {[ordered]@{workspaceId=$script:Scope.workspaceId;rows=@([ordered]@{type='Group';name=$(if($script:Label-in@('读取类别与本案识别状态','运行本案识别')-and$script:Scenario-ne'wrong-page02'){'选择类别并查看识别建议'}else{'逐项核对替换建议'})});errors=@()}}
function Get-R4VisibilitySnapshot($Target,$Main){$script:Events.Add('snapshot-main-'+$Main.Current.NativeWindowHandle);if($script:Scenario-eq'name-stale'){$script:ThrowName=$true};[ordered]@{available=($null-ne$Target-and$script:Visible-and$script:Focused-and$script:Enabled-and$script:TargetPid-eq4242-and$Main.Current.NativeWindowHandle-eq12);target=@{offscreen=(!$script:Visible);enabled=$script:Enabled;processId=$script:TargetPid};main=@{processId=$Main.Current.ProcessId}}}
function Resolve-R4VisibleButton([string]$Pattern){
 $script:Events.Add('ScrollIntoView');$script:Visible=$script:Scenario-ne'blocked';$script:Events.Add('focus');$script:Focused=$true;$script:Events.Add('reacquire-position');
 [pscustomobject]@{status=$(if($script:Visible){'READY'}else{'BLOCKED'});canInvoke=$script:Visible;diagnostic=@{reason='POSITION_NOT_READY';snapshot=@{target=@{offscreen=(!$script:Visible)}}}}
}
function Save-R12GuardEvidence([string]$Phase,$Data){'fixture-'+$Phase+'.json'}
function Save-R12Intent([string]$ActionId,[string]$Control){if(!$script:IntentIds.Add($ActionId)){throw 'REPLAY_FORBIDDEN'};$script:IntentCount++;$script:Events.Add('intent');[ordered]@{actionId=$ActionId;control=$Control;workspaceId=$script:Scope.workspaceId}}
$before={param($Current) $script:Events.Add('before-commit');switch($script:Scenario){'offscreen-final'{$script:Visible=$false};'disabled-final'{$script:Enabled=$false};'pid-final'{$script:TargetPid=9999};'business-callback'{throw 'CURRENT_SCAN_PROOF_BINDING_WRONG'}}}
$should={param($Control) if($script:Scenario-eq'should-stale'){throw [Windows.Automation.ElementNotAvailableException]::new('FIXTURE_SHOULD_STALE')};if($script:Scenario-eq'should-business'){throw 'CURRENT_SCAN_PROOF_BINDING_WRONG'};$true}
$perform={param($Control) $Control.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke();if($script:Scenario-eq'perform-handle'){$Control}}
$result=$null;$failure=$null;$second=$null;$secondFailure=$null
try{$result=Invoke-R12Button ('^'+[regex]::Escape($script:Label)+'$') $(if($script:Scenario-eq'missing-action'){''}else{'all-buttons-fixture'}) $(if($script:Label-in@('读取类别与本案识别状态','运行本案识别')){''}else{'逐项核对替换建议'}) -BeforeInvoke $before -ShouldInvoke $should -Perform $perform}catch{$failure=$_.Exception.Message}
if($script:Scenario-eq'unknown'){try{$second=Invoke-R12Button ('^'+[regex]::Escape($script:Label)+'$') 'all-buttons-fixture' '逐项核对替换建议' -BeforeInvoke $before}catch{$secondFailure=$_.Exception.Message}}
[ordered]@{result=$result;failure=$failure;second=$second;secondFailure=$secondFailure;events=@($script:Events);intentCount=$script:IntentCount;invokeCount=$script:InvokeCount}|ConvertTo-Json -Depth 12`);
}
const labels=['读取类别与本案识别状态','运行本案识别','读取本案复核数据','生成初始跨文件分组','确认并重新绑定分组'];
for(const label of labels)test(`${label}: default action positions, focuses and reacquires before its intent`,{skip:process.platform!=='win32'},t=>{
 const r=invokeFixture(t,label);assert.equal(r.failure,null);assert.equal(r.result.status,'INVOKED');
 const scroll=r.events.indexOf('ScrollIntoView'),focus=r.events.indexOf('focus'),reacquire=Math.max(r.events.lastIndexOf('reacquire'),r.events.lastIndexOf('reacquire-area')),intent=r.events.indexOf('intent'),invoke=r.events.indexOf('invoke');
 assert.ok(scroll>=0&&scroll<focus&&focus<reacquire&&reacquire<intent&&intent<invoke,JSON.stringify(r));assert.equal(r.intentCount,1);assert.equal(r.invokeCount,1);
});
for(const scenario of ['blocked','offscreen-final','disabled-final','pid-final','duplicate-disabled','missing-pid','zero-pid','string-pid','missing-action','initial-pid-drift','area-missing','area-duplicate','raw-stale','should-stale','name-stale'])test(`03 ${scenario} is BLOCKED with no intent or Invoke`,{skip:process.platform!=='win32'},t=>{
 const r=invokeFixture(t,'读取本案复核数据',scenario);assert.equal(r.failure,null);assert.equal(r.result.status,'BLOCKED');assert.equal(r.intentCount,0);assert.equal(r.invokeCount,0);
});
test('a business proof rejection remains a hard error rather than a positioning BLOCKED result',{skip:process.platform!=='win32'},t=>{
 const r=invokeFixture(t,'读取本案复核数据','business-callback');assert.match(r.failure,/CURRENT_SCAN_PROOF_BINDING_WRONG/u);assert.equal(r.intentCount,0);assert.equal(r.invokeCount,0);
});
test('ShouldInvoke cannot hide a genuine proof rejection as positioning unavailability',{skip:process.platform!=='win32'},t=>{
 const r=invokeFixture(t,'读取本案复核数据','should-business');assert.match(r.failure,/CURRENT_SCAN_PROOF_BINDING_WRONG/u);assert.equal(r.intentCount,0);assert.equal(r.invokeCount,0);
});
test('a callback cannot expose a native target through its action result or trigger a replay',{skip:process.platform!=='win32'},t=>{
 const r=invokeFixture(t,'读取本案复核数据','perform-handle');assert.equal(r.failure,null);assert.equal(r.result.status,'SUBMISSION_UNKNOWN');assert.equal(r.result.automaticRetryAllowed,false);assert.equal(r.intentCount,1);assert.equal(r.invokeCount,1);assert.doesNotMatch(JSON.stringify(r.result),/"Current"\s*:/u);
});
test('02 page identity remains mandatory after 03 support is added',{skip:process.platform!=='win32'},t=>{
 const r=invokeFixture(t,'运行本案识别','wrong-page02');assert.ok(r.failure?.includes('EXPECTED_PAGE02')||r.result?.status==='BLOCKED',JSON.stringify(r));assert.equal(r.intentCount,0);assert.equal(r.invokeCount,0);
});
test('Area is reacquired after the callback while the visibility snapshot still uses the main window',{skip:process.platform!=='win32'},t=>{
 const r=invokeFixture(t,'读取本案复核数据');assert.equal(r.failure,null);assert.equal(r.result.status,'INVOKED');
 assert.ok(r.events.lastIndexOf('area-acquire')>r.events.indexOf('before-commit'),JSON.stringify(r));assert.ok(r.events.includes('snapshot-main-12'));assert.equal(r.events.includes('snapshot-main-0'),false);
});
test('default 03 action preserves SUBMISSION_UNKNOWN and never replays an existing intent',{skip:process.platform!=='win32'},t=>{
 const r=invokeFixture(t,'生成初始跨文件分组','unknown');assert.equal(r.failure,null);assert.equal(r.result.status,'SUBMISSION_UNKNOWN');assert.equal(r.result.automaticRetryAllowed,false);assert.equal(r.intentCount,1);assert.equal(r.invokeCount,1);assert.ok(r.secondFailure||r.second?.status==='BLOCKED');
});
test('even an already-visible target attempts ScrollIntoView before focus and reacquisition',{skip:process.platform!=='win32'},t=>{
 const r=ps(t,String.raw`
Add-Type -AssemblyName UIAutomationClient;Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition 'namespace R4Ui { public static class Native { public static bool SetForegroundWindow(System.IntPtr p){return true;} } }'
Import-One ${quote(path.join(scripts,'controls.ps1'))} 'Resolve-R4VisibleButton'
$script:Events=[Collections.Generic.List[string]]::new();$script:Focused=$false
$main=[pscustomobject]@{Current=[pscustomobject]@{ProcessId=4242;NativeWindowHandle=12}}
$button=[pscustomobject]@{Current=[pscustomobject]@{Name='读取本案复核数据'}}
$button|Add-Member ScriptMethod TryGetCurrentPattern {param($Pattern,[ref]$Value) $p=[pscustomobject]@{};$p|Add-Member ScriptMethod ScrollIntoView {$script:Events.Add('ScrollIntoView')};$Value.Value=$p;$true}
$button|Add-Member ScriptMethod SetFocus {$script:Events.Add('focus');$script:Focused=$true}
function Get-R4VisibilitySnapshot($Target,$Main){[ordered]@{available=$script:Focused;target=@{enabled=$true;offscreen=$false};intersectsMeasuredClip=$true}}
$result=Resolve-R4VisibleButton '^读取本案复核数据$' -GetRoot {$main} -FindTarget {param($Root,$Pattern) $script:Events.Add('reacquire');$button}
[ordered]@{result=$result;events=@($script:Events)}|ConvertTo-Json -Depth 8`);
 assert.equal(r.result.status,'READY');assert.ok(r.events.indexOf('ScrollIntoView')>=0&&r.events.indexOf('ScrollIntoView')<r.events.indexOf('focus'),JSON.stringify(r));
});
for(const mode of ['area-missing','stale'])test(`the resolver records ${mode} acquisition as unavailable without inventing geometry`,{skip:process.platform!=='win32'},t=>{
 const r=ps(t,String.raw`
Add-Type -AssemblyName UIAutomationClient;Add-Type -AssemblyName UIAutomationTypes
Import-One ${quote(path.join(scripts,'controls.ps1'))} 'Resolve-R4VisibleButton'
$script:Mode=${quote(mode)};$main=[pscustomobject]@{Current=[pscustomobject]@{ProcessId=4242}}
function Get-R4VisibilitySnapshot($Target,$Main){throw 'MISSING_TARGET_MUST_NOT_GET_FAKE_SNAPSHOT'}
$result=Resolve-R4VisibleButton '^读取本案复核数据$' -GetRoot {$main} -FindTarget {param($Root,$Pattern) if($script:Mode-eq'stale'){throw [Windows.Automation.ElementNotAvailableException]::new('FIXTURE_STALE_ACQUISITION')};throw 'R12_AREA_COUNT=0 name=fixture'}
$result|ConvertTo-Json -Depth 12`);
 assert.equal(r.status,'BLOCKED');assert.equal(r.diagnostic.snapshot.status,'unavailable');assert.equal(r.diagnostic.snapshot.available,false);assert.equal('bounds' in r.diagnostic.snapshot,false);assert.match(r.diagnostic.reason,mode==='stale'?/STALE_ACQUISITION/u:/AREA_COUNT/u);
});
for(const mode of ['visible-unsupported','focus-throws'])test(`button ${mode} cannot bypass the actual ScrollIntoView and Focus sequence`,{skip:process.platform!=='win32'},t=>{
 const r=ps(t,String.raw`
Add-Type -AssemblyName UIAutomationClient;Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition 'namespace R4Ui { public static class Native { public static bool SetForegroundWindow(System.IntPtr p){return true;} } }'
Import-One ${quote(path.join(scripts,'controls.ps1'))} 'Resolve-R4VisibleButton'
$script:Mode=${quote(mode)};$script:Events=[Collections.Generic.List[string]]::new()
$main=[pscustomobject]@{Current=[pscustomobject]@{NativeWindowHandle=12;ProcessId=4242}}
$button=[pscustomobject]@{}
$button|Add-Member ScriptMethod TryGetCurrentPattern {param($Pattern,[ref]$Value) if($script:Mode-eq'visible-unsupported'){return $false};$p=[pscustomobject]@{};$p|Add-Member ScriptMethod ScrollIntoView {$script:Events.Add('scroll-returned')};$Value.Value=$p;$true}
$button|Add-Member ScriptMethod SetFocus {$script:Events.Add('focus-attempt');throw 'FIXTURE_FOCUS_FAILED'}
function Get-R4VisibilitySnapshot($Target,$Main){@{available=$true;target=@{enabled=$true;offscreen=$false};intersectsMeasuredClip=$true}}
$result=Resolve-R4VisibleButton '^读取本案复核数据$' -GetRoot {$main} -FindTarget {param($Root,$Pattern) $button}
@{result=$result;events=@($script:Events)}|ConvertTo-Json -Depth 12`);
 assert.equal(r.result.status,'BLOCKED');assert.equal(r.result.canInvoke,false);if(mode==='visible-unsupported')assert.equal(r.events.includes('focus-attempt'),false);else assert.ok(r.events.includes('scroll-returned'));
});
test('a slow first acquisition cannot turn exhausted positioning budget into READY without Scroll and Focus',{skip:process.platform!=='win32'},t=>{
 const r=ps(t,String.raw`
Add-Type -AssemblyName UIAutomationClient;Add-Type -AssemblyName UIAutomationTypes
Import-One ${quote(path.join(scripts,'controls.ps1'))} 'Resolve-R4VisibleButton'
$main=[pscustomobject]@{Current=[pscustomobject]@{ProcessId=4242}};$button=[pscustomobject]@{}
function Get-R4VisibilitySnapshot($Target,$Main){@{available=$true;target=@{enabled=$true;offscreen=$false};intersectsMeasuredClip=$true}}
$result=Resolve-R4VisibleButton '^读取本案复核数据$' -BudgetMs 1 -GetRoot {Start-Sleep -Milliseconds 20;$main} -FindTarget {param($Root,$Pattern) $button}
$result|ConvertTo-Json -Depth 10`);
 assert.equal(r.status,'BLOCKED');assert.equal(r.canInvoke,false);assert.equal(r.diagnostic.attempts.some(attempt=>attempt.method==='SetFocus'),false);assert.equal(r.diagnostic.attempts.some(attempt=>attempt.method==='ScrollItemPattern.ScrollIntoView'),false);
});
test('all checked step03 entrypoints have a concrete source-map owner',()=>{
 assert.ok(sourceMap.entrypoints.length>=15);assert.ok(sourceMap.entrypoints.includes('refresh-review-only.ps1'));for(const name of sourceMap.entrypoints)assert.ok(fs.statSync(leaf(name)).isFile(),name);
});

function leafFixture(t,name,status='BLOCKED',offscreen=false){
 return ps(t,String.raw`
$script:Calls=0;$script:Followups=0;$script:Scope=[pscustomobject]@{workspaceId='00000000-0000-4000-8000-000000000001';materials=@(1..6)};$script:Status=${quote(status)};$script:Offscreen=${offscreen?'$true':'$false'};$env:LOCALAPPDATA=$RunDir
function Assert-R12ActiveCase {$script:Scope}
function Assert-R12ViewScope($View,$Scope) {}
function Assert-R12CurrentScanProof($Proof,$Scope,$Sha) {}
function Read-R12ActiveResource([string]$Resource) {[pscustomobject]@{sha256=('a'*64)}}
function Get-R12GroupFields {@()}
function Wait-R12Control([string]$Pattern) {@{name=$Pattern}}
function Expand-R12Summary([string]$Pattern,[bool]$Expanded=$true){$script:Calls++;@{status=$script:Status;submitted=$false;automaticRetryAllowed=$false}}
function Set-R12Choice([string]$Field,[string]$Option,[string]$Area=''){$script:Followups++;@{field=$Field;option=$Option}}
function Set-R12Edit([string]$Field,[string]$Value,[string]$Area=''){$script:Followups++}
function Get-R12NameSplitPlan {$script:Followups++;throw 'FOLLOWUP_AFTER_TERMINAL'}
function Get-R12Table([string]$Name){$script:Followups++;@()}
function Save-R12GuardEvidence([string]$Phase,$Data) {'fixture-'+$Phase+'.json'}
function Invoke-R12Page([string]$Label) {@{page=$Label}}
function Get-R12View {[ordered]@{workspaceId=$script:Scope.workspaceId;errors=@();rows=@(@{type='Button';name='读取本案复核数据';enabled=$true;offscreen=$script:Offscreen},@{type='Button';name='生成初始跨文件分组';enabled=$true;offscreen=$false},@{type='Text';name='识别已有结果，尚无可读取的分组回执。';offscreen=$false})}}
function Get-R12ViewUntil([scriptblock]$Predicate,[int]$Seconds=35){Get-R12View}
function Invoke-R12Button([string]$Pattern,[string]$ActionId,[string]$Area=''){ $script:Calls++;$script:LastActionId=$ActionId;[pscustomobject]@{status=$script:Status;submitted=$(if($script:Status-eq'SUBMISSION_UNKNOWN'){$null}else{$script:Status-eq'INVOKED'});canInvoke=($script:Status-eq'INVOKED');automaticRetryAllowed=$false}}
[IO.File]::WriteAllText((Join-Path $RunDir 'step03-current-scan-valid.json'),'{}')
if(${quote(name)}-eq'generate-groups-once.ps1'){
 $read=@{actionId='step03-review-data-read';control='读取本案复核数据';workspaceId=$script:Scope.workspaceId}
 [IO.File]::WriteAllText((Join-Path $RunDir 'step03-review-data-read.intent.json'),($read|ConvertTo-Json))
 $prepared=@{phase='group-preparation';source='load-review.ps1';status='GROUP_PREPARATION_VIEW_ONLY';workspaceId=$script:Scope.workspaceId;scanContainerSha256=('a'*64);step3Pass=$false;snapshotValidated=$false;readIntent=$read}
 [IO.File]::WriteAllText((Join-Path $RunDir 'step03-group-preparation.json'),($prepared|ConvertTo-Json -Depth 8))
}
if(${quote(name)}-eq'submit-name-split-once.ps1'){
 $prepared=@{workspaceId=$script:Scope.workspaceId;resolveSha256=('a'*64);expected=@{}}
 [IO.File]::WriteAllText((Join-Path $RunDir 'name-split-prepared.json'),($prepared|ConvertTo-Json -Depth 8))
}
if(${quote(name)}-eq'refresh-review-only.ps1'){
 [IO.File]::WriteAllText((Join-Path $RunDir 'step03-group-preparation.json'),'original-preparation-sentinel')
 [IO.File]::WriteAllText((Join-Path $RunDir 'step03-review-data-read.intent.json'),'original-read-intent-sentinel')
}
$text=[IO.File]::ReadAllText(${quote(leaf(name))},[Text.Encoding]::UTF8)
# Load the actual leaf while substituting its definition-only dependency loads.
$text=[regex]::Replace($text,'(?m)^\s*\. \(\[scriptblock\]::Create\(\[IO\.File\]::ReadAllText\(\(Join-Path \$RunDir [^\r\n]+\r?\n','')
$result=$null;$failure=$null;try{$result=& ([scriptblock]::Create($text))}catch{$failure=$_.Exception.Message}
[ordered]@{result=$result;failure=$failure;calls=$script:Calls;followups=$script:Followups;namePreparedExists=[IO.File]::Exists((Join-Path $RunDir 'name-split-prepared.json'));actionId=$script:LastActionId;preparedExists=[IO.File]::Exists((Join-Path $RunDir 'step03-group-preparation.json'));preparedText=$(if([IO.File]::Exists((Join-Path $RunDir 'step03-group-preparation.json'))){[IO.File]::ReadAllText((Join-Path $RunDir 'step03-group-preparation.json'))})}|ConvertTo-Json -Depth 12`);
}
for(const name of ['load-review.ps1','generate-groups-once.ps1','submit-name-split-once.ps1'])for(const status of ['BLOCKED','SUBMISSION_UNKNOWN'])test(`${name} propagates ${status} without claiming submission/preparation`,{skip:process.platform!=='win32'},t=>{
 const r=leafFixture(t,name,status);assert.equal(r.failure,null);assert.equal(r.result.status,status);assert.notEqual(r.result.submitted,true);if(name==='load-review.ps1')assert.equal(r.preparedExists,false);
});
test('03 offscreen read target reaches the positioning gate instead of a passive visibility pre-assertion',{skip:process.platform!=='win32'},t=>{
 const r=leafFixture(t,'load-review.ps1','BLOCKED',true);assert.equal(r.failure,null);assert.equal(r.calls,1);assert.equal(r.result.status,'BLOCKED');assert.equal(r.preparedExists,false);
});
for(const status of ['INVOKED','BLOCKED','SUBMISSION_UNKNOWN'])test(`refresh-only ${status} uses a new intent and preserves the original preparation`,{skip:process.platform!=='win32'},t=>{
 const r=leafFixture(t,'refresh-review-only.ps1',status);assert.equal(r.failure,null);assert.equal(r.actionId,'step03-review-refresh-after-resolve');assert.equal(r.preparedText,'original-preparation-sentinel');
 assert.equal(r.result.status,status==='INVOKED'?'READ_REVIEW_DATA_REFRESH_SUBMITTED':status);assert.notEqual(r.result.step3Pass,true);assert.notEqual(r.result.snapshotValidated,true);
});
for(const name of ['prepare-name-split.ps1','read-name-groups.ps1'])for(const status of ['BLOCKED','SUBMISSION_UNKNOWN'])test(`${name} propagates summary ${status} before fields or preparation writes`,{skip:process.platform!=='win32'},t=>{
 const r=leafFixture(t,name,status);assert.equal(r.failure,null);assert.equal(r.result.status,status);assert.equal(r.followups,0);assert.equal(r.namePreparedExists,false);
});
for(const status of ['BLOCKED','SUBMISSION_UNKNOWN'])test(`choice readback stops when its summary action is ${status}`,{skip:process.platform!=='win32'},t=>{
 const r=ps(t,String.raw`
Add-Type -AssemblyName UIAutomationClient;Add-Type -AssemblyName UIAutomationTypes
Import-One ${quote(path.join(scripts,'review-ui.ps1'))} 'Set-R12Choice'
$script:Selected=0;$script:Readbacks=0;$script:Status=${quote(status)}
function Assert-R12ActiveCase {@{workspaceId='fixture'}}
function Expand-R12Summary([string]$Pattern,[bool]$Expanded=$true){@{status=$script:Status;submitted=$false;automaticRetryAllowed=$false}}
$script:Choice=[pscustomobject]@{Current=[pscustomobject]@{ControlType=[Windows.Automation.ControlType]::ListItem}}
$script:Choice|Add-Member ScriptMethod GetCurrentPattern {param($Pattern) $p=[pscustomobject]@{};$p|Add-Member ScriptMethod Select {$script:Selected++};$p}
$script:Combo=[pscustomobject]@{Current=[pscustomobject]@{IsEnabled=$true}}
$script:Combo|Add-Member ScriptMethod FindAll {param($Scope,$Condition) @($script:Choice)}
$script:Combo|Add-Member ScriptMethod GetCurrentPattern {param($Pattern) if($Pattern.Id-eq[Windows.Automation.ValuePattern]::Pattern.Id){$script:Readbacks++;return [pscustomobject]@{Current=@{Value='确认建议'}}};[pscustomobject]@{Current=@{ExpandCollapseState=[Windows.Automation.ExpandCollapseState]::Expanded}}}
function Get-R12Area([string]$Area,$Main){$script:Combo};function Get-R4Main {$script:Combo};function Find-R4Element($Root,[string]$Pattern,[string]$Type){$script:Combo}
$result=Set-R12Choice '操作' '确认建议' '逐项核对替换建议'
@{result=$result;selected=$script:Selected;readbacks=$script:Readbacks}|ConvertTo-Json -Depth 8`);
 assert.equal(r.result.status,status);assert.equal(r.selected,1);assert.equal(r.readbacks,0);
});
function wrapperFixture(t,name,status){
 return ps(t,String.raw`
Add-Type -AssemblyName UIAutomationClient;Add-Type -AssemblyName UIAutomationTypes
Import-One ${quote(path.join(scripts,'review-ui.ps1'))} ${quote(name)}
$script:GateCount=0;$script:RawCount=0;$script:IntentCount=0;$script:Type='';$script:ResultStatus=${quote(status)}
function Assert-R12ActiveCase {@{workspaceId='00000000-0000-4000-8000-000000000001';product=@{mainPid=4242}}}
function Invoke-R12Button([string]$Pattern,[string]$ActionId,[string]$Area='',[switch]$EnsureVisible,[scriptblock]$BeforeInvoke,[string]$ControlType='Button'){$script:GateCount++;$script:Type=$ControlType;[pscustomobject]@{status=$script:ResultStatus;submitted=$false;canInvoke=$false;automaticRetryAllowed=$false}}
function Save-R12Intent([string]$ActionId,[string]$Control){$script:IntentCount++;@{actionId=$ActionId;control=$Control}}
$script:Button=[pscustomobject]@{Current=[pscustomobject]@{Name='fixture-control'}}
$script:Button|Add-Member ScriptMethod GetCurrentPattern {param($Pattern) $p=[pscustomobject]@{Current=[pscustomobject]@{ExpandCollapseState=[Windows.Automation.ExpandCollapseState]::Collapsed}};$p|Add-Member ScriptMethod Invoke {$script:RawCount++};$p|Add-Member ScriptMethod Expand {$script:RawCount++};$p|Add-Member ScriptMethod Collapse {$script:RawCount++};$p}
$script:Row=[pscustomobject]@{Current=[pscustomobject]@{ControlType=[Windows.Automation.ControlType]::ListItem}}
$script:Root=[pscustomobject]@{};$script:Root|Add-Member ScriptMethod FindAll {param($Scope,$Condition) @($script:Row)}
function Get-R4Main {$script:Root};function Get-R12Area([string]$Area,$Main){$script:Root};function Find-R4Element($Root,[string]$Pattern,[string]$Type){$script:Button}
$result=$null;$failure=$null;try{switch(${quote(name)}){'Invoke-R12Page'{$result=Invoke-R12Page '复核结果'};'Expand-R12Summary'{$result=Expand-R12Summary '^调整跨文件分组$'};'Revoke-R12ManualRule'{$result=Revoke-R12ManualRule 'fixture-rule' 'fixture-revoke'}}}catch{$failure=$_.Exception.Message}
[ordered]@{result=$result;failure=$failure;gateCount=$script:GateCount;rawCount=$script:RawCount;intentCount=$script:IntentCount;controlType=$script:Type}|ConvertTo-Json -Depth 8`);
}
for(const name of ['Invoke-R12Page','Expand-R12Summary','Revoke-R12ManualRule'])for(const status of ['BLOCKED','SUBMISSION_UNKNOWN'])test(`${name} delegates ${status} to the shared gate without a raw action`,{skip:process.platform!=='win32'},t=>{
 const r=wrapperFixture(t,name,status);assert.equal(r.failure,null);assert.equal(r.result.status,status);assert.equal(r.gateCount,1);assert.equal(r.rawCount,0);assert.equal(r.intentCount,0);if(name==='Invoke-R12Page')assert.equal(r.controlType,'Hyperlink');
});
