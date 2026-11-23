import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const root=fileURLToPath(new URL('../../artifacts/WB-08/r4-round18-20261123-24/payload/runner/',import.meta.url));
const windows={skip:process.platform!=='win32'};
const quote=text=>"'"+text.replaceAll("'","''")+"'";
function runPs(files,body){
  const script=String.raw`
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
if($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1){throw 'POWERSHELL_51_REQUIRED'}
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
foreach($file in @(${files.map(quote).join(',')})){
    $tokens=$null;$parseErrors=$null
    $code=[IO.File]::ReadAllText((Join-Path ${quote(root)} $file),[Text.Encoding]::UTF8)
    $ast=[Management.Automation.Language.Parser]::ParseInput($code,[ref]$tokens,[ref]$parseErrors)
    if($parseErrors.Count){throw 'RUNNER_PARSE_FAILED'}
    foreach($definition in $ast.FindAll({param($entry) $entry -is [Management.Automation.Language.FunctionDefinitionAst]},$false)){
        . ([scriptblock]::Create($definition.Extent.Text))
    }
}
${body}`;
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
    {encoding:'utf8',windowsHide:true,timeout:12000});
  assert.equal(result.status,0,result.error?.message??result.stderr);
  return JSON.parse(result.stdout);
}

test('the real plan and UI readback helpers eventually sample the caller’s plan',windows,()=>{
  const result=runPs(['controls.ps1','step4-ui.ps1'],String.raw`
    $script:calls=0
    $script:facts=[Collections.Generic.List[object]]::new()
    function Set-R18ReadbackFacts($Values){$script:facts.Add($Values)}
    function Test-PlanReader($Read,$Code){
        Wait-R18PlanReadback {
            $script:calls++
            if($script:calls -eq 1){throw [Windows.Automation.ElementNotAvailableException]::new()}
            @{ready=($script:calls -eq 3);read=$Read;code=$Code}
        } 'R18_BATCH_PLAN_UNVERIFIED'
    }
    Test-PlanReader 'outer-read' 'outer-code'
    @{calls=$script:calls;facts=@($script:facts)} | ConvertTo-Json -Depth 5 -Compress
  `);
  assert.deepEqual(result,{calls:3,facts:[{ready:false,read:'outer-read',code:'outer-code'},{ready:true,read:'outer-read',code:'outer-code'}]});
});

test('enterprise batch apply reads the plan twice and blocks a changed plan before writing',windows,()=>{
  const result=runPs(['controls.ps1','step4-ui.ps1'],String.raw`
    $script:events=[Collections.Generic.List[string]]::new()
    $script:reads=0
    $script:rejectFinal=$false
    function Set-R18ReadbackFacts($Values){}
    function Set-R18StepPhase($Phase){}
    function Get-R18Area($AreaName){$AreaName}
    function Get-R18BatchPlanFacts($Area,$Category){
        if($Area -cne '逐项核对替换建议' -or $Category -cne '机构'){throw 'BATCH_BINDING_CHANGED'}
        $script:events.Add('sample')
        $script:reads++
        @{ready=(!$script:rejectFinal -or $script:reads -eq 1)}
    }
    function Assert-R18BatchSelection($Category){if($Category -cne '机构'){throw 'BATCH_CATEGORY_CHANGED'}}
    function Read-R18FieldValue {'WB08-final-001'}
    function Invoke-R18Button($Pattern,$ActionId,$ButtonArea,$BeforeInvoke){
        $null=& $BeforeInvoke @{workspaceId='fixture-case'}
        $script:events.Add('write')
        @{status='INVOKED'}
    }
    $null=Invoke-R18BatchStep apply 'step04-enterprise-apply' '机构'
    $happy=@($script:events.ToArray())
    $script:events.Clear();$script:reads=0;$script:rejectFinal=$true
    $errorCode=try{$null=Invoke-R18BatchStep apply 'step04-enterprise-apply' '机构'}catch{$_.Exception.Message}
    @{happy=$happy;blocked=@($script:events.ToArray());errorCode=$errorCode} | ConvertTo-Json -Depth 4 -Compress
  `);
  assert.deepEqual(result,{happy:['sample','sample','write'],blocked:['sample','sample'],errorCode:'R18_BATCH_PLAN_UNVERIFIED'});
});

test('the real button guard binds the target area and preserves the caller area for pre-invoke evidence',windows,()=>{
  const result=runPs(['review-ui.ps1'],String.raw`
    $RunDir=Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
    $script:observed=@{}
    function Assert-R18ActiveCase {@{workspaceId='fixture-case';product=@{mainPid=17;handle=41}}}
    function Get-R18Main {@{Current=@{ProcessId=17;NativeWindowHandle=41}}}
    function Get-R18Area($Name,$Main){$script:observed.buttonArea=$Name;$Main}
    function Resolve-R18VisibleButton($Pattern,$GetRoot,$FindTarget,$RequireScrollIntoView){
        $anchor=& $GetRoot
        $null=& $FindTarget $anchor $Pattern
        @{canInvoke=$true;diagnostic=@{snapshot=@{main=@{handle=41};target=@{runtimeId=@{status='available';value=@(101)}}}}}
    }
    function Save-R18GuardEvidence($Phase,$Data){'fixture-evidence'}
    function Test-ButtonArea($Area){
        Invoke-R18Button -Pattern '^Apply$' -ActionId 'fixture-action' -Area 'button-area' -FindTargets {param($Root,$NamePattern)} -BeforeInvoke {
            param($BoundScope)
            $script:observed.guardArea=$Area
            $script:observed.workspace=$BoundScope.workspaceId
            throw 'FIXTURE_STOP_BEFORE_INTENT'
        }
    }
    $script:observed.stopped=try{$null=Test-ButtonArea 'evidence-area'}catch{$_.Exception.Message}
    $script:observed | ConvertTo-Json -Depth 4 -Compress
  `);
  assert.deepEqual(result,{buttonArea:'button-area',guardArea:'evidence-area',workspace:'fixture-case',stopped:'FIXTURE_STOP_BEFORE_INTENT'});
});

test('parse signal and page probes retain the workspace, target page, and forwarded clock',windows,()=>{
  const result=runPs(['parse-ui.ps1'],String.raw`
    $script:sampleNumber=0
    $state=@{clockMs=0}
    $progress=@{}
    function Assert-R18ParseView($View,$WorkspaceId,[switch]$AllowOffscreenBinding,[switch]$AllowImportBusy){
      if($WorkspaceId -cne 'fixture-case' -or !$AllowOffscreenBinding){throw 'PARSE_BINDING_CHANGED'}
      if($View.utc -ceq 'page-1' -and !$AllowImportBusy){throw 'PARSE_PAGE_CHANGED'}
      $true
    }
    function Read-R18ParseView {
      $script:sampleNumber++
      switch($script:sampleNumber){
        1 {@{utc='pending';elements=@(@{name='批量解析案件材料';offscreen=$false})}}
        2 {@{utc='live';elements=@(@{name='批量解析案件材料';offscreen=$false})}}
        3 {@{utc='still-page-2';elements=@(@{name='批量解析案件材料';offscreen=$false})}}
        default {@{utc='page-1';elements=@(@{name='导入案件材料';offscreen=$true})}}
      }
    }
    function Measure-R18ParseSignals($View){[ordered]@{active=$View.utc -ceq 'live'}}
    $clock={$state.clockMs}
    $pause={param($Increment) $state.clockMs+=$Increment}
    $signal=Wait-R18ParseLiveSignal 'fixture-case' $progress -BudgetMs 1000 -Clock $clock -Pause $pause
    $page=Wait-R18ParsePage 'fixture-case' '01' $progress -BudgetMs 1000 -Clock $clock -Pause $pause
    @{signal=$signal;page=$page;clockMs=$state.clockMs;sampleCount=$script:sampleNumber;
      liveSamples=$progress.liveSignalDiagnostics.samples;pageSamples=$progress.pageWaitDiagnostics.samples} | ConvertTo-Json -Compress
  `);
  assert.deepEqual(result,{signal:'live',page:'page-1',clockMs:300,sampleCount:4,liveSamples:2,pageSamples:2});
});

test('a missing release area remains false and later navigation forwards the bound case scope',windows,()=>{
  const result=runPs(['controls.ps1','preview-ui.ps1','later-ui.ps1'],String.raw`
    $stage=@{id='step09-sign-tab'}
    $life=@{active=$true;anchor=@{mainPid=211;handle=42}}
    $script:events=[Collections.Generic.List[string]]::new()
    function Assert-R18NoSecretPrompt {}
    function Get-R18LaterScope {@{workspaceId='fixture-case'}}
    function Assert-R18LaterCase {Get-R18LaterScope}
    function Get-R18Main {'fixture-window'}
    function Set-R18StepPhase($Phase){}
    function Get-R18Area($Label,$Main){
        if($Main -cne 'fixture-window'){throw 'RELEASE_WINDOW_CHANGED'}
        $script:events.Add('check-area')
        throw 'R18_AREA_COUNT=0'
    }
    function Wait-R18Control($Pattern,$Area){
        if($Pattern -cne '^签署$' -or $Area -cne '受控发布'){throw 'RELEASE_TAB_BINDING_CHANGED'}
        $script:events.Add('tab-ready')
    }
    function Invoke-R18Button($Pattern,$ActionId,$ButtonArea,$ControlType,$GetCaseScope,[switch]$AllowNoScrollPattern){
        $scope=& $GetCaseScope
        if($scope.workspaceId -cne 'fixture-case' -or $scope.product.mainPid -ne 211 -or $scope.product.handle -ne 42){throw 'LATER_CASE_BINDING_CHANGED'}
        $script:events.Add($ActionId)
        @{status='INVOKED'}
    }
    $result=Select-R18LaterTab '签署'
    @{tab=$result.tab;businessAction=$result.businessAction;events=@($script:events.ToArray())}|ConvertTo-Json -Compress
  `);
  assert.deepEqual(result,{tab:'签署',businessAction:false,events:['check-area','step09-sign-tab-enter-release','tab-ready','step09-sign-tab']});
});
