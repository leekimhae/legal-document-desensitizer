import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const target=new URL('../../artifacts/WB-08/r4-round18-20261123-22/',import.meta.url);
const prior=new URL('../r4-round18-20261123-21/',target);
const runner=new URL('payload/runner/',target);
const quote=value=>"'"+value.replaceAll("'","''")+"'";
const file=name=>quote(fileURLToPath(new URL(name,runner)));
const read=(base,name)=>JSON.parse(readFileSync(new URL(name,base)));
const loadFunctions=name=>`
  $tokens=$null;$errors=$null
  $ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText(${file(name)},[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)
  if($errors.Count){throw ('SCRIPT_PARSE '+$errors[0].Message)}
  foreach($fn in $ast.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst]},$false)){
    . ([scriptblock]::Create($fn.Extent.Text))
  }
`;

function runPs(body,timeout=14000){
  const script=`$ErrorActionPreference='Stop'
    $ProgressPreference='SilentlyContinue'
    [Console]::OutputEncoding=[Text.Encoding]::UTF8
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
    function Check($Actual,$Expected){if($Actual -cne $Expected){throw "expected $Expected, received $Actual"}}
    ${body}`;
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
    Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout});
  assert.equal(result.status,0,[result.error?.message,result.stdout,result.stderr].filter(Boolean).join('\n'));
  return result.stdout.trim().split(/\r?\n/u).at(-1);
}

test('R4-21 stops before enterprise write and its preceding prepared tree precedes the plan click',()=>{
  const planned=read(prior,'state/main/response-50.json');
  const stopped=read(prior,'state/main/result.json');
  const readback=read(prior,'state/main/final-readback.json');
  assert.deepEqual([planned.seq,planned.id,planned.report.status,planned.report.intent.status,planned.report.prepared.status],
    [50,'step04-enterprise-plan','SUBMITTED_PLAN_ONLY','INVOKED','PREPARED_NOT_PLANNED']);
  assert.ok(planned.report.prepared.view.rows.some(row=>row.type==='Button'&&row.name==='查看批量影响计划'));
  assert.ok(!planned.report.prepared.view.rows.some(row=>row.name.startsWith('计划影响')));
  assert.deepEqual([stopped.requests,stopped.fault.stage,stopped.fault.phase,stopped.fault.code],
    [51,'step04-enterprise-apply','batch-readback','R18_BATCH_PLAN_UNVERIFIED']);
  assert.equal(readback.nextRequestPresent,false);
  assert.ok(!readback.files.some(row=>row.name==='step04-enterprise-apply.intent.json'));
});

test('batch plan math requires positive matching counts and unique correctly typed rows',
  {skip:process.platform!=='win32'},()=>{
    assert.equal(runPs(`
      ${loadFunctions('step4-ui.ps1')}
      $summary=@('计划影响 2 处，已生效 1 处。')
      foreach($pair in @(@('企业名称','企业'),@('电子邮箱','邮箱'),@('姓名','姓名'))){
        $items=@(('one:1：undecided → confirm 【'+$pair[1]+'1】'),('one:2：keep → confirm 【'+$pair[1]+'1】'))
        $ok=Measure-R18BatchPlan $summary $items $pair[0]
        Check $ok.ready $true
        Check $ok.plannedCount 2
        Check $ok.unchangedCount 1
        Check $ok.listedRowCount 2
        $duplicate=Measure-R18BatchPlan $summary @($items[0],$items[0]) $pair[0]
        Check $duplicate.ready $false
        Check $duplicate.uniqueRowCount 1
        Check (Measure-R18BatchPlan $summary @($items[0],'one:2：undecided → edit 【邮箱2】') $pair[0]).ready $false
        Check (Measure-R18BatchPlan $summary @($items[0],'one:2：undecided → confirm 【地址2】') $pair[0]).ready $false
        Check (Measure-R18BatchPlan $summary @($items[0]) $pair[0]).ready $false
        Check (Measure-R18BatchPlan @($summary[0],$summary[0]) $items $pair[0]).ready $false
        Check (Measure-R18BatchPlan @('计划影响 0 处，已生效 2 处。') @() $pair[0]).ready $false
      }
      'PASS'
    `),'PASS');
  });

test('batch apply rereads before its write and the fault emits only allowlisted scalar fields',
  {skip:process.platform!=='win32'},()=>{
    const checked=JSON.parse(runPs(`
      ${loadFunctions('step4-ui.ps1')}
      ${loadFunctions('fault.ps1')}
      $config=@{steps=@(@{id='step04-enterprise-apply'},@{id='step04-manual-apply'})}
      $stepProgress=@{phase='request'};$script:reads=0;$script:writes=0
      function Get-R18Area {'area'}
      function Get-R18BatchPlanFacts {
        $script:reads++
        @{ready=($script:reads -eq 1);summaryCount=1;plannedCount=2;listedRowCount=$script:reads;matchingRowCount=1;applyEnabled=$true}
      }
      function Assert-R18BatchSelection {Set-R18ReadbackFacts @{categoryMatches=$true}}
      function Read-R18FieldValue {'WB08-final-001'}
      function Invoke-R18Button($Pattern,$ActionId,$Area,$BeforeInvoke){& $BeforeInvoke;$script:writes++}
      $batch=try{Invoke-R18BatchStep apply 'step04-enterprise-apply' '企业名称'}catch{Get-R18StepFault $_ 'step04-enterprise-apply'}
      Check $script:reads 2
      Check $script:writes 0
      Set-R18StepPhase 'request'
      Set-R18StepPhase 'manual-readback'
      Set-R18ReadbackFacts @{headingCount=2;summaryCount='PRIVATE_CANARY';actorMatches=$false;scopeMatches='PRIVATE_CANARY';raw='PRIVATE_CANARY';planListCount=3;plannedHitCount=-1}
      $manual=try{throw 'R18_MANUAL_PLAN_NOT_ONE_OCCURRENCE'}catch{Get-R18StepFault $_ 'step04-manual-apply'}
      @{batch=$batch;manual=$manual} | ConvertTo-Json -Compress -Depth 8
    `));
    assert.equal(checked.batch.code,'R18_BATCH_PLAN_UNVERIFIED');
    assert.equal(checked.batch.phase,'batch-readback');
    assert.deepEqual(checked.batch.readbackDiagnostics,
      {summaryCount:1,plannedCount:2,listedRowCount:2,matchingRowCount:1,categoryMatches:true,actorMatches:true,applyEnabled:true});
    assert.equal(checked.manual.phase,'manual-readback');
    assert.equal(checked.manual.code,'R18_MANUAL_PLAN_NOT_ONE_OCCURRENCE');
    assert.deepEqual(checked.manual.readbackDiagnostics,{headingCount:2,actorMatches:false});
    assert.doesNotMatch(JSON.stringify(checked),/PRIVATE_CANARY/u);
  });

test('real Chromium exposes batch rows as ListItem and supports scoped manual readback',
  {skip:process.platform!=='win32'||process.env.WB08_RUN_R422_UIA!=='1',timeout:64000},async(t)=>{
    const electron=(await import('electron')).default;
    const prefix=join(realpathSync(tmpdir()),'wb08-r422-readback-'),dir=mkdtempSync(prefix);
    const fixture=fileURLToPath(new URL('fixtures/wb08-r4-round18-22-chromium.cjs',import.meta.url));
    const env={...process.env};
    delete env.ELECTRON_RUN_AS_NODE;
    const child=spawn(electron,[fixture,dir],{env,windowsHide:true,stdio:'ignore'});
    const exited=new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});
    exited.catch(()=>{});
    const signal=()=>writeFileSync(join(dir,'done'),'');
    try{
      const ownerPath=join(dir,'owner.json'),deadline=Date.now()+7500;
      while(!existsSync(ownerPath)&&child.exitCode===null&&Date.now()<deadline)await delay(65);
      const owner=JSON.parse(readFileSync(ownerPath,'utf8'));
      assert.equal(owner.processId,child.pid);
      assert.ok(Number.isSafeInteger(owner.handle)&&owner.handle>0);
      assert.equal(runPs(String.raw`
        ${loadFunctions('review-ui.ps1')}
        ${loadFunctions('step4-ui.ps1')}
        ${loadFunctions('fault.ps1')}
        $stepProgress=@{phase='request'}
        $config=@{steps=@(@{id='step04-manual-apply'})}
        $root=[Windows.Automation.AutomationElement]::FromHandle([IntPtr]${owner.handle})
        Check $root.Current.ProcessId ${owner.processId}
        function Find-R18Element($Root,$Pattern,$Type) {
          $rows=@($Root.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)|Where-Object {
            $_.Current.ControlType.ProgrammaticName -ceq ('ControlType.'+$Type) -and $_.Current.Name -cmatch $Pattern
          })
          if($rows.Count -ne 1){throw ('FIXTURE_CONTROL_COUNT '+$Type+' '+$rows.Count)}
          $rows[0]
        }
        function Get-R18Area($Name) {Find-R18Element $root ('^'+[regex]::Escape($Name)+'$') Group}
        function Get-R18MaterialId {'synthetic'}
        function Invoke-R18Button($Pattern,$ActionId,$Area,$BeforeInvoke) {
          & $BeforeInvoke
          $control=Find-R18Element (Get-R18Area $Area) $Pattern Button
          $control.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
          @{status='INVOKED'}
        }
        $batchName='逐项核对替换建议'
        $timer=[Diagnostics.Stopwatch]::StartNew()
        do{
          try{$batch=Get-R18Area $batchName;break}catch{Start-Sleep -Milliseconds 100}
        }while($timer.ElapsedMilliseconds -lt 4000)
        $legacy=Get-R18PanelTexts $batchName
        Check ([regex]::Matches($legacy,'计划影响\s+([1-9]\d*)\s+处[，,]\s*已生效\s+\d+\s+处').Count) 1
        Check ([regex]::Matches($legacy,'→\s*confirm\s*【企业\d+】').Count) 0
        foreach($category in '企业名称','电子邮箱','姓名'){
          $box=Find-R18Element $batch ('^'+$category+'$') CheckBox
          $provider=$box.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern)
          if($provider.Current.ToggleState.ToString() -ceq 'Off'){$provider.Toggle()}
          try{Wait-R18PlanReadback {Get-R18BatchPlanFacts $batch $category} 'FIXTURE_PLAN_NOT_READY'}
          catch{throw ((Get-R18BatchPlanFacts $batch $category)|ConvertTo-Json -Compress)}
          $facts=Get-R18BatchPlanFacts $batch $category
          Check $facts.planListCount 1
          Check $facts.listedRowCount 2
          Check $facts.matchingRowCount 2
          Check (Invoke-R18BatchStep apply 'test-apply' $category).status 'INVOKED'
        }
        $wrong=Find-R18Element $root '^构造计划漂移$' Button
        $wrong.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
        Wait-R18PlanReadback {Get-R18BatchPlanFacts $batch '企业名称'} 'FIXTURE_DRIFT_NOT_READY'
        $facts=Get-R18BatchPlanFacts $batch '姓名'
        Check $facts.ready $false
        Check $facts.listedRowCount 2
        Check $facts.matchingRowCount 0
        Assert-R18ManualScope
        $manual=Get-R18Area '选择原文并先看影响范围'
        $source=Find-R18Element $manual '^原文选区$' Edit
        $text=$source.GetCurrentPattern([Windows.Automation.TextPattern]::Pattern)
        Check $text.DocumentRange.GetText(-1).Length 30
        $range=$text.DocumentRange.FindText('林示例',$false,$false)
        Check $range.GetText(-1) '林示例'
        $plan=Get-R18ManualPlanFacts $manual
        Check $plan.ready $true
        Check $plan.summaryCount 1
        Check $plan.engineCharacterCount 3
        $entry=[IO.File]::ReadAllLines(${file('step04-manual-apply.ps1')},[Text.Encoding]::UTF8) | Select-Object -Skip 1
        $manualEntry=[scriptblock]::Create(($entry -join [Environment]::NewLine))
        $manualApply=& $manualEntry
        Check $manualApply.status 'SUBMITTED'
        (Find-R18Element $root '^构造人工计划漂移$' Button).GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
        Wait-R18PlanReadback {
          $faulty=Get-R18ManualPlanFacts $manual
          @{ready=($faulty.engineCharacterCount -eq 4)}
        } 'FIXTURE_MANUAL_DRIFT_NOT_READY'
        Set-R18StepPhase 'request'
        $failure=try{& $manualEntry}catch{Get-R18StepFault $_ 'step04-manual-apply'}
        Check $failure.code 'R18_MANUAL_PLAN_NOT_ONE_OCCURRENCE'
        Check $failure.readbackDiagnostics.countsParsed $true
        Check $failure.readbackDiagnostics.engineCharacterCount 4
        $active=Find-R18ManualWithdrawal $manual 'rule-000001'
        $withdrawn=Find-R18ManualWithdrawal $manual 'rule-000002'
        Check $active.facts.ruleRowCount 1
        Check $active.facts.withdrawEnabled $true
        Check $withdrawn.facts.ruleAlreadyWithdrawn $true
        Check ([bool]$withdrawn.target) $false
        $active.target.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
        'PASS'
      `,45000),'PASS');
      signal();
      assert.equal(await exited,0);
      assert.deepEqual(JSON.parse(readFileSync(join(dir,'result.json'),'utf8')),{plan:0,apply:3,revoke:1,manualApply:1});
      t.diagnostic(`Chromium ${owner.chromium}; old Text scan reports 0 rows, scoped ListItem readback reports 2 in each category`);
    }finally{
      if(child.exitCode===null&&child.pid){signal();await exited.catch(()=>{});}
      const resolved=realpathSync(dir);
      assert(resolved===dir&&resolved.startsWith(prefix)&&!resolved.slice(prefix.length).includes(sep));
      rmSync(resolved,{recursive:true,force:true});
    }
  });
