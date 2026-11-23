import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const root=fileURLToPath(new URL('../../artifacts/WB-08/r4-round18-20261123-25/payload/runner/',import.meta.url));
const quote=text=>"'"+text.replaceAll("'","''")+"'";
const win={skip:process.platform!=='win32'};

function runPs(body){
  const script=String.raw`
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
if($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1){throw 'POWERSHELL_51_REQUIRED'}
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$runnerRoot=${quote(root)}
foreach($leaf in 'controls.ps1','review-ui.ps1','fault.ps1'){
    $tokens=$null;$errors=$null
    $source=[IO.File]::ReadAllText((Join-Path $runnerRoot $leaf),[Text.Encoding]::UTF8)
    $ast=[Management.Automation.Language.Parser]::ParseInput($source,[ref]$tokens,[ref]$errors)
    if($errors.Count){throw 'RUNNER_PARSE_FAILED'}
    foreach($fn in $ast.FindAll({param($entry) $entry -is [Management.Automation.Language.FunctionDefinitionAst]},$false)){
        . ([scriptblock]::Create($fn.Extent.Text))
    }
}
$config=@{steps=@(@{id='step04-manual-plan'})}
$stepProgress=@{phase='manual-selection';readbackFacts=@{}}
${body}`;
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
    {encoding:'utf8',windowsHide:true,timeout:22000});
  assert.equal(result.status,0,result.error?.message??result.stderr);
  return JSON.parse(result.stdout);
}

test('manual selection faults emit exact safe codes, booleans and counts only',win,()=>{
  const facts=runPs(String.raw`
    Set-R18ReadbackFacts @{sourceOffscreen=$true;sourceFocusMatches=$false;sourceTextPattern=$true;sourceOccurrenceCount=0;
      sourceVisible='case-text';selectionRangeCount=-1;sourceText='case-text';unexpected='case-text'}
    $codes=@('R18_SOURCE_NOT_FOCUSED','R18_SOURCE_NEEDS_ONE_REAL_OCCURRENCE','R18_SOURCE_TEXT_RANGE_NOT_FOUND',
      'R18_SELECTION_READBACK_DIFFERS','R18_REACT_SELECTION_READBACK_AMBIGUOUS','R18_SOURCE_NOT_FOCUSED case-text')
    $results=@(foreach($code in $codes){try{throw $code}catch{Get-R18StepFault $_ 'step04-manual-plan'}})
    @{results=$results}|ConvertTo-Json -Depth 6 -Compress
  `);
  assert.deepEqual(facts.results.map(row=>row.code),['R18_SOURCE_NOT_FOCUSED','R18_SOURCE_NEEDS_ONE_REAL_OCCURRENCE',
    'R18_SOURCE_TEXT_RANGE_NOT_FOUND','R18_SELECTION_READBACK_DIFFERS','R18_REACT_SELECTION_READBACK_AMBIGUOUS','R18_UI_SUBPHASE_EXCEPTION']);
  for(const row of facts.results)assert.deepEqual(row.readbackDiagnostics,{sourceOccurrenceCount:0,
    sourceOffscreen:true,sourceFocusMatches:false,sourceTextPattern:true});
  assert.doesNotMatch(JSON.stringify(facts),/case-text/u);
});

test('focus polling requires visibility plus matching foreground and focused element within the budget',win,()=>{
  const result=runPs(String.raw`
    $script:polls=0
    $script:stalled=$false
    function Get-R18ManualSourceFrame($Scope,$OriginalField){
        if($Scope -cne 'same-case' -or $OriginalField -cne 'same-edit'){throw 'BINDING_DRIFT'}
        $script:polls++
        @{visible=(!$script:stalled -and $script:polls -ge 2);field='same-edit'}
    }
    function Test-R18ManualSourceFocus($Field,$Handle){
        if($Field -cne 'same-edit' -or $Handle -ne [intptr]17){throw 'FOCUS_TARGET_DRIFT'}
        $matches=!$script:stalled -and $script:polls -ge 3
        Set-R18ReadbackFacts @{sourceForegroundMatches=$matches;sourceFocusMatches=$matches}
        $matches
    }
    Wait-R18ManualSourceFocus 'same-case' 'same-edit' ([intptr]17) 800
    $success=$script:polls
    $script:stalled=$true;$script:polls=0
    $fault=try{Wait-R18ManualSourceFocus 'same-case' 'same-edit' ([intptr]17) 180}catch{Get-R18StepFault $_ 'step04-manual-plan'}
    @{success=$success;timeoutPolls=$script:polls;fault=$fault}|ConvertTo-Json -Depth 6 -Compress
  `);
  assert.equal(result.success,3);
  assert.ok(result.timeoutPolls>=2);
  assert.equal(result.fault.code,'R18_SOURCE_NOT_FOCUSED');
  assert.equal(result.fault.readbackDiagnostics.sourceVisible,false);
  assert.equal(result.fault.readbackDiagnostics.sourceForegroundMatches,false);
  assert.equal(result.fault.readbackDiagnostics.sourceFocusMatches,false);
});

test('document polling waits past an empty DOM range and rejects two matches before selecting',win,()=>{
  const result=runPs(String.raw`
    $script:documentReads=0
    $script:findCalls=0
    $script:duplicate=$false
    $range=[pscustomobject]@{}
    $range|Add-Member ScriptMethod GetText {param($Count) '林示例'}
    $document=[pscustomobject]@{}
    $document|Add-Member ScriptMethod GetText {
        param($Count)
        $script:documentReads++
        if($script:duplicate){'林示例 林示例'}elseif($script:documentReads -ge 2){([char]0xd83d).ToString()+[char]0xde00+'abc林示例'}else{''}
    }
    $document|Add-Member ScriptMethod FindText {param($Needle,$Backward,$IgnoreCase) $script:findCalls++;$range}
    $script:fixtureTextProvider=@{DocumentRange=$document}
    $field=[pscustomobject]@{}
    $field|Add-Member ScriptMethod TryGetCurrentPattern {
        param($Pattern,[ref]$Result)
        $Result.Value=$script:fixtureTextProvider
        $true
    }
    $observed=Wait-R18UiRead {Get-R18ManualSourceRange $field '林示例'} 'R18_SOURCE_TEXT_NOT_READY' 800
    $success=$script:documentReads
    $script:duplicate=$true
    $failure=try{$null=Get-R18ManualSourceRange $field '林示例'}catch{Get-R18StepFault $_ 'step04-manual-plan'}
    @{status=$observed.status;characters=$observed.characters;successReads=$success;findCalls=$script:findCalls;failure=$failure}|ConvertTo-Json -Depth 6 -Compress
  `);
  assert.deepEqual([result.status,result.characters,result.successReads,result.findCalls],['已选 4–7',3,2,1]);
  assert.equal(result.failure.code,'R18_SOURCE_NEEDS_ONE_REAL_OCCURRENCE');
  assert.equal(result.failure.readbackDiagnostics.sourceOccurrenceCount,2);
  assert.doesNotMatch(JSON.stringify(result),/林示例/u);
});

test('real Chromium scrolls a readonly offscreen textarea and React sees the selected range',
  {skip:process.platform!=='win32'||process.env.WB08_RUN_R425_UIA!=='1',timeout:41000},async(t)=>{
    const electron=(await import('electron')).default;
    const prefix=join(realpathSync(tmpdir()),'wb08-r425-selection-'),dir=mkdtempSync(prefix);
    const fixture=fileURLToPath(new URL('fixtures/wb08-r4-round18-25-chromium.cjs',import.meta.url));
    const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
    const child=spawn(electron,[fixture,dir],{env,windowsHide:true,stdio:['ignore','ignore','pipe']});
    let details='';child.stderr.setEncoding('utf8').on('data',text=>{details+=text;});
    const exited=new Promise(resolve=>child.once('exit',resolve));
    const signal=()=>writeFileSync(join(dir,'done'),'');
    try{
      const ownerPath=join(dir,'owner.json');
      for(let i=0;i<150&&!existsSync(ownerPath)&&child.exitCode===null;i++)await delay(60);
      assert.ok(existsSync(ownerPath),details);
      const owner=JSON.parse(readFileSync(ownerPath,'utf8'));
      assert.equal(owner.pid,child.pid);
      const measured=runPs(String.raw`
        Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $runnerRoot 'native-dialog.cs'),[Text.Encoding]::UTF8))
        function Get-R18Main {[Windows.Automation.AutomationElement]::FromHandle([intptr]${owner.handle})}
        function Assert-R18ActiveCase {@{workspaceId='synthetic';product=@{mainPid=${owner.pid};handle=${owner.handle}}}}
        $scope=Assert-R18ActiveCase
        $initial=Wait-R18UiRead {Get-R18ScopedUiField $scope '选择原文并先看影响范围' '^原文选区$' 'Edit'} 'FIXTURE_EDIT_MISSING'
        $initialOffscreen=$initial.field.Current.IsOffscreen
        $scrollProvider=$null
        $hasScroll=$initial.field.TryGetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern,[ref]$scrollProvider)
        try{
            $selected=Select-R18SingleText '林示例'
            @{initialOffscreen=$initialOffscreen;selectionStatus=$selected.selectionStatus;characters=$selected.characters;
              facts=(Get-R18ReadbackDiagnostics 'manual-readback');scrollProvider=$hasScroll} | ConvertTo-Json -Depth 5 -Compress
        }catch{
            @{initialOffscreen=$initialOffscreen;fault=(Get-R18StepFault $_ 'step04-manual-plan');scrollProvider=$hasScroll} | ConvertTo-Json -Depth 6 -Compress
        }
      `);
      assert.equal(measured.initialOffscreen,true);
      assert.equal(measured.scrollProvider,true);
      assert.equal(measured.fault,undefined,JSON.stringify(measured));
      assert.deepEqual([measured.selectionStatus,measured.characters],['已选 27–30',3]);
      for(const key of ['sourceScrollRequested','sourceVisible','sourceForegroundMatches','sourceFocusMatches','sourceTextPattern','textSelectionMatches']){
        assert.equal(measured.facts[key],true,JSON.stringify(measured));
      }
      assert.equal(measured.facts.sourceOccurrenceCount,1);
      assert.equal(measured.facts.matchingSelectionCount,1);
      signal();assert.equal(await exited,0,details);
      const react=JSON.parse(readFileSync(join(dir,'result.json'),'utf8'));
      assert.deepEqual([react.start,react.end],[27,30]);
      assert.ok(react.events>=1);
      t.diagnostic(`Chromium ${owner.chromium}, offscreen UIA TextPattern and React offsets ${react.start}–${react.end}`);
    }finally{
      if(child.exitCode===null){signal();await exited;}
      const resolved=realpathSync(dir);
      assert(resolved===dir&&resolved.startsWith(prefix)&&!resolved.slice(prefix.length).includes(sep));
      rmSync(resolved,{recursive:true,force:true});
    }
  });
