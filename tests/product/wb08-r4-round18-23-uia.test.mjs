import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const root=new URL('../../artifacts/WB-08/r4-round18-20261123-23/',import.meta.url);
const prior=new URL('../r4-round18-20261123-22/',root);
const read=(name,base=prior)=>JSON.parse(readFileSync(new URL(name,base)));
const quote=value=>"'"+value.replaceAll("'","''")+"'";
const windows={skip:process.platform!=='win32'};
const definitions=['fault.ps1','controls.ps1','review-ui.ps1','round-bindings.ps1'].map(name=>`
  $tokens=$null;$errors=$null
  $path=${quote(fileURLToPath(new URL('payload/runner/'+name,root)))}
  $ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($path,[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)
  if($errors.Count){throw $errors[0].Message}
  foreach($fn in $ast.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst]},$false)){
    . ([scriptblock]::Create($fn.Extent.Text))
  }
`).join('\n');

function runPs(body,timeout=17000){
  const script=`$ErrorActionPreference='Stop'
    [Console]::OutputEncoding=[Text.Encoding]::UTF8
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
    function Check($Actual,$Expected){if($Actual -cne $Expected){throw "expected $Expected, received $Actual"}}
    ${definitions}
    ${body}`;
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
    {encoding:'utf8',windowsHide:true,timeout});
  assert.equal(result.status,0,[result.error?.message,result.stdout,result.stderr].filter(Boolean).join('\n'));
  return result.stdout.trim().split(/\r?\n/u).at(-1);
}

test('R4-22 archive pins the fault before buyer intent and proves one buyer row in material 01',()=>{
  const ack=read('state/main/response-59.json'),after=read('state/main/final-readback.json');
  const archive=read('execution-verification.json');
  const importReceipt=read('state/main/step01-materials.json');
  const split=read('state/main/response-47.json').report.plan.contextPlan;
  assert.deepEqual([ack.seq,ack.id,ack.report.status,archive.main.requests,archive.main.fault.stage,archive.main.fault.phase],
    [59,'step04-name-final','SUBMITTED',60,'step04-buyer-confirm','execute']);
  assert.equal(after.nextRequestPresent,false);
  assert.equal(after.files.some(file=>file.name.includes('step04-buyer-confirm')),false);
  assert.equal(archive.faultReadback.intentPresent,false);
  const [first,second]=importReceipt.materials;
  assert.deepEqual(split.rows.filter(row=>row.text==='王同名'&&row.documentId===first.materialId).map(row=>row.role),['buyer']);
  assert.deepEqual(split.rows.filter(row=>row.text==='王同名'&&row.documentId===second.materialId).map(row=>row.role),['supplier','buyer-reference']);
  assert.match(readFileSync(new URL('payload/runner/step04-buyer-confirm.ps1',prior),'utf8'),
    /\$rowOption=Get-R18BoundRowOption[^\n]+\s+\$prepared=Prepare-R18RowDecision/u);
});

const mockedOptions=String.raw`
  $config=@{steps=@(@{id='step04-buyer-confirm'})}
  $stepProgress=@{phase='request';readbackFacts=@{}}
  $script:trace=[ordered]@{expand=0;collapse=0;select=0;optionReads=0;valueReads=0}
  $script:popup='Collapsed';$script:throwAfterSelect=$false;$script:ambiguous=$false
  $script:expected='材料 local-material · 姓名 · synthetic · risk'
  function Assert-R18ActiveCase {[pscustomobject]@{workspaceId='w';product=@{mainPid=1;handle=2}}}
  function Get-R18Scope {@{materials=@(@{name='synthetic.txt';materialId='local-material'})}}
  $expand=[pscustomobject]@{}
  $expand|Add-Member ScriptMethod Expand {$script:trace.expand++;$script:popup='Expanded'}
  $expand|Add-Member ScriptMethod Collapse {$script:trace.collapse++;$script:popup='Collapsed'}
  function Get-R18ComboAccess {
    [pscustomobject]@{bound='bound';state=$script:popup;provider=$expand}
  }
  $provider=[pscustomobject]@{}
  $provider|Add-Member ScriptMethod Select {
    $script:trace.select++;$script:popup='Collapsed'
    if($script:throwAfterSelect){throw [Windows.Automation.ElementNotAvailableException]::new()}
  }
  $pickItem=[pscustomobject]@{Current=@{Name=$script:expected;IsEnabled=$true}}
  $pickItem|Add-Member ScriptMethod TryGetCurrentPattern {param($Pattern,[ref]$Result) $Result.Value=$script:pickProvider;$true}
  $script:pickProvider=$provider
  function Read-R18OptionItems {
    $script:trace.optionReads++
    if($script:ambiguous){return @($pickItem,$pickItem)}
    if($script:trace.optionReads -eq 1){throw [InvalidOperationException]::new('wrapped',[Windows.Automation.ElementNotAvailableException]::new())}
    if($script:trace.optionReads -eq 2){return}
    if($script:trace.optionReads -eq 3){return @{Current=@{Name='Other control'}}}
    $pickItem
  }
  function Get-R18ScopedUiField {
    $script:trace.valueReads++
    if($script:trace.valueReads -eq 1){throw 'R4_CONTROL_COUNT=0'}
    $field=[pscustomobject]@{}
    $field|Add-Member ScriptMethod GetCurrentPattern {@{Current=@{Value=$script:expected}}}
    @{field=$field}
  }
`;

test('buyer readiness waits through stale, empty and partial option reads and expands, selects and collapses at most once per operation',windows,()=>{
  assert.deepEqual(JSON.parse(runPs(String.raw`
    ${mockedOptions}
    Check (Get-R18BoundRowOption 'synthetic.txt' '姓名' 'synthetic') $script:expected
    Check $stepProgress.phase 'row-bind-options'
    Check $script:trace.optionReads 4
    Check $script:trace.select 0
    Check $script:trace.expand 1
    Check $script:trace.collapse 1
    $picked=Set-R18Choice '复核行' $script:expected 'area'
    Check $picked.option $script:expected
    $script:trace|ConvertTo-Json -Compress
  `)),{expand:2,collapse:1,select:1,optionReads:5,valueReads:2});
});

test('ambiguous options stop before Select and an unknown Select result is never replayed',windows,()=>{
  assert.equal(runPs(String.raw`
    ${mockedOptions}
    $script:ambiguous=$true
    Set-R18StepPhase 'row-select'
    $fault=try{Set-R18Choice '复核行' $script:expected}catch{Get-R18StepFault $_ 'step04-buyer-confirm'}
    Check $fault.code 'R18_OPTION_NOT_UNIQUE'
    Check $fault.readbackDiagnostics.uiMatchingOptions 2
    Check $script:trace.optionReads 1
    Check $script:trace.select 0
    $script:ambiguous=$false;$script:throwAfterSelect=$true;$script:trace.optionReads=3;$script:popup='Collapsed'
    $fault=try{Set-R18Choice '复核行' $script:expected}catch{Get-R18StepFault $_ 'step04-buyer-confirm'}
    Check $fault.phase 'row-select'
    Check $fault.code 'R18_UIA_ELEMENT_UNAVAILABLE'
    Check $script:trace.select 1
    Check $script:trace.valueReads 0
    'PASS'
  `),'PASS');
});

test('UI polling distinguishes a bounded transient read from immediate scope drift and emits only closed phase and count fields',windows,()=>{
  const result=JSON.parse(runPs(String.raw`
    ${mockedOptions}
    Set-R18StepPhase 'row-bind-options'
    $timeout=try{Wait-R18UiRead {throw 'R18_AREA_COUNT=0'} 'R18_OPTIONS_NOT_READY' 200}catch{Get-R18StepFault $_ 'step04-buyer-confirm'}
    $script:driftReads=0
    $drift=try{Wait-R18UiRead {$script:driftReads++;throw 'R18_VISIBILITY_WORKSPACE_CHANGED'} 'R18_OPTIONS_NOT_READY' 3000}catch{Get-R18StepFault $_ 'step04-buyer-confirm'}
    Check $script:driftReads 1
    Set-R18StepPhase 'row-actor'
    Set-R18ReadbackFacts @{uiMatchingOptions='PRIVATE_PATH';raw='PRIVATE_CONTENT'}
    $unknown=try{throw 'PRIVATE_CASE_NAME'}catch{Get-R18StepFault $_ 'step04-buyer-confirm'}
    @{timeout=$timeout;drift=$drift;unknown=$unknown}|ConvertTo-Json -Depth 5 -Compress
  `));
  assert.equal(result.timeout.code,'R18_OPTIONS_NOT_READY');
  assert.ok(result.timeout.readbackDiagnostics.uiReadAttempts>=2);
  assert.equal(result.timeout.readbackDiagnostics.uiTransientReads,result.timeout.readbackDiagnostics.uiReadAttempts);
  assert.equal(result.drift.code,'R18_VISIBILITY_WORKSPACE_CHANGED');
  assert.equal(result.unknown.phase,'row-actor');
  assert.equal(result.unknown.code,'R18_UI_SUBPHASE_EXCEPTION');
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE_/u);
});

test('summary rerender is observed after exactly one expansion action',windows,()=>{
  assert.equal(runPs(String.raw`
    ${mockedOptions}
    $script:actions=0;$script:samples=0
    function Invoke-R18Button {
      $script:actions++
      [pscustomobject]@{status='INVOKED';workspaceId='w'}
    }
    function Get-R18ScopedUiField {
      $script:samples++
      if($script:samples -eq 1){throw [Windows.Automation.ElementNotAvailableException]::new()}
      @{field='field'}
    }
    function Get-R18ActionPattern {'provider'}
    function Get-R18ActionState {if($script:samples -gt 2){'ALREADY_SET'}else{'READY'}}
    $expanded=Expand-R18Summary '^fixture$' $true 'fixture-summary'
    Check $expanded.state 'Expanded'
    Check $script:actions 1
    Check $script:samples 3
    'PASS'
  `),'PASS');
});

test('real local Chromium serves scoped options and records a single select followed by one submit',
  {skip:process.platform!=='win32'||process.env.WB08_RUN_R423_UIA!=='1',timeout:50000},async(t)=>{
    const electron=(await import('electron')).default;
    const prefix=join(realpathSync(tmpdir()),'wb08-r423-uia-'),dir=mkdtempSync(prefix);
    const fixture=fileURLToPath(new URL('fixtures/wb08-r4-round18-21-chromium.cjs',import.meta.url));
    const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
    const child=spawn(electron,[fixture,dir],{env,windowsHide:true,stdio:'ignore'});
    const exit=new Promise(resolve=>child.once('exit',resolve));
    const done=join(dir,'done');
    t.after(async()=>{
      if(!existsSync(done))writeFileSync(done,'done');
      await Promise.race([exit,delay(4000)]);
      if(child.exitCode===0&&dir.startsWith(prefix))rmSync(dir,{recursive:true,force:true});
    });
    const owner=join(dir,'owner.json');
    for(let i=0;i<120&&!existsSync(owner);i++)await delay(100);
    assert.ok(existsSync(owner),'local Chromium did not publish a UIA window');
    const binding=JSON.parse(readFileSync(owner));
    assert.equal(runPs(String.raw`
      $scope=[pscustomobject]@{workspaceId='w';product=@{mainPid=${binding.processId};handle=${binding.handle}}}
      function Assert-R18ActiveCase {$scope}
      function Get-R18Main {[Windows.Automation.AutomationElement]::FromHandle([IntPtr]${binding.handle})}
      $details=Wait-R18Control '^指定代称或撤销已有决定$'
      $details.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern).Expand()
      $choices=@(Get-R18Options '操作' -RequiredPrefix '指定')
      Check $choices.Count 1
      Check $choices[0] '指定代称'
      Check (Set-R18Choice '操作' $choices[0]).option '指定代称'
      $save=Find-R18Element (Get-R18Main) '^确认并写入这处决定$' Button
      $save.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
      'PASS'
    `),'PASS');
    writeFileSync(done,'done');
    assert.equal(await Promise.race([exit,delay(5000,'timeout')]),0);
    assert.deepEqual(JSON.parse(readFileSync(join(dir,'result.json'))).writes,['指定代称']);
  });
