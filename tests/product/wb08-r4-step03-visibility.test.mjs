import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const scripts=path.join(repo,'tools/wb08/r4-step03/scripts');
const quote=s=>"'"+s.replaceAll("'","''")+"'";
function run(t,scenario,entry='invoke'){
 for(const name of ['controls.ps1','review-ui.ps1','step03-assertions.ps1','load-policy.ps1','run-recognition-once.ps1'])assert.ok(fs.existsSync(path.join(scripts,name)),`canonical visibility implementation missing: ${name}`);
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-visible-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const legacy=process.env.WB08_VISIBILITY_BASELINE==='1';
 const review=legacy?path.join(repo,'artifacts/WB-08/r4-full-candidate-20261113/full12-20261115-01/tool-preparation/stopped-tools-snapshot/r4-full12-review'):scripts;
 const command=String.raw`
$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient;Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition 'namespace R4Ui { public static class Native { public static System.IntPtr GetForegroundWindow(){return new System.IntPtr(12);} public static bool SetForegroundWindow(System.IntPtr p){return true;} } public sealed class ThrowingScrollState { public double HorizontalScrollPercent {get {return 0;}} public double VerticalScrollPercent {get {throw new System.InvalidOperationException("PERCENT_READ_FAILED");}} } }'
$RunDir=${quote(root)};$script:Scenario=${quote(scenario)};$script:Entry=${quote(entry)};$script:Visible=$script:Scenario -in @('visible','zero-bounds','out-of-clip','focus-no-effect');$script:FocusName='';$script:Generation=0;$script:LatestByName=@{};$script:InvokeCount=0;$script:ScanCount=0;$script:PolicyLoaded=$false;$script:Events=[Collections.Generic.List[object]]::new()
function Import-Functions([string]$Path,[string[]]$Names){$tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($Path),[ref]$tokens,[ref]$errors);if($errors.Count){throw 'PARSE_ERRORS'};foreach($name in $Names){$f=@($ast.FindAll({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq $name},$true));if($f.Count -ne 1){throw ('FUNCTION_NOT_UNIQUE '+$name)};. ([scriptblock]::Create($f[0].Extent.Text))|Out-Null;Set-Item -Path ('function:script:'+ $name) -Value (Get-Item ('function:'+ $name)).ScriptBlock}}
Import-Functions ${quote(path.join(scripts,'controls.ps1'))} @('Get-R4VisibilitySnapshot','Resolve-R4VisibleButton','Find-R4Element')
Import-Functions ${quote(path.join(review,'review-ui.ps1'))} @('Save-R12Intent','Invoke-R12Button')
Import-Functions ${quote(path.join(review,'step03-assertions.ps1'))} @('Assert-R12ViewScope','Assert-R12UniqueButton','Assert-R12NoViewErrors','Assert-R12PolicyState','Save-R12GuardEvidence')
$script:Scope=[pscustomobject]@{workspaceId='00000000-0000-4000-8000-000000000001';product=@{mainPid=4242};materials=@(1..6)}
function Get-R12Scope {$script:Scope}
function Assert-R12ActiveCase {if($script:Scenario -eq 'wrongcase' -or ($script:Scenario -eq 'case-change-after-position' -and @($script:Events|Where-Object {$_ -like 'focus:*'}).Count)){throw 'R12_ACTIVE_CASE_NOT_READ_BACK'};$script:Scope}
function New-TestButton([string]$Name){
 $script:Generation++;$n=$script:Generation;$script:LatestByName[$Name]=$n;$isRun=$Name -ceq '运行本案识别';$isSave=$Name -ceq '保存类别选择';$off=if($isSave){$true}elseif($isRun){!$script:Visible}else{$false};$enabled=if($isSave){$false}elseif($isRun -and $script:Scenario -eq 'disabled'){$false}else{$true}
 $b=[pscustomobject]@{Generation=$n;Current=[pscustomobject]@{Name=$Name;AutomationId='test-'+$n;ClassName='test';IsPassword=$false;ControlType=[pscustomobject]@{ProgrammaticName='ControlType.Button'};IsEnabled=$enabled;IsOffscreen=$off;HasKeyboardFocus=($script:FocusName -ceq $Name);ProcessId=4242;BoundingRectangle=[pscustomobject]@{X=120.0;Y=$(if($off -or $script:Scenario -eq 'out-of-clip'){900.0}else{180.0});Width=$(if($script:Scenario -eq 'zero-bounds'){0.0}else{180.0});Height=32.0}}}
 $b|Add-Member ScriptMethod GetRuntimeId {return [int[]]@(1,$this.Generation)}
 $b|Add-Member ScriptMethod TryGetCurrentPattern {param($Pattern,[ref]$Value)
   if($Pattern.Id -ne [Windows.Automation.ScrollItemPattern]::Pattern.Id -or $script:Scenario -eq 'unsupported'){return $false}
   $p=[pscustomobject]@{};$p|Add-Member ScriptMethod ScrollIntoView {$script:Events.Add('scroll');if($script:Scenario -ne 'blocked'){$script:Visible=$true};if($script:Scenario -eq 'stale'){throw 'STALE_ELEMENT_AFTER_SCROLL'}};$Value.Value=$p;return $true
 }
 $b|Add-Member ScriptMethod SetFocus {$script:Events.Add('focus:'+ $this.Generation);if($script:Scenario -ne 'focus-no-effect'){$script:FocusName=$this.Current.Name};if($script:Scenario -eq 'unsupported'){$script:Visible=$true}}
 $b|Add-Member ScriptMethod GetCurrentPattern {param($Pattern)
   if($Pattern.Id -ne [Windows.Automation.InvokePattern]::Pattern.Id){throw 'UNEXPECTED_PATTERN'}
   $p=[pscustomobject]@{Generation=$this.Generation;Name=$this.Current.Name};$p|Add-Member ScriptMethod Invoke {if($this.Generation -ne $script:LatestByName[$this.Name]){throw 'STALE_OBJECT_INVOKED'};$script:InvokeCount++;$script:Events.Add('invoke:'+ $this.Generation);if($this.Name -ceq '运行本案识别'){$script:ScanCount++}else{$script:PolicyLoaded=$true};if($script:Scenario -eq 'invoke-error'){throw 'INVOKE_TRANSPORT_UNCERTAIN'}};return $p
 };return $b
}
$script:Main=[pscustomobject]@{Current=[pscustomobject]@{Name='卷宗工作台';ProcessId=4242;NativeWindowHandle=12;BoundingRectangle=[pscustomobject]@{X=100.0;Y=100.0;Width=800.0;Height=640.0}}}
$script:Main|Add-Member ScriptMethod FindAll {param($Scope,$Condition)
 $script:Events.Add('find');$buttons=@(New-TestButton '读取类别与本案识别状态';New-TestButton '保存类别选择');if($script:Scenario -ne 'missing'){$buttons+=@(New-TestButton '运行本案识别')};if($script:Scenario -in @('duplicate','duplicate-disabled')){$duplicate=New-TestButton '运行本案识别';if($script:Scenario -eq 'duplicate-disabled'){$duplicate.Current.IsEnabled=$false};$buttons+=@($duplicate)};return $buttons
}
function Get-R4Main {$script:Main}
function Get-R12View {
 if($script:Scenario -eq 'offscreen-final' -and @($script:Events|Where-Object {$_ -like 'focus:*'}).Count){$script:Visible=$false}
 $rows=@([ordered]@{name='选择类别并查看识别建议';type='Group';enabled=$true;offscreen=$false},[ordered]@{name='读取类别与本案识别状态';type='Button';enabled=$true;offscreen=$false},[ordered]@{name='保存类别选择';type='Button';enabled=$false;offscreen=$true})
 if($script:Scenario -ne 'missing'){$rows+=@([ordered]@{name='运行本案识别';type='Button';enabled=($script:Scenario -ne 'disabled');offscreen=(!$script:Visible)})};if($script:Scenario -eq 'duplicate'){$rows+=@($rows[-1])}
 [ordered]@{workspaceId=$script:Scope.workspaceId;hasScanReceipt=($script:Scenario -eq 'existing-scan');rows=$rows;errors=@()}
}
function Get-R12PolicyChoices {@(1..12|ForEach-Object {[ordered]@{label=('category-'+$_);state='On';enabled=$true}})}
function Get-R12ViewUntil([scriptblock]$Predicate,[int]$Seconds=35){$v=Get-R12View;if(!(& $Predicate $v)){throw 'TEST_APPEARANCE_WAIT_REJECTED_OFFSCREEN'};$v}
if($script:Scenario -eq 'existing-intent'){[IO.File]::WriteAllText((Join-Path $RunDir 'step03-recognition.intent.json'),'{}')}
$result=$null;$failure=$null
try{
 if($script:Entry -eq 'snapshot'){
  $script:Visible=$true;$script:FocusName='运行本案识别';$script:SnapshotTarget=New-TestButton '运行本案识别'
  $vertical=switch($script:Scenario){'percent-minus-one'{-1.0};'percent-nan'{[double]::NaN};'percent-infinity'{[double]::PositiveInfinity};'percent-null'{$null};'percent-too-large'{101.0};'percent-invalid-negative'{-2.0};default{25.0}}
  $state=[pscustomobject]@{HorizontalScrollPercent=0.0;VerticalScrollPercent=$vertical}
  if($script:Scenario -eq 'percent-throws'){$state=New-Object R4Ui.ThrowingScrollState}
  $script:ScrollState=$state
  $script:ScrollParent=[pscustomobject]@{Current=[pscustomobject]@{AutomationId='scroll-panel';ClassName='test-scroll';ControlType=[pscustomobject]@{ProgrammaticName='ControlType.Pane'};BoundingRectangle=[pscustomobject]@{X=100.0;Y=100.0;Width=300.0;Height=$(if($script:Scenario -eq 'percent-throws'){50.0}else{400.0})}}}
  $script:ScrollParent|Add-Member ScriptMethod TryGetCurrentPattern {param($Pattern,[ref]$Value) if($Pattern.Id -eq [Windows.Automation.ScrollPattern]::Pattern.Id){$Value.Value=[pscustomobject]@{Current=$script:ScrollState};return $true};return $false}
  $result=Get-R4VisibilitySnapshot $script:SnapshotTarget $script:Main -GetParent {param($Element) if([object]::ReferenceEquals($Element,$script:SnapshotTarget)){$script:ScrollParent}else{$null}}
 }
 elseif($script:Entry -eq 'resolve'){$result=Resolve-R4VisibleButton '^运行本案识别$'}
 elseif($script:Entry -eq 'invoke'){if(${legacy?'$true':'$false'}){$result=Invoke-R12Button '^运行本案识别$' 'step03-recognition'}else{$result=Invoke-R12Button '^运行本案识别$' 'step03-recognition' -EnsureVisible -BeforeInvoke {param($Scope) Assert-R12PolicyState (Get-R12View) $Scope @(Get-R12PolicyChoices) $false}}}
 elseif($script:Entry -eq 'policy-assert'){$script:Visible=$true;Assert-R12PolicyState (Get-R12View) $script:Scope @(Get-R12PolicyChoices);$result=@{status='ASSERTED'}}
 else{
  $file=Join-Path ${quote(review)} $(if($script:Entry -eq 'load-policy'){'load-policy.ps1'}else{'run-recognition-once.ps1'});$text=[IO.File]::ReadAllText($file)
  $text=[regex]::Replace($text,'(?m)^\. \(\[scriptblock\]::Create\(\[IO\.File\]::ReadAllText\(\(Join-Path \$RunDir ''(?:review-ui|step03-assertions)\.ps1''\)\)\)\)\s*$','')
  $result=& ([scriptblock]::Create($text))
 }
}catch{$failure=$_.Exception.Message}
$diagnostics=@(Get-ChildItem -LiteralPath $RunDir -Filter '*visibility*.json'|ForEach-Object {[IO.File]::ReadAllText($_.FullName)|ConvertFrom-Json})
[ordered]@{result=$result;failure=$failure;invokeCount=$script:InvokeCount;scanCount=$script:ScanCount;events=@($script:Events);intentFiles=@(Get-ChildItem -LiteralPath $RunDir -Filter '*.intent.json'|ForEach-Object {$_.Name});diagnostics=$diagnostics}|ConvertTo-Json -Depth 40 -Compress
`;
 const env={...process.env};delete env.PSExecutionPolicyPreference;
 const r=spawnSync(path.join(process.env.SystemRoot??'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-STA','-WindowStyle','Hidden','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],{encoding:'utf8',env,windowsHide:true,timeout:20000});
 assert.ifError(r.error);assert.equal(r.status,0,r.stderr);const outcome=JSON.parse(r.stdout.trim().replace(/^\uFEFF/u,''));
 if(legacy)console.log(JSON.stringify({legacy:true,scenario,entry,invokeCount:outcome.invokeCount,scanCount:outcome.scanCount,intentFiles:outcome.intentFiles,failure:outcome.failure,events:outcome.events}));
 return outcome;
}
test('already visible target invokes once after fresh scope and target check',t=>{const r=run(t,'visible');assert.equal(r.failure,null);assert.equal(r.result.status,'INVOKED');assert.equal(r.invokeCount,1);assert.equal(r.intentFiles.length,1);assert.ok(r.events.some(x=>x.startsWith('focus:')));});
test('ScrollIntoView and Focus each reacquire before invoking a fresh element once',t=>{const r=run(t,'scroll');assert.equal(r.failure,null);assert.equal(r.result.status,'INVOKED');assert.equal(r.invokeCount,1);const scroll=r.events.indexOf('scroll'),focus=r.events.findIndex(x=>x.startsWith('focus:')),invoke=r.events.findIndex(x=>x.startsWith('invoke:'));assert.ok(scroll>=0&&focus>scroll&&invoke>focus);assert.ok(r.events.slice(scroll+1,focus).includes('find'));assert.ok(r.events.slice(focus+1,invoke).includes('find'));});
test('persistent offscreen target returns BLOCKED with actual geometry and zero intent or Invoke',t=>{const r=run(t,'blocked');assert.equal(r.failure,null);assert.equal(r.result.status,'BLOCKED');assert.equal(r.result.canInvoke,false);assert.equal(r.result.submitted,false);assert.equal(r.result.policyValidationPassed,false);assert.equal(r.invokeCount,0);assert.equal(r.intentFiles.length,0);assert.ok(r.diagnostics.length>0);const d=r.diagnostics.at(-1);assert.ok(JSON.stringify(d).includes('viewport'));assert.ok(JSON.stringify(d).includes('900'));assert.ok(JSON.stringify(d).includes('运行本案识别'));});
for(const scenario of ['disabled','missing','duplicate','duplicate-disabled'])test(`${scenario} target never creates intent or invokes`,t=>{const r=run(t,scenario);assert.equal(r.invokeCount,0);assert.equal(r.intentFiles.length,0);assert.equal(r.result.status,'BLOCKED');});
test('wrong case remains a hard rejection with zero Invoke',t=>{const r=run(t,'wrongcase');assert.match(r.failure,/ACTIVE_CASE/u);assert.equal(r.invokeCount,0);assert.equal(r.intentFiles.length,0);});
test('a ScrollIntoView exception is BLOCKED even if the target became visible',t=>{const r=run(t,'stale');assert.equal(r.failure,null);assert.equal(r.invokeCount,0);assert.equal(r.intentFiles.length,0);assert.equal(r.result.status,'BLOCKED');assert.ok(JSON.stringify(r.diagnostics).includes('STALE_ELEMENT_AFTER_SCROLL'));assert.equal(r.events.some(x=>x.startsWith('focus:')),false);});
test('unsupported button ScrollItem is BLOCKED without substituting Focus for scrolling',t=>{const r=run(t,'unsupported');assert.equal(r.failure,null);assert.equal(r.invokeCount,0);assert.equal(r.intentFiles.length,0);assert.equal(r.result.status,'BLOCKED');assert.ok(JSON.stringify(r.diagnostics).includes('unsupported'));assert.equal(r.events.some(x=>x.startsWith('focus:')),false);});
test('Invoke exception after durable intent reports SUBMISSION_UNKNOWN without retry',t=>{const r=run(t,'invoke-error');assert.equal(r.failure,null);assert.equal(r.result.status,'SUBMISSION_UNKNOWN');assert.equal(r.invokeCount,1);assert.equal(r.intentFiles.length,1);});
test('passive disabled save button may be offscreen while the action target remains visible',t=>{const r=run(t,'visible','policy-assert');assert.equal(r.failure,null);assert.equal(r.result.status,'ASSERTED');assert.equal(r.invokeCount,0);});
test('load-policy waits for appearance then positions the run target before reporting policy ready',t=>{const r=run(t,'scroll','load-policy');assert.equal(r.failure,null);assert.equal(r.result.status,'POLICY_READ_ON02');assert.equal(r.invokeCount,1);assert.equal(r.scanCount,0);assert.ok(r.events.includes('scroll'));});
test('run entry positions before single scan submission and never navigates03',t=>{const r=run(t,'scroll','run');assert.equal(r.failure,null);assert.equal(r.result.status,'SUBMITTED_ON02_ONCE');assert.equal(r.scanCount,1);assert.equal(r.result.entered03,false);});
test('existing scan and existing intent keep recognition entry read-only',t=>{for(const s of ['existing-scan','existing-intent']){const r=run(t,s,'run');assert.equal(r.invokeCount,0);assert.equal(r.scanCount,0);}});
test('positioning returns only serializable data, never an element or pattern handle',t=>{const r=run(t,'scroll','resolve');assert.equal(r.failure,null);assert.equal(r.result.status,'READY');assert.doesNotMatch(JSON.stringify(r.result),/"(?:element|Current|Cached|pattern)"\s*:/u);});
for(const scenario of ['zero-bounds','out-of-clip','focus-no-effect'])test(`${scenario} never turns a successful method return into click permission`,t=>{const r=run(t,scenario);assert.equal(r.failure,null);assert.equal(r.result.status,'BLOCKED');assert.equal(r.invokeCount,0);assert.equal(r.intentFiles.length,0);});
test('case change after positioning still prevents the final intent and Invoke',t=>{const r=run(t,'case-change-after-position');assert.match(r.failure,/ACTIVE_CASE/u);assert.equal(r.invokeCount,0);assert.equal(r.intentFiles.length,0);});
test('position READY followed by offscreen before final acquisition returns latest geometry and no intent',t=>{const r=run(t,'offscreen-final');assert.equal(r.failure,null);assert.equal(r.result.status,'BLOCKED');assert.equal(r.invokeCount,0);assert.equal(r.intentFiles.length,0);assert.equal(r.result.diagnostic.snapshot.target.offscreen,true);assert.equal(r.result.diagnostic.snapshot.target.bounds.y,900);});
test('load-policy does not report success if the run button leaves the viewport after its policy read',t=>{const r=run(t,'offscreen-final','load-policy');assert.equal(r.failure,null);assert.equal(r.result.status,'BLOCKED');assert.equal(r.result.policyValidationPassed,false);assert.equal(r.scanCount,0);assert.equal(r.intentFiles.includes('step03-recognition.intent.json'),false);assert.equal(r.result.diagnostic.snapshot.target.bounds.y,900);});
for(const scenario of ['disabled','missing','duplicate','duplicate-disabled'])test(`run entry ${scenario} preserves geometry diagnostics and does not submit`,t=>{const r=run(t,scenario,'run');assert.equal(r.failure,null);assert.equal(r.result.status,'BLOCKED');assert.equal(r.scanCount,0);assert.equal(r.intentFiles.length,0);assert.ok(r.diagnostics.length>0);});
test('supported ScrollPattern reports each measured percentage axis including legal NoScroll minus one',t=>{
 const r=run(t,'percent-minus-one','snapshot');assert.equal(r.failure,null);assert.equal(r.result.viewport.status,'available');assert.equal(r.result.viewport.horizontalPercent.status,'available');assert.equal(r.result.viewport.horizontalPercent.value,0);assert.equal(r.result.viewport.verticalPercent.status,'available');assert.equal(r.result.viewport.verticalPercent.value,-1);assert.equal(r.result.clipSource,'nearest-scroll-container');
});
for(const scenario of ['percent-nan','percent-infinity','percent-null','percent-too-large','percent-invalid-negative'])test(`supported ScrollPattern ${scenario} is unavailable without inventing a percentage or losing valid geometry`,t=>{
 const r=run(t,scenario,'snapshot');assert.equal(r.failure,null);assert.equal(r.result.viewport.status,'available');assert.equal(r.result.viewport.bounds.status,'available');assert.equal(r.result.viewport.horizontalPercent.status,'available');assert.equal(r.result.viewport.horizontalPercent.value,0);assert.equal(r.result.viewport.verticalPercent.status,'unavailable');assert.equal(r.result.viewport.verticalPercent.value,null);assert.ok(r.result.viewport.verticalPercent.reason);assert.equal(r.result.clipSource,'nearest-scroll-container');assert.equal(r.result.available,true);
});
test('a throwing percent getter preserves the measured narrow scroll clip and cannot permit a click outside it',t=>{
 const r=run(t,'percent-throws','snapshot');assert.equal(r.failure,null);assert.equal(r.result.clipSource,'nearest-scroll-container');assert.equal(r.result.intersectsMeasuredClip,false);assert.equal(r.result.available,false);assert.equal(r.result.viewport.status,'available');assert.equal(r.result.viewport.bounds.height,50);assert.equal(r.result.viewport.horizontalPercent.status,'available');assert.equal(r.result.viewport.verticalPercent.status,'unavailable');assert.equal(r.result.viewport.verticalPercent.value,null);assert.match(r.result.viewport.verticalPercent.reason,/PERCENT_READ_FAILED/u);
});
