import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const source=path.resolve('tools/wb08/r4-round17/initial-readiness.ps1'),q=v=>"'"+v.replaceAll("'","''")+"'";
function sample(){
 const rect={x:0,y:0,width:1000,height:800},target={x:30,y:50,width:200,height:30},startedUtc='2026-11-16T15:01:02.1234567Z';
 return {utc:'fixture',anchor:{mainPid:7100,startedUtc,session:1,receiptSha256:'a'.repeat(64)},context:{identity:String.raw`DESKTOP-NTBK127\小李`,session:1,elevated:false,psVersion:'5.1.26100.9818',apartment:'STA',effectivePolicy:'Restricted',processPolicy:null,scopes:['MachinePolicy','UserPolicy','Process','CurrentUser','LocalMachine'].map(scope=>({scope,policy:'Undefined'})),commandLine:'powershell.exe -NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand fixture'},product:{mainPid:7100,startedUtc,identity:String.raw`DESKTOP-NTBK127\小李`,session:1},mainPid:7100,mainRect:rect,fields:[{type:'ControlType.Edit',pid:7100,enabled:true,offscreen:false,readOnly:false,password:false,value:'',rect:target}],buttons:[{type:'ControlType.Button',pid:7100,enabled:false,offscreen:false,rect:target}],treeComplete:true,busy:[],errors:[],contextError:null,createIntentExists:false,parentIntentExists:false,positiveCaseExists:false};
}
function ps(body){
 assert(fs.existsSync(source),'R17 source required');const root=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-r17-ready-'));
 const code=`$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText(${q(source)},[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors);if($errors.Count){throw ($errors|Out-String)};foreach($f in @($ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true))){. ([scriptblock]::Create($f.Extent.Text))};$RunDir=${q(root)};${body}`;
 try{const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:15000});assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));}
 finally{const actual=fs.realpathSync(root);assert.equal(path.dirname(actual).toLowerCase(),fs.realpathSync(os.tmpdir()).toLowerCase());assert.match(path.basename(actual),/^wb08-r17-ready-/u);fs.rmSync(actual,{recursive:true,force:true});}
}
const verdict=s=>ps(`$s=${q(JSON.stringify(s))}|ConvertFrom-Json;Get-R17InitialVerdict $s|ConvertTo-Json -Depth 12`);
test('empty name is ready to fill only while create correctly remains disabled',()=>{const r=verdict(sample());assert.equal(r.status,'READY_TO_FILL');assert.equal(r.createButtonCondition,'DISABLED_EXPECTED_EMPTY_LABEL');});
test('only explicit initialization busy with measurable bound controls yields PENDING',()=>{const s=sample();s.busy=['正在处理工作区操作；目录选择可在系统对话框中取消。'];s.fields[0].enabled=false;const r=verdict(s);assert.equal(r.status,'PENDING_INITIAL_STATUS');});
test('a filled label requires the visible create button enabled',()=>{const s=sample();s.fields[0].value='fixture-case';s.buttons[0].enabled=true;assert.equal(verdict(s).status,'READY_TO_CREATE');});
for(const [name,change]of [
 ['no busy and field disabled',s=>{s.fields[0].enabled=false;}],['no busy and create disabled for filled label',s=>{s.fields[0].value='fixture';}],
 ['missing field',s=>{s.fields=[];}],['duplicate field',s=>{s.fields.push(s.fields[0]);}],['missing button',s=>{s.buttons=[];}],['duplicate button',s=>{s.buttons.push(s.buttons[0]);}],
 ['field PID drift',s=>{s.fields[0].pid=9999;}],['button PID drift',s=>{s.buttons[0].pid=9999;}],['main PID drift',s=>{s.mainPid=9999;}],['process start drift',s=>{s.product.startedUtc='2026-11-16T15:01:03.1234567Z';}],
 ['unmeasurable field',s=>{s.fields[0].rect.width=0;}],['unknown enabled state',s=>{s.fields[0].enabled=null;}],['unknown field value',s=>{s.fields[0].value=null;}],
 ['wrong ordinary identity',s=>{s.context.identity='fixture-admin';}],['elevated',s=>{s.context.elevated=true;}],['Bypass process policy',s=>{s.context.processPolicy='Bypass';}],
 ['product error',s=>{s.errors=['故障（WORKSPACE_INVALID）'];}],['create intent exists',s=>{s.createIntentExists=true;}],['parent intent exists',s=>{s.parentIntentExists=true;}],['positive case exists',s=>{s.positiveCaseExists=true;}],
])test('BLOCKED even with busy: '+name,()=>{const s=sample();if(!name.startsWith('no busy')){s.busy=['正在处理工作区操作'];s.fields[0].enabled=false;}change(s);assert.equal(verdict(s).status,'BLOCKED');});
test('an incomplete or unavailable tree cannot become PENDING or READY',()=>{for(const complete of [false,null]){const s=sample();s.treeComplete=complete;s.busy=['正在处理工作区操作'];assert.equal(verdict(s).status,'BLOCKED');}});
test('strict tree rejects truncation, stale or unknown nodes and foreign PID instead of dropping them',()=>{
 const r=ps(`$main=[pscustomobject]@{Current=[pscustomobject]@{ProcessId=7100}};function Element{[pscustomobject]@{Current=[pscustomobject]@{Name='fixture';ControlType=[pscustomobject]@{ProgrammaticName='ControlType.Text'};ProcessId=7100;IsPassword=$false;IsEnabled=$true;IsOffscreen=$false}}};$a=Element;$tree=Get-R17ReadinessTree $main 1800 {param($m)@($a,$a)};$rejected=0;foreach($mode in @('limit','stale','name','enabled','pid','password')){$element=Element;$reader={param($m)@($element)};switch($mode){limit{$reader={param($m)@(1..1801|ForEach-Object{$a})}}stale{$element=[pscustomobject]@{};$element|Add-Member ScriptProperty Current {throw 'STALE_UIA_FIXTURE'}}name{$element.Current.Name=$null}enabled{$element.Current.IsEnabled=$null}pid{$element.Current.ProcessId=9999}password{$element.Current.IsPassword=$true}};try{$null=Get-R17ReadinessTree $main 1800 $reader;throw 'INCOMPLETE_TREE_ACCEPTED'}catch{if($_.Exception.Message-eq'INCOMPLETE_TREE_ACCEPTED'){throw};$rejected++}};[ordered]@{complete=$tree.complete;count=$tree.count;rows=$tree.elements.Count;rejected=$rejected}|ConvertTo-Json`);assert.equal(r.complete,true);assert.equal(r.count,2);assert.equal(r.rows,2);assert.equal(r.rejected,6);
});
const treeFixture=`$main=[pscustomobject]@{Current=[pscustomobject]@{ProcessId=7100}};
function Element{[pscustomobject]@{Current=[pscustomobject]@{Name='fixture';ControlType=[pscustomobject]@{ProgrammaticName='ControlType.Text'};ProcessId=7100;IsPassword=$false;IsEnabled=$true;IsOffscreen=$false}}};$good=Element;$element=Element;`;
function treeObservation(change,reader='{param($m)@($good,$element)}'){
 return ps(`${treeFixture}${change};$diag=@{};$s=${q(JSON.stringify(sample()))}|ConvertFrom-Json;$s.treeComplete=$false;
 try{$tree=Get-R17ReadinessTree $main 1800 ${reader} $diag;$s.treeComplete=$tree.complete}catch{$s.contextError=$_.Exception.Message};
 $s|Add-Member NoteProperty treeDiagnostics $diag;Wait-R17InitialReadiness {$s} 25 1 ([pscustomobject]@{priorElapsedMs=0})|ConvertTo-Json -Depth 20`);
}
function assertBlockedObservation(r){
 assert.equal(r.status,'BLOCKED');assert.equal(r.observations,1);assert.equal(r.lastSample.treeComplete,false);
 for(const key of ['clicked','navigated','focused','intentWritten','caseCreated','parentCreated','productStarted','submitted'])assert.equal(r[key],false,key);
}
for(const [condition,change,property,clrType]of [
 ['PASSWORD_NOT_BOOL','$element.Current.IsPassword=1','IsPassword','System.Int32'],
 ['PASSWORD_TRUE','$element.Current.IsPassword=$true','IsPassword','System.Boolean'],
 ['NAME_NOT_STRING','$element.Current.Name=17','Name','System.Int32'],
 ['CONTROL_TYPE_NOT_STRING','$element.Current.ControlType.ProgrammaticName=17','ControlType.ProgrammaticName','System.Int32'],
 ['CONTROL_TYPE_PREFIX',"$element.Current.ControlType.ProgrammaticName='Other.Text'",'ControlType.ProgrammaticName','System.String'],
 ['PID_NOT_INTEGER',"$element.Current.ProcessId='7100'",'ProcessId','System.String'],
 ['PID_DIFFERS','$element.Current.ProcessId=9999','ProcessId','System.Int32'],
 ['ENABLED_NOT_BOOL','$element.Current.IsEnabled=0','IsEnabled','System.Int32'],
 ['OFFSCREEN_NOT_BOOL','$element.Current.IsOffscreen=0','IsOffscreen','System.Int32'],
])test('tree diagnostics identify a rejected node without weakening BLOCKED: '+condition,()=>{
 const r=treeObservation(change);assertBlockedObservation(r);const d=r.lastSample.treeDiagnostics;
 assert.equal(d.failedIndex,1);assert.equal(d.subCondition,condition);assert.equal(d.property,property);assert.equal(d.propertyTypes[property],clrType);
 assert.equal(d.enumeratedCount,2);assert.equal(d.readCount,1);assert.equal(d.complete,false);
 assert.equal(typeof d.errorType,'string');assert.equal(typeof d.hresult,'number');
});
for(const property of ['Current','Name'])test('tree diagnostics retain the original CLR ElementNotAvailableException from '+property,()=>{
 const change=`Add-Type -AssemblyName UIAutomationClient;Add-Type -AssemblyName UIAutomationTypes;
 Add-Type -ReferencedAssemblies ([Windows.Automation.ElementNotAvailableException].Assembly.Location) -TypeDefinition ${q(`public class UnavailableNode { public object Current { get { ${property==='Current'?'throw new System.Windows.Automation.ElementNotAvailableException("PRIVATE_GETTER_MESSAGE");':'return new UnavailableState();'} } } } public class UnavailableState { public bool IsPassword { get { return false; } } public object Name { get { throw new System.Windows.Automation.ElementNotAvailableException("PRIVATE_GETTER_MESSAGE"); } } }`)};
 $element=New-Object UnavailableNode`;
 const r=treeObservation(change);assertBlockedObservation(r);const d=r.lastSample.treeDiagnostics;
 assert.equal(d.failedIndex,1);assert.equal(d.subCondition,'PROPERTY_READ_FAILED');assert.equal(d.property,property);
 assert.equal(d.errorType,'System.Windows.Automation.ElementNotAvailableException');assert.equal(d.hresult,-2147220991);
 assert.doesNotMatch(JSON.stringify(r),/PRIVATE_GETTER_MESSAGE/u);
});
for(const message of ['PRIVATE_ENUMERATOR_MESSAGE','R17_READINESS_PRIVATE_CASE_NAME'])test('tree enumeration retains the CLR exception without provider message '+message,()=>{
 const r=treeObservation(`Add-Type -AssemblyName UIAutomationTypes;Add-Type -ReferencedAssemblies ([Windows.Automation.ElementNotAvailableException].Assembly.Location) -TypeDefinition ${q('public class UnavailableEnumerator { public object[] Read() { throw new System.Windows.Automation.ElementNotAvailableException("'+message+'"); } }')};$enumerator=New-Object UnavailableEnumerator`,'{param($m)$enumerator.Read()}');
 assertBlockedObservation(r);const d=r.lastSample.treeDiagnostics;
 assert.equal(d.stage,'ENUMERATE');assert.equal(d.failedIndex,null);assert.equal(d.errorType,'System.Windows.Automation.ElementNotAvailableException');assert.equal(d.hresult,-2147220991);
 assert.equal(JSON.stringify(r).includes(message),false);
});
function emptyFieldSample(change=''){
 const seed=q(JSON.stringify(sample()));return ps(`Add-Type -AssemblyName UIAutomationClient;Add-Type -AssemblyName UIAutomationTypes;$seed=${seed}|ConvertFrom-Json;$script:valueReads=0;
 $rect=[pscustomobject]@{X=30;Y=50;Width=200;Height=30};$script:candidate=[pscustomobject]@{Current=[pscustomobject]@{Name='fixture edit';ControlType=[Windows.Automation.ControlType]::Edit;ProcessId=7100;IsPassword=$false;IsEnabled=$false;IsOffscreen=$false;AutomationId='';ClassName='fixture-edit';FrameworkId='Chrome';BoundingRectangle=$rect}};
 $script:candidate.Current|Add-Member ScriptProperty Value {$script:valueReads++;throw 'PRIVATE_FIELD_VALUE'};
 $script:button=[pscustomobject]@{Current=[pscustomobject]@{ControlType=[Windows.Automation.ControlType]::Button;ProcessId=7100;IsEnabled=$false;IsOffscreen=$false;BoundingRectangle=$rect}};
 $script:main=[pscustomobject]@{Current=[pscustomobject]@{ProcessId=7100;BoundingRectangle=[pscustomobject]@{X=0;Y=0;Width=1000;Height=800}}};
 $script:main|Add-Member ScriptMethod FindAll {param($scope,$condition)if($condition-is[Windows.Automation.PropertyCondition]){if($condition.Property-eq[Windows.Automation.AutomationElement]::AutomationIdProperty){return @()};if($condition.Property-eq[Windows.Automation.AutomationElement]::NameProperty){return @($script:button)}};return @($script:candidate)};
 function Get-StepProcess{$seed.product};function Get-R17Main{$script:main};function Get-Process{param($Id)[pscustomobject]@{SessionId=1}};
 function Get-ExecutionPolicy{param([switch]$List)if($List){$seed.context.scopes|ForEach-Object{[pscustomobject]@{Scope=$_.scope;ExecutionPolicy=$_.policy}}}else{'Restricted'}};
 function Get-CimInstance{[CmdletBinding()]param($ClassName,$Filter)[pscustomobject]@{CommandLine=$seed.context.commandLine}};
 ${change};$captured=Read-R17InitialSample $seed.anchor;$captured.context=$seed.context;
 $result=Wait-R17InitialReadiness {$captured} 25 1 ([pscustomobject]@{priorElapsedMs=0});[ordered]@{result=$result;valueReads=$script:valueReads}|ConvertTo-Json -Depth 20`);
}
test('zero case-label matches retain only safe Edit candidates and remain BLOCKED',()=>{
 const r=emptyFieldSample();
 assert.equal(r.result.status,'BLOCKED');assert.ok(r.result.reasons.includes('CASE_FIELD_NOT_UNIQUE'));assert.deepEqual(r.result.lastSample.fields,[]);
 assert.equal(r.result.lastSample.treeComplete,true,JSON.stringify(r.result.lastSample));assert.equal(r.valueReads,0);const candidates=r.result.lastSample.fieldCandidates;
 assert.equal(candidates?.length,1);assert.deepEqual(candidates[0],{automationId:'',className:'fixture-edit',frameworkId:'Chrome',pid:7100,enabled:false,offscreen:false});
 assert.equal(r.result.lastSample.treeDiagnostics.complete,true);assert.doesNotMatch(JSON.stringify(r),/PRIVATE_FIELD_VALUE/u);
});
test('a failed tree keeps its diagnostic in the captured sample alongside safe candidates',()=>{
 const r=emptyFieldSample('$script:candidate.Current.Name=17');assertBlockedObservation(r.result);
 assert.equal(r.result.lastSample.treeDiagnostics.failedIndex,0);assert.equal(r.result.lastSample.treeDiagnostics.subCondition,'NAME_NOT_STRING');
 assert.equal(r.result.lastSample.fieldCandidates.length,1);assert.equal(r.valueReads,0);
});
test('candidate metadata cannot serialize an unexpected object containing a Value',()=>{
 const r=emptyFieldSample("$script:candidate.Current.AutomationId=[pscustomobject]@{Value='PRIVATE_METADATA_VALUE'}");
 assert.equal(r.result.status,'BLOCKED');assert.ok(r.result.reasons.includes('CASE_FIELD_NOT_UNIQUE'));
 assert.deepEqual(r.result.lastSample.fieldCandidates,[]);assert.equal(r.result.lastSample.fieldCandidateDiagnostics.subCondition,'CANDIDATE_METADATA_TYPE');
 assert.doesNotMatch(JSON.stringify(r),/PRIVATE_METADATA_VALUE/u);
});
test('bounded observation polls only PENDING and ends immediately on an unsafe state',()=>{
 const seed=q(JSON.stringify(sample()));const r=ps(`$script:read=0;function Sample{${'$s='+seed+'|ConvertFrom-Json;return $s'}};$r=Wait-R17InitialReadiness { $script:read++;$s=Sample;if($script:read-lt3){$s.busy=@('正在处理工作区操作');$s.fields[0].enabled=$false};$s } 2 1 ([pscustomobject]@{priorElapsedMs=0}) ;$r|ConvertTo-Json -Depth 16`);assert.equal(r.status,'READY_TO_FILL');assert.equal(r.observations,3);assert.equal(r.intentWritten,false);assert.equal(r.clicked,false);assert.equal(r.navigated,false);assert.equal(r.productStarted,false);
 const bad=ps(`$s=${seed}|ConvertFrom-Json;$s.fields[0].enabled=$false;Wait-R17InitialReadiness {$s} 25 1 ([pscustomobject]@{priorElapsedMs=0})|ConvertTo-Json -Depth 16`);assert.equal(bad.status,'BLOCKED');assert.equal(bad.observations,1);
});
test('a 30-second or aggregate budget overrun is FAIL, never PENDING or READY',()=>{
 const seed=q(JSON.stringify(sample()));const r=ps(`$s=${seed}|ConvertFrom-Json;$clock=[pscustomobject]@{ElapsedMilliseconds=30001};Wait-R17InitialReadiness {$s} 25 12 ([pscustomobject]@{priorElapsedMs=330000}) $clock|ConvertTo-Json -Depth 16`);assert.equal(r.status,'FAIL');assert.equal(r.reason,'OBSERVATION_EXCEEDED_30_SECONDS');
 const aggregate=ps(`$s=${seed}|ConvertFrom-Json;$clock=[pscustomobject]@{ElapsedMilliseconds=1};Wait-R17InitialReadiness {$s} 25 12 ([pscustomobject]@{priorElapsedMs=360000}) $clock|ConvertTo-Json -Depth 16`);assert.equal(aggregate.status,'FAIL');assert.equal(aggregate.reason,'TOTAL_READINESS_BUDGET_EXCEEDED');
});
test('the final elapsed measurement cannot report READY after crossing 30 seconds',()=>{
 const seed=q(JSON.stringify(sample()));const r=ps(`$s=${seed}|ConvertFrom-Json;$script:ticks=0;$clock=[pscustomobject]@{};$clock|Add-Member ScriptProperty ElapsedMilliseconds {$script:ticks++;if($script:ticks-ge6){30001}else{0}};Wait-R17InitialReadiness {$s} 25 1 ([pscustomobject]@{priorElapsedMs=0}) $clock|ConvertTo-Json -Depth 16`);assert.equal(r.status,'FAIL');assert.equal(r.reason,'OBSERVATION_EXCEEDED_30_SECONDS');assert.equal(r.elapsedMs,30001);
});
test('previous receipts must be contiguous PENDING observations of the identical startup and honest budgets',()=>{
 const anchor=sample().anchor,entry={kind:'R17_INITIAL_READINESS_OBSERVATION',run:'full17-20261116-01',status:'PENDING_INITIAL_STATUS',observationIndex:1,expectedLabel:'initial-casefield-readiness-observe-01',anchor,elapsedMs:25000,priorElapsedMs:0,totalElapsedMs:25000,clicked:false,navigated:false,focused:false,intentWritten:false,caseCreated:false,parentCreated:false,productStarted:false,submitted:false};
 const receipt={success:true,identity:String.raw`DESKTOP-NTBK127\小李`,elevated:false,session:1,expectedRemoteSha256:'b'.repeat(64),remoteSha256:'b'.repeat(64),output:[entry]};
 const r=ps(`$anchor=${q(JSON.stringify(anchor))}|ConvertFrom-Json;$original=${q(JSON.stringify(receipt))};$path=Join-Path $RunDir 'bridge-initial-casefield-readiness-observe-01.json';[IO.File]::WriteAllText($path,$original);$valid=Get-R17ReadinessBudget $anchor 2;$rejected=0;foreach($mode in @('ready','start','elapsed','sum','actuated','bridge')){$v=$original|ConvertFrom-Json;switch($mode){ready{$v.output[0].status='READY_TO_FILL'}start{$v.output[0].anchor.startedUtc='different'}elapsed{$v.output[0].elapsedMs=30001}sum{$v.output[0].totalElapsedMs=1}actuated{$v.output[0].intentWritten=$true}bridge{$v.success=$false}};[IO.File]::WriteAllText($path,($v|ConvertTo-Json -Depth 16));try{$null=Get-R17ReadinessBudget $anchor 2;throw 'UNSAFE_PREVIOUS_ACCEPTED'}catch{if($_.Exception.Message-eq'UNSAFE_PREVIOUS_ACCEPTED'){throw};$rejected++}};[IO.File]::WriteAllText($path,$original);try{$null=Get-R17ReadinessBudget $anchor 3;throw 'MISSING_RECEIPT_ACCEPTED'}catch{if($_.Exception.Message-eq'MISSING_RECEIPT_ACCEPTED'){throw};$rejected++};[IO.File]::WriteAllText((Join-Path $RunDir 'bridge-initial-casefield-readiness-observe-02.json'),$original);try{$null=Get-R17ReadinessBudget $anchor 2;throw 'EXISTING_CURRENT_ACCEPTED'}catch{if($_.Exception.Message-eq'EXISTING_CURRENT_ACCEPTED'){throw};$rejected++};[ordered]@{prior=$valid.priorElapsedMs;previous=$valid.previous.Count;rejected=$rejected}|ConvertTo-Json`);
 assert.equal(r.prior,25000);assert.equal(r.previous,1);assert.equal(r.rejected,8);
});
test('startup anchor comes from one real ordinary bridge window and the original command',()=>{
 const p=sample().product;const receipt={success:true,identity:p.identity,elevated:false,session:1,expectedRemoteSha256:'b'.repeat(64),remoteSha256:'b'.repeat(64),output:[{intent:{run:'full17-20261116-01',entry:String.raw`C:\fixture-install\start-portable.cmd`,launcher:String.raw`C:\Windows\System32\cmd.exe`,parameters:'/d /c start-portable.cmd',identity:p.identity},windows:[{Id:p.mainPid,SessionId:1,startedUtc:p.startedUtc}]}]};
 const r=ps(`$Install=${q(String.raw`C:\fixture-install`)};$original=${q(JSON.stringify(receipt))};$path=Join-Path $RunDir 'bridge-start-product.json';[IO.File]::WriteAllText($path,$original);$a=Get-R17ReadinessStartAnchor;$rejected=0;foreach($mode in @('two','old','time','command','elevated')){$v=$original|ConvertFrom-Json;switch($mode){two{$v.output[0].windows+=@($v.output[0].windows[0])}old{$v.output[0].intent.run='full16-20261116-01'}time{$v.output[0].windows[0].startedUtc='2026-11-16T15:01:02Z'}command{$v.output[0].intent.parameters='/c other.cmd'}elevated{$v.elevated=$true}};[IO.File]::WriteAllText($path,($v|ConvertTo-Json -Depth 16));try{$null=Get-R17ReadinessStartAnchor;throw 'UNSAFE_START_ACCEPTED'}catch{if($_.Exception.Message-eq'UNSAFE_START_ACCEPTED'){throw};$rejected++}};[ordered]@{pid=$a.mainPid;startedUtc=$a.startedUtc;rejected=$rejected}|ConvertTo-Json`);assert.equal(r.pid,7100);assert.equal(r.startedUtc,p.startedUtc);assert.equal(r.rejected,5);
});
test('source observes the six-material round17 library and contains no actuation or writes',()=>{
 const text=fs.readFileSync(source,'utf8');assert.match(text,/step1-lib\.ps1/u);assert.match(text,/Get-StepProcess[\s\S]*Get-R17Main[\s\S]*Get-R17ReadinessTree[\s\S]*Get-StepProcess[\s\S]*Get-R17Main/u);assert.doesNotMatch(text,/special-config|SpecialConfig|Step03Basic|Set-R17CaseLabel|Save-StepEvidence|CreateNew|Start-Process/u);
 const r=ps(`$bad=@($ast.FindAll({param($n)($n-is[Management.Automation.Language.InvokeMemberExpressionAst]-and$n.Member.Value-in@('Invoke','SetValue','SetFocus','SetForegroundWindow','SendWait','keybd_event','WriteAllText','WriteAllBytes','CreateDirectory'))-or($n-is[Management.Automation.Language.CommandAst]-and$n.GetCommandName()-in@('Start-Process','Set-Content','Out-File','New-Item','Save-StepEvidence'))},$true));[ordered]@{bad=$bad.Count;psMajor=$PSVersionTable.PSVersion.Major}|ConvertTo-Json`);assert.equal(r.bad,0);assert.equal(r.psMajor,5);
});
