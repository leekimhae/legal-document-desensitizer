import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const source=name=>new URL(`../../artifacts/WB-08/r4-round18-20261122-11/src/${name}`,import.meta.url);
const quoted=url=>fileURLToPath(url).replaceAll("'","''");
const panel=name=>readFileSync(new URL(`../../desktop/renderer/src/${name}`,import.meta.url),'utf8');
const live='正在批量解析；切换页面后任务仍会继续。';
const importLink='添加材料 添加待处理的案件文件';
const recognizeLink='自动解析 点击开始，本机处理';
const busy='工作区正在处理另一项操作，请稍后重试。（BUSY）';

function powershell(body){
  const script=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
    . ([scriptblock]::Create([IO.File]::ReadAllText('${quoted(source('parse-ui.ps1'))}',[Text.Encoding]::UTF8)))
    ${body}
    'PASS'`;
  const output=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
    Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true});
  assert.match(output,/PASS/u);
}

test('R4-10 exact live lookup and enabled import control reject valid renderer states',()=>{
  assert.match(panel('RecognitionPanel.tsx'),/切换页面后任务仍会继续。[^\n]+已处理 \{completedCount\}\/\{batch.items.length\} 份/u);
  assert.match(panel('ImportPanel.tsx'),/const locked = disabled \|\| busy \|\| !workspace \|\| !verified/u);
  assert.match(panel('ImportPanel.tsx'),/data-action="select-files" disabled=\{locked\}/u);
  assert.match(panel('App.tsx'),/aria-current=\{item === stage \? 'step' : undefined\}/u);
  assert.match(panel('App.tsx'),/<strong>\{item.label\}<\/strong><small>\{item.note\}<\/small>/u);
  const old=new URL('../../artifacts/WB-08/r4-round18-20261122-10/payload/runner/step02-activate.ps1',import.meta.url);
  const activation=readFileSync(old,'utf8');
  assert(activation.includes(`Wait-Label '${live}'`));
  assert(activation.includes("Wait-StepControl '^选择文件$' Button"));
  assert.notEqual(`${live} 已处理 0/6 份`,live);
});

test('R4-11 invokes only once, proves an active batch, navigates through locked 01 and returns to the same 02',
  {skip:process.platform!=='win32'},()=>powershell(`
    function Check($actual,$expected){if($actual -cne $expected){throw "unexpected: $actual / $expected"}}
    $id='7b32367b-6c0e-4e90-91d5-16b79d132d0c';$progress=@{phase='binding'}
    foreach($importButtonPresent in $true,$false){
      $test=@{page='02';calls=@();writes=@{};confirmed=$false;stale=$true}
      function Row($name,$type,$enabled,$element){[pscustomobject]@{name=$name;type=$type;enabled=$enabled;element=$element}}
      function Read-R18ParseView {
        if($test.confirmed -and $test.stale){$test.stale=$false;throw [Windows.Automation.ElementNotAvailableException]::new()}
        $rows=@((Row "工作区编号：$id" 'Text' $true 'workspace'),(Row '${importLink}' 'Hyperlink' $true 'nav01'),
          (Row '${recognizeLink}' 'Hyperlink' $true 'nav02'))
        if($test.page -ceq '02'){
          $rows+=Row '批量解析案件材料' 'Text' $true 'header02'
          $rows+=Row '解析全部待处理（6）' 'Button' (!$test.confirmed) 'parse'
          if($test.confirmed){$rows+=Row '${live} 已处理 0/6 份' 'Text' $true 'live'}
        }else{
          $rows+=Row '导入案件材料' 'Text' $true 'header01'
          $rows+=Row '${busy}' 'Text' $true 'busy'
          if($importButtonPresent){$rows+=Row '选择文件' 'Button' $false 'import'}
        }
        [pscustomobject]@{utc=[DateTime]::UtcNow.ToString('o');elements=$rows}
      }
      function Invoke-StepElement($element){
        $test.calls+=@($element)
        switch($element){
          'parse' { Check $test.writes['step02-activation-intent.json'].intendedActivations 1; $test.confirmed=$true }
          'nav01' { $test.page='01' }
          'nav02' { $test.page='02' }
          default {throw 'unexpected activation'}
        }
      }
      function Save-StepEvidence($name,$record){$test.writes.Add($name,$record)}
      $result=Invoke-R18ParseActivation $id @('1','2','3','4','5','6') $progress
      Check ($test.calls -join ',') 'parse,nav01,nav02'
      Check $result.status 'RETURNED_TO_02';Check $result.workspaceId $id
      Check $test.writes.Count 2;Check $progress.phase 'receipt'
      Check $test.stale $false
    }
  `));

test('R4-11 rejects wrong workspace, ambiguous actions and non-BUSY product errors and keeps closed fault fields',
  {skip:process.platform!=='win32'},()=>powershell(`
    function Check($actual,$expected){if($actual -cne $expected){throw "unexpected: $actual / $expected"}}
    $id='7b32367b-6c0e-4e90-91d5-16b79d132d0c'
    $view=[pscustomobject]@{elements=@(@{name='导入案件材料';type='Text'},@{name='另一个内部错误（WORKSPACE_IO）';type='Text'})}
    $caught=$false
    try{Assert-R18ParseView $view $id -AllowImportBusy}catch{$caught=$true}
    Check $caught $true
    $view.elements=@(@{name='工作区编号：b7ca2367-ced1-4359-a11e-4c7d446f7a79';type='Text'})
    $caught=$false
    try{Assert-R18ParseView $view $id}catch{$caught=$true}
    Check $caught $true
    $view.elements=@(@{name='${importLink}';type='Hyperlink';enabled=$true;element='a'},@{name='添加材料';type='Hyperlink';enabled=$false;element='b'})
    $caught=$false
    try{Get-R18ParseAction $view 'Hyperlink' '^添加材料(?:\\s|$)'}catch{$caught=$true}
    Check $caught $true
    function Get-R18StepFault($record,$stage){@{stage=$stage;exceptionType=$record.Exception.GetType().FullName;hresult=$record.Exception.HResult}}
    foreach($stage in 'parse','observe-parse'){
      foreach($phase in 'invoke','live-signal','nav-01','wait-01','nav-02','wait-02','receipt'){
        try {throw 'customer text C:\\protected\\private.pdf'}catch{
          $fault=Get-R18ParseStepFault $_ $stage @{phase=$phase}
          $expected='R18_'+$stage.ToUpperInvariant().Replace('-','_')+'_'+$phase.ToUpperInvariant().Replace('-','_')+'_FAILED'
          Check $fault.code $expected;Check $fault.phase $phase
          if(($fault|ConvertTo-Json -Compress) -match 'customer|private'){throw 'raw error leaked'}
        }
      }
    }
  `));

test('a parse Invoke failure leaves one claim, stops before navigation and cannot be retried by the workflow',
  {skip:process.platform!=='win32'},()=>powershell(`
    $id='7b32367b-6c0e-4e90-91d5-16b79d132d0c'
    $progress=@{};$test=@{calls=0;writes=@{}}
    function Read-R18ParseView {
      [pscustomobject]@{elements=@(@{name="工作区编号：$id";type='Text'},@{name='批量解析案件材料';type='Text'},
        @{name='解析全部待处理（6）';type='Button';enabled=$true;element='parse'})}
    }
    function Save-StepEvidence($name,$record){$test.writes.Add($name,$record)}
    function Invoke-StepElement($element){$test.calls++;throw [InvalidOperationException]::new('private invoke error')}
    $caught=$false
    try{Invoke-R18ParseActivation $id @('1','2','3','4','5','6') $progress}catch{$caught=$true}
    if(!$caught -or $test.calls -ne 1 -or $test.writes.Count -ne 1 -or $progress.phase -cne 'invoke' -or
      $test.writes['step02-activation-intent.json'].intendedActivations -ne 1){throw 'invoke was repeated or incorrectly sequenced'}

    $clockState=@{now=0;reads=0};$caught=$false
    try {
      Wait-R18ParseRead -Read {$clockState.reads++;throw [Windows.Automation.ElementNotAvailableException]::new()} `+
        `-BudgetMs 325 -Clock {$clockState.now} -Pause {param($ms) $clockState.now+=$ms}
    } catch {$caught=$_.Exception.Message -ceq 'R18_PARSE_WAIT_EXPIRED'}
    if(!$caught -or $clockState.now -ne 325 -or $clockState.reads -ne 3){throw 'read timeout did not honor its budget'}
  `));

test('host parse receipt checks require the ordered same-workspace navigation proof and omit raw values',async()=>{
  const {transition}=await import(new URL('../../artifacts/WB-08/r4-round18-20261122-11/checks.mjs',import.meta.url));
  const workspaceId='7b32367b-6c0e-4e90-91d5-16b79d132d0c';
  const materialIds=Array.from({length:6},(_,i)=>`00000000-0000-0000-0000-00000000000${i+1}`);
  const activation={workspaceId,intendedActivations:1,materialIds,utc:'2026-11-22T02:42:50Z'};
  const navigation={status:'RETURNED_TO_02',workspaceId,activation,liveUtc:'2026-11-22T02:42:51Z',
    observedOn01:'2026-11-22T02:42:52Z',returnedAt:'2026-11-22T02:42:53Z'};
  assert.equal(transition('parse',navigation),'advance');
  const observed={workspaceSeen:true,page02:true,workspaceId,navigation,materials:materialIds.map(materialId=>({materialId,routes:[]}))};
  assert.equal(transition('observe-parse',observed),'observe');
  assert.throws(()=>transition('parse',{...navigation,returnedAt:'private path'}),{message:'R18_PARSE_RECEIPT_FAILED'});
  assert.throws(()=>transition('observe-parse',{...observed,workspaceId:'other private scope'}),{message:'R18_OBSERVE_PARSE_RECEIPT_FAILED'});
});

test('UIA action selection requires a visible control in the bound process and never reads a password name',
  {skip:process.platform!=='win32'},()=>powershell(`
    function FakeTyped($name,$id,$offscreen,$enabled){
      [pscustomobject]@{Name=$name;ProcessId=$id;IsOffscreen=$offscreen;IsEnabled=$enabled;IsPassword=$false;
          ControlType=@{ProgrammaticName='ControlType.Hyperlink'}}
    }
    $secret=[pscustomobject]@{IsPassword=$true}
    $secret | Add-Member ScriptProperty Name {throw 'password name accessed'}
    $root=[pscustomobject]@{items=@(
      @{Current=(FakeTyped '${importLink}' 78 $false $true);token='bound'},
      @{Current=(FakeTyped '${importLink}' 78 $true $true);token='offscreen'},
      @{Current=(FakeTyped '${importLink}' 79 $false $true);token='foreign'},
      @{Current=$secret;token='secret'},
      @{Current=(FakeTyped '${recognizeLink}' 78 $false $false);token='disabled'}
    )}
    $root | Add-Member ScriptMethod FindAll {$this.items}
    $life=@{pin=@{};anchor=@{handle=17;mainPid=78}}
    function Get-P3LiveGui($config,$pin,$handle,$sid,$api){if($handle -ne 17){throw 'wrong handle'};$root}
    $view=Read-R18ParseView
    if($view.elements.Count -ne 2 -or (Get-R18ParseAction $view 'Hyperlink' '^添加材料').token -cne 'bound' -or
        (Get-R18ParseAction $view 'Hyperlink' '^自动解析')){throw 'invalid UIA action selection'}
  `));
