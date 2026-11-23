import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {transition} from '../../artifacts/WB-08/r4-round18-20261123-31/checks.mjs';
import {previewSettlementGoals,requestBudgetMs,steps,timing} from '../../artifacts/WB-08/r4-round18-20261123-31/plan.mjs';

const current=new URL('../../artifacts/WB-08/r4-round18-20261123-31/',import.meta.url);
const prior=new URL('../r4-round18-20261123-30/',current);
const read=(base,leaf)=>JSON.parse(readFileSync(new URL(leaf,base)));
const quote=value=>"'"+value.replaceAll("'","''")+"'";
const windows=process.platform==='win32';
const settled=goal=>({goal,resultShown:true,busy:false,controlEnabled:true,alertCount:0});
const response=id=>{
  const {sequence}=read(prior,'execution-verification.json');
  return read(prior,'state/main/response-'+sequence[id]+'.json').report;
};

test('a complete batch waits for the terminal 02 UI before advancing',()=>{
  const finished=response('observe-parse');
  const activeStatus='正在批量解析；切换页面后任务仍会继续。';
  assert.equal(finished.materials.flatMap(row=>row.routes).length,6);
  assert.equal(transition('observe-parse',finished),'advance');
  assert.equal(transition('observe-parse',{...finished,status:[activeStatus]}),'observe');
  assert.equal(transition('observe-parse',{...finished,status:[...finished.status,activeStatus]}),'observe');
  assert.equal(transition('observe-parse',{...finished,cancelControl:[{enabled:true}]}),'observe');
});

test('all preview writes require the right idle readback and enough host time to receive it',()=>{
  const invocation=response('step05-readiness');
  assert.throws(()=>transition('step05-readiness',invocation),/R18_PREVIEW_SETTLEMENT_REQUIRED/u);
  for(const [id,goal] of Object.entries(previewSettlementGoals)){
    const step=steps.find(row=>row.id===id);
    assert.equal(requestBudgetMs(step),1_320_000,id);
    const receipt=response(id);
    assert.equal(transition(id,{...receipt,settled:settled(goal)}),'advance');
    assert.throws(()=>transition(id,{...receipt,settled:{...settled(goal),busy:true}}),/R18_PREVIEW_SETTLEMENT_REQUIRED/u);
    assert.throws(()=>transition(id,{...receipt,settled:{...settled(goal),resultShown:false}}),/R18_PREVIEW_SETTLEMENT_REQUIRED/u);
  }
  assert.equal(requestBudgetMs({id:'step04-manual-revoke'}),930_000);
  assert.equal(requestBudgetMs({id:'step06-publish'}),720_000);
  assert.equal(requestBudgetMs({id:'step07-v2-plan'}),1_320_000);
  assert.equal(timing.mainExecutionLimitHours,72);
  const revoked=response('step04-manual-revoke');
  assert.throws(()=>transition('step04-manual-revoke',revoked),/R18_PREVIEW_SETTLEMENT_REQUIRED/u);
  assert.equal(transition('step04-manual-revoke',{...revoked,settled:settled('review-idle')}),'advance');
  for(const page of [1,2]){
    const id='step05-page'+page+'-into-view';
    const visible=response(id);
    assert.equal(transition(id,visible),'advance');
    assert.throws(()=>transition(id,{...visible,offscreen:true}));
  }
});

function runPowerShell(body,timeout=15_000){
  const runner=fileURLToPath(new URL('payload/runner/',current));
  const prelude=String.raw`
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
if($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1){throw 'POWERSHELL_51_REQUIRED'}
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
$RunDir=${quote(runner)}
foreach($file in 'controls.ps1','review-ui.ps1','preview-ui.ps1','fault.ps1'){
 $ast=[scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir $file),[Text.Encoding]::UTF8)).Ast
 foreach($fn in $ast.FindAll({param($item) $item -is [Management.Automation.Language.FunctionDefinitionAst]},$false)){
  . ([scriptblock]::Create($fn.Extent.Text))
 }
}
$stepProgress=@{phase='preview-entry';readbackFacts=@{}}
$config=[IO.File]::ReadAllText((Join-Path $RunDir 'runner-config.json'))|ConvertFrom-Json
`;
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
    Buffer.from(prelude+body,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout});
  assert.equal(result.status,0,result.error?.message??result.stderr);
  return JSON.parse(result.stdout);
}

test('PowerShell waits through stale, busy and disabled readiness samples and submits only once', {skip:!windows},()=>{
  const actual=runPowerShell(String.raw`
$mock=@{reads=0;invokes=0;oldReady=$false}
$window=[pscustomobject]@{}
$window|Add-Member ScriptMethod FindAll {}
function Assert-R18ActiveCase {@{product=@{mainPid=1}}}
function Get-R18BoundMain {$window}
function Get-R18Area {$window}
function Wait-R18Control {$true}
function Get-R18PreviewRows {
 $mock.reads++
 @{name='复核就绪检查';type='Button';enabled=($mock.reads -notin 3,4)}
 @{name='该结果只说明当前案件条件；发布前仍会重新校验。';type='Text'}
 if($mock.reads -eq 3){@{name='正在核对案件盘上状态…';type='Text'}}
 if($mock.oldReady -or $mock.reads -ge 4){@{name='当前案件复核检查通过';type='Text'}}
 else{@{name='仍有复核阻断';type='Text'}}
}
function Invoke-R18Button($Pattern,$ActionId){
 $mock.invokes++
 @{status='INVOKED';submitted=$true;actionId=$ActionId}
}
$report=Invoke-R18PreviewAction readiness
$readCount=$mock.reads
$mock.oldReady=$true
try{Invoke-R18PreviewAction readiness;throw 'EXPECTED_STALE_RESULT_REFUSAL'}
catch{$stale=(Get-R18StepFault $_ 'step05-readiness').code}
@{report=$report;readCount=$readCount;invokes=$mock.invokes;stale=$stale}|ConvertTo-Json -Depth 8 -Compress
`);
  assert.equal(actual.readCount,6);
  assert.equal(actual.invokes,1);
  assert.equal(actual.stale,'R18_PREVIEW_RESULT_ALREADY_PRESENT');
  assert.deepEqual(actual.report.settled,settled('readiness'));
  assert.equal(transition('step05-readiness',actual.report),'advance');
});

test('PowerShell keeps only parenthesized ASCII release-error codes from alert nodes', {skip:!windows},()=>{
  const actual=runPowerShell(String.raw`
$alert=[pscustomobject]@{Current=@{Name='中文私人样本（Z_LAST） (xxlower) (TEST-PRIVATE) (AB)';IsPassword=$false}}
$alert|Add-Member ScriptMethod FindAll {
 [pscustomobject]@{Current=@{Name='合成素材（LOCK_BUSY）(ALPHA_01)（测试文字）(LOCK_BUSY) FREE_CODE';IsPassword=$false}}
 [pscustomobject]@{Current=@{Name='(PASSWORD_TOKEN)';IsPassword=$true}}
}
$panel=[pscustomobject]@{alert=$alert}
$panel|Add-Member ScriptMethod FindAll {
 param($scope,$condition)
 if($condition -is [Windows.Automation.PropertyCondition] -and $condition.Value -ceq 'release-error'){$this.alert}
}
function Get-R18BoundMain {$panel}
function Get-R18Area {$panel}
function Get-R18PreviewRows {}
Set-R18StepPhase 'release-ready'
try {Wait-R18EngineControl '发布当前计划' @{product=@{}};throw 'EXPECTED_ALERT'}
catch {$fault=Get-R18StepFault $_ 'step06-publish'}
Set-R18ReadbackFacts @{engineAlertCodes=@('BETA_2','小李（INVALID_CODE）','BETA_2','A','lower',' XI_CODE ')}
$filtered=Get-R18ReadbackDiagnostics 'release-ready'
$alert.Current.Name='没有合规错误码'
$alert|Add-Member ScriptMethod FindAll {} -Force
try {Wait-R18EngineControl '发布当前计划' @{product=@{}};throw 'EXPECTED_ALERT'}
catch {$emptyFault=Get-R18StepFault $_ 'step06-publish'}
@{fault=$fault;filtered=$filtered;emptyFault=$emptyFault}|ConvertTo-Json -Depth 8 -Compress
`);
  assert.equal(actual.fault.code,'R18_ENGINE_PRODUCT_ALERT');
  assert.deepEqual(actual.fault.readbackDiagnostics.engineAlertCodes,['ALPHA_01','LOCK_BUSY','Z_LAST']);
  assert.deepEqual(actual.filtered.engineAlertCodes,['BETA_2']);
  assert.deepEqual(actual.emptyFault.readbackDiagnostics.engineAlertCodes,[]);
  assert.doesNotMatch(JSON.stringify(actual),/中文|私人|合成素材|TEST-PRIVATE|PASSWORD_TOKEN|FREE_CODE|小李|lower|合规/u);
});

test('real Chromium waits for the RegionPlanPanel readiness result and safely reads a release alert', {
  skip:!windows||process.env.WB08_RUN_R431_UIA!=='1',timeout:60_000,
},async()=>{
  const electron=(await import('electron')).default;
  const parent=realpathSync(tmpdir());
  const directory=mkdtempSync(join(parent,'wb08-r431-preview-'));
  const entry=fileURLToPath(new URL('fixtures/wb08-r4-round18-31-chromium.cjs',import.meta.url));
  const env={...process.env};
  delete env.ELECTRON_RUN_AS_NODE;
  const browser=spawn(electron,[entry,directory],{env,windowsHide:true,stdio:['ignore','ignore','pipe']});
  const exited=new Promise(resolve=>browser.once('exit',resolve));
  let error='';
  browser.stderr.setEncoding('utf8').on('data',value=>{error+=value;});
  const signal=()=>{if(!existsSync(join(directory,'done')))writeFileSync(join(directory,'done'),'');};
  try{
    const ownerPath=join(directory,'owner.json');
    for(let tries=0;tries<100&&!existsSync(ownerPath)&&browser.exitCode===null;tries++)await delay(100);
    assert.ok(existsSync(ownerPath),error);
    const owner=JSON.parse(readFileSync(ownerPath,'utf8'));
    const actual=runPowerShell(String.raw`
$life=@{active=$true;anchor=@{mainPid=${owner.pid};handle=${owner.handle};startedUtc='fixture'}}
$scope=@{product=(Get-R18LiveProductBinding)}
function Assert-R18ActiveCase {$scope}
function Get-R18Main {[Windows.Automation.AutomationElement]::FromHandle([intptr]${owner.handle})}
function Invoke-R18Button($Pattern,$ActionId,$Area){
 $control=Find-R18Element (Get-R18Area $Area) $Pattern Button
 (Get-R18ActionPattern $control 'Invoke').Invoke()
 @{status='INVOKED';submitted=$true;actionId=$ActionId}
}
$blocked=Invoke-R18PreviewAction readiness 'step05-unconfirmed-check'
$elapsed=[Diagnostics.Stopwatch]::StartNew()
$ready=Invoke-R18PreviewAction readiness
$readyTime=$elapsed.ElapsedMilliseconds
Set-R18StepPhase 'release-ready'
try{Wait-R18EngineControl '发布当前计划' $scope;throw 'EXPECTED_ALERT'}
catch{$fault=Get-R18StepFault $_ 'step06-publish'}
@{blocked=$blocked;ready=$ready;readyMs=$readyTime;fault=$fault}|ConvertTo-Json -Depth 8 -Compress
`,20_000);
    assert.deepEqual(actual.blocked.settled,settled('unconfirmed'));
    assert.deepEqual(actual.ready.settled,settled('readiness'));
    assert.ok(actual.readyMs>=950,JSON.stringify(actual));
    assert.equal(actual.fault.code,'R18_ENGINE_PRODUCT_ALERT');
    assert.deepEqual(actual.fault.readbackDiagnostics.engineAlertCodes,['RUNTIME_BUSY','Z_SYNTHETIC_1']);
    assert.doesNotMatch(JSON.stringify(actual),/合成敏感文字|FAKE_CODE|mixed_case/u);
    signal();
    assert.equal(await exited,0,error);
    assert.deepEqual(JSON.parse(readFileSync(join(directory,'result.json'),'utf8')),['review.readiness','review.readiness']);
    console.log(JSON.stringify({chromium:owner.chromium,readinessMs:actual.readyMs}));
  }finally{
    if(browser.exitCode===null){signal();await exited;}
    assert.equal(dirname(realpathSync(directory)),parent);
    rmSync(directory,{recursive:true,force:true});
  }
});
