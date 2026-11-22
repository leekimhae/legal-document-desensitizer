import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const repo=new URL('../../',import.meta.url);
const root=new URL('artifacts/WB-08/r4-round18-20261122-20/',repo);
const prior=new URL('artifacts/WB-08/r4-round18-20261122-19/',repo);
const runner=new URL('payload/runner/',root);
const read=(name,base=runner)=>readFileSync(new URL(name,base),'utf8');
const quote=value=>"'"+value.replaceAll("'","''")+"'";
const psFile=name=>quote(fileURLToPath(new URL(name,runner)));
function runPowerShell(script){
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
    {encoding:'utf8',windowsHide:true,timeout:20000});
  assert.equal(result.status,0,result.error?.message??result.stderr);
  return JSON.parse(result.stdout);
}

test('request 52 uses the quick keep button and guards one write despite a prior summary intent',
  {skip:process.platform!=='win32'},()=>{
  const result=runPowerShell(String.raw`
$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$stage=@{id='step04-name-keep'};$stepProgress=@{phase='execute'}
$events=[Collections.Generic.List[string]]::new();$script:summaryOpen=$true;$script:keep=$false
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText(${psFile('step4-ui.ps1')},[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'PS_PARSE'}
foreach($fn in $ast.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst]},$true)){
 . ([scriptblock]::Create($fn.Extent.Text))
}
function Set-R18StepPhase($Phase){$stepProgress.phase=$Phase}
function Wait-R18Control {}
function Expand-R18Summary($Pattern,$Expanded){
  if($Pattern -like '*撤销已有决定*'){
    if($Expanded -and !$script:summaryOpen){throw 'R18_ACTION_INTENT_EXISTS'}
    $script:summaryOpen=$Expanded
  }
  @{status='ALREADY_SET'}
}
function Set-R18Choice($Field,$Option,$Area){
  if($Field -ceq '操作'){$script:summaryOpen=$false;Expand-R18Summary '指定代称或撤销已有决定' $true}
  $events.Add('choose:'+ $Field)
}
function Set-R18Edit {$events.Add('set-actor')}
function Get-R18Area { 'fixture-root' }
function Find-R18Element {throw 'unexpected combobox readback'}
function Get-R18View {
  $choice=if($script:keep){'保留原文'}else{'撤销当前决定'}
  @{rows=@(@{type='Text';name='本次选择：'},@{type='Text';name=$choice},@{type='Text';name='；点击下方按钮后保存。'});errors=@()}
}
function Get-R18PanelTexts { (Get-R18View).rows.name -join '' }
function Read-R18FieldValue($FieldName,$AreaName,$TypeName='ComboBox'){
  if($FieldName -ceq '复核行'){return 'fixture-row'}
  if($FieldName -ceq '操作人标识'){return 'WB08-final-001'}
  throw 'unexpected advanced control readback'
}
function Invoke-R18Button($Pattern,$ActionId,$Area,[scriptblock]$BeforeInvoke){
  if($Pattern -ceq '^保留原文$'){$script:keep=$true;$script:summaryOpen=$false;$events.Add('quick-keep')}
  if($Pattern -ceq '^确认并写入这处决定$'){
    if($BeforeInvoke){. $BeforeInvoke}
    $events.Add('write')
  }
  @{status='INVOKED';submitted=$true;actionId=$ActionId}
}
$result=$null;$failure=$null
try{
  $prepared=Prepare-R18RowDecision -RowOption 'fixture-row' -KindOption '保留原文'
  $result=Submit-R18RowDecision -RowOption 'fixture-row' -KindOption '保留原文' -ActionId $stage.id
}catch{$failure=$_.Exception.Message}
@{result=$result.status;failure=$failure;events=@($events);summaryOpen=$script:summaryOpen}|ConvertTo-Json -Depth 6`);
  assert.equal(result.failure,null);
  assert.equal(result.result,'SUBMITTED');
  assert.deepEqual(result.events,['choose:复核行','quick-keep','set-actor','write']);
  assert.equal(result.summaryOpen,false);
});

test('the archived last target and old intent use the same run-wide summary key',()=>{
  const dir='state/main/final-readback-files/';
  const diagnostic=JSON.parse(read(dir+'step03-visibility-position-20261122T1446179439808Z.json',prior));
  const key=createHash('sha256').update(diagnostic.target+'|True').digest('hex').slice(0,16);
  const intent=JSON.parse(read(dir+'step03-summary-'+key+'.intent.json',prior));
  assert.deepEqual([diagnostic.position.status,intent.control,intent.actionId],['READY','指定代称或撤销已有决定','step03-summary-3137040b585991dd']);
  const raw=read('desktop/renderer/src/CaseReviewActionsPanel.tsx',repo);
  assert.match(raw,/data-review-quick-kind="keep"[\s\S]*onClick=\{\(\) => setKind\('keep'\)\}>保留原文/u);
  assert.match(raw,/<details className="advanced-tools" open=\{kind === 'edit' \|\| kind === 'revoke'\}>/u);
  assert.match(read('review-ui.ps1'),/\$ActionId=\$stage\.id\+'-summary-'/u);
  assert.doesNotMatch(read('review-ui.ps1'),/\$Field -ceq '操作'[^\n]+保留原文/u);
});

test('the exception mapper retains a fixed phase and code without including case data',
  {skip:process.platform!=='win32'},()=>{
  const result=runPowerShell(String.raw`
$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
. ([scriptblock]::Create([IO.File]::ReadAllText(${psFile('fault.ps1')},[Text.Encoding]::UTF8)))
$config=@{steps=@(@{id='step04-name-keep'})};$stepProgress=@{phase='execute'}
Set-R18StepPhase 'row-readback'
$first=try{throw 'R18_QUICK_DECISION_READBACK'}catch{Get-R18StepFault $_ 'step04-name-keep'}
$second=try{
 $bad=[InvalidOperationException]::new('PRIVATE_CASE_CANARY')
 $bad.Data['R18Phase']='PRIVATE_CASE_CANARY';throw $bad
}catch{Get-R18StepFault $_ 'step04-name-keep'}
$stepProgress.phase='PRIVATE_CASE_CANARY'
$third=try{throw 'R18_ACTION_INTENT_EXISTS'}catch{Get-R18StepFault $_ 'PRIVATE_CASE_CANARY'}
@($first,$second,$third)|ConvertTo-Json -Depth 5`);
  assert.deepEqual(result.map(row=>[row.stage,row.phase,row.code]),[
    ['step04-name-keep','row-readback','R18_QUICK_DECISION_READBACK'],
    ['step04-name-keep','row-readback','R18_UNCLASSIFIED_EXCEPTION'],
    ['REQUEST','execute','R18_ACTION_INTENT_EXISTS'],
  ]);
  for(const row of result)assert.deepEqual(Object.keys(row),['stage','phase','code','exceptionType','hresult']);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE_CASE_CANARY/u);
});

test('a batch apply binds the selected category and exact plan count before one write',
  {skip:process.platform!=='win32'},()=>{
  const result=runPowerShell(String.raw`
$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText(${psFile('step4-ui.ps1')},[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'PS_PARSE'}
$target=$ast.Find({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq 'Invoke-R18BatchStep'},$true)
. ([scriptblock]::Create($target.Extent.Text))
$script:calls=0;$script:phase=$null;$script:count=2;$script:category='企业名称'
function Set-R18StepPhase($Phase){$script:phase=$Phase}
function Assert-R18BatchSelection($Category){if($Category -cne $script:category){throw 'R18_BATCH_SELECTION_CHANGED'}}
function Read-R18FieldValue {'WB08-final-001'}
function Get-R18PanelTexts {'计划影响 '+$script:count+' 处，已生效 1 处。行 → confirm 【企业1】 行→confirm【企业2】'}
function Invoke-R18Button($Pattern,$ActionId,$Area,[scriptblock]$BeforeInvoke){
 & $BeforeInvoke
 $script:calls++
 @{status='INVOKED';actionId=$ActionId}
}
$ok=Invoke-R18BatchStep apply 'fixture-apply' '企业名称'
$script:count=3
$countFailure=try{Invoke-R18BatchStep apply 'other-count' '企业名称'}catch{$_.Exception.Message}
$script:category='电子邮箱'
$selectionFailure=try{Invoke-R18BatchStep apply 'other-selection' '企业名称'}catch{$_.Exception.Message}
@{ok=$ok.status;calls=$script:calls;phase=$script:phase;countFailure=$countFailure;selectionFailure=$selectionFailure}|ConvertTo-Json`);
  assert.deepEqual(result,{ok:'INVOKED',calls:1,phase:'batch-readback',countFailure:'R18_BATCH_PLAN_UNVERIFIED',
    selectionFailure:'R18_BATCH_SELECTION_CHANGED'});
});

test('B04 manual checks and B05 to B09 UI contracts follow the renderer and keep operator checkpoints',async()=>{
  const {steps}=await import(new URL('plan.mjs',root));
  const ids=steps.map(step=>step.id);
  const before=(a,b)=>assert.ok(ids.indexOf(a)>=0&&ids.indexOf(a)<ids.indexOf(b),a+' before '+b);
  for(const [a,b] of [['step05-plan','step05-render'],['step05-render','step05-text'],['step06-reviewer','step06-publish'],
    ['b07-v1-before-switch-ui','step07-v2-publish'],['step08-status','step08-create'],['step08-warnings','step08-actor'],
    ['step08-actor','step08-confirm-warnings'],['step09-sign-tab','step09-current'],['step09-recovery-tab','step09-audit']])before(a,b);
  const src=name=>read('desktop/renderer/src/'+name+'.tsx',repo);
  assert.match(src('RegionPlanPanel'),/disabled=\{disabled \|\| busy \|\| !finalPlan\}>核对当前文本预览/u);
  assert.match(src('ReleasePanel'),/!plan\?\.publishable \|\| !reviewer\.trim\(\)/u);
  assert.match(src('ReleasePanel'),/<label>操作人标识<input value=\{reviewer\}/u);
  assert.match(src('MappingVaultPanel'),/status\?\.state !== 'missing' \|\| !status\.resolutionDigest/u);
  assert.match(read('step07-v2-plan.ps1'),/Set-R18Edit '\^复核人标识\$'[\s\S]*Invoke-R18LaterAction '检查发布计划'/u);
  assert.match(read('later-ui.ps1'),/Invoke-R18Button '\^导出材料'[\s\S]*-ControlType Hyperlink -GetCaseScope/u);
  assert.match(read('later-ui.ps1'),/Set-R18Edit '\^操作人标识\$'[^\n]*-GetCaseScope/u);
  assert.match(read('preview-ui.ps1'),/\$fresh=@\(Get-R18PublishConfirmation\)[\s\S]*R18_PUBLISH_DIALOG_DRIFT/u);
  assert.match(src('ManualWorkbenchPanel'),/<option key=\{document.documentId\} value=\{document.documentId\}>[\s\S]*\{document.documentId\}/u);
  assert.match(src('ManualRulePanel'),/data-revoke-rule=\{rule.ruleId\}[\s\S]*撤销这一条/u);
  assert.match(read('step04-manual-apply.ps1'),/-BeforeInvoke \{\s*Assert-R18ManualScope/u);
  assert.match(read('step04-manual-revoke.ps1'),/Revoke-R18ManualRule \$rule\.ruleId/u);
  const entry=read('src/runner.ps1',root);
  assert.match(entry,/\$stage\.id -ceq 'open-manual-load'\)\s+-and !\$stage\.witness/u);
  assert.match(entry,/正在读取本案材料与规则…/u);
  for(const id of ['b07-revoked-ui','b07-expired-ui','b07-superseded-ui','b07-server-audit','vault-created','recovery-evidence']){
    assert.equal(steps.find(step=>step.id===id)?.witness,true,id);
  }
});

test('the reopened case navigates into release before selecting its tab, with one navigation and one tab action',
  {skip:process.platform!=='win32'},()=>{
  const result=runPowerShell(String.raw`
$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText(${psFile('later-ui.ps1')},[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'PS_PARSE'}
$target=$ast.Find({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq 'Select-R18LaterTab'},$true)
. ([scriptblock]::Create($target.Extent.Text))
$stage=@{id='step09-sign-tab'};$script:mounted=$false;$events=[Collections.Generic.List[object]]::new()
function Get-R18Area($Area){if(!$script:mounted){throw 'R18_AREA_COUNT=0'}; $Area}
function Set-R18StepPhase($Phase){$events.Add($Phase)}
function Get-R18LaterButtonScope {@{workspaceId='bound';product=@{mainPid=42;handle=800}}}
function Wait-R18Control($Pattern,$Area){
 if(!$script:mounted -or $Area -cne '受控发布'){throw 'BAD_SCOPE'}
 $events.Add('wait:'+ $Pattern)
}
function Invoke-R18Button($Pattern,$ActionId,$Area,[string]$ControlType,[scriptblock]$GetCaseScope,[switch]$AllowNoScrollPattern){
 $scope=& $GetCaseScope
 $events.Add(@($ActionId,$Pattern,$Area,$ControlType,$scope.product.mainPid))
 if($ControlType -ceq 'Hyperlink'){$script:mounted=$true}
 @{status='INVOKED'}
}
$result=Select-R18LaterTab '签署'
@{result=$result;events=@($events)}|ConvertTo-Json -Depth 8`);
  assert.deepEqual(result.result,{tab:'签署',businessAction:false});
  assert.deepEqual(result.events,['release-entry',['step09-sign-tab-enter-release','^导出材料',null,'Hyperlink',42],
    'wait:^签署$','release-tab',['step09-sign-tab','^签署$','受控发布','',42]]);
});
