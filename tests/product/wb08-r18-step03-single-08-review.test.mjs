import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {inspectR18Sources} from '../../artifacts/WB-08/r18-step03-single-20261121-08/local-tools/prepare-step03.mjs';
import {groupPreparationReady} from '../../artifacts/WB-08/r18-step03-single-20261121-08/local-tools/single-material-step03.mjs';

const root = fileURLToPath(new URL('../../',import.meta.url));
const old = 'artifacts/WB-08/step03-chain-20261116/check-01/bridge-chain-read-idle.json';
const runner = 'artifacts/WB-08/r18-step03-single-20261121-08/local-tools/runner.ps1';
const text = name => fs.readFileSync(path.join(root,name),'utf8');
const view = JSON.parse(text(old).replace(/^\uFEFF/u,'')).output;
function ps(script,data) {
  const child = spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
    Buffer.from("$ErrorActionPreference='Stop'\n"+script,'utf16le').toString('base64')],{
    cwd:root,input:JSON.stringify(data),encoding:'utf8',env:{...process.env},maxBuffer:1024*1024,
  });
  assert.equal(child.status,0,child.stderr || child.stdout);
  return child.stdout.trim();
}
const load = String.raw`
[Console]::InputEncoding=[Text.UTF8Encoding]::new($false)
$data=[Console]::In.ReadToEnd() | ConvertFrom-Json
function Get-FunctionText($source,$name) {
  $ast=[Management.Automation.Language.Parser]::ParseInput($source,[ref]$null,[ref]$null)
  $nodes=@($ast.FindAll({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq $name},$true))
  if ($nodes.Count -ne 1){throw "missing function $name"}
  $nodes[0].Extent.Text
}
`;
test('07 strict wait reproduces the automatic snapshot error; 08 waits on the same archived view without hiding it', () => {
  const source = inspectR18Sources().chain;
  const input = Array.isArray(view) ? view[0] : view;
  const archived = input?.view ?? input;
  assert.equal(archived.errors.length,1);
  const result = ps(load+String.raw`
    $view=$data.view;$scope=@{workspaceId=$view.workspaceId}
    function Get-R18View { $view }
    function Assert-R18ViewScope($v,$s){if($v.workspaceId -cne $s.workspaceId){throw 'SCOPE_DRIFT'}}
    function Assert-R18NoViewErrors($v){if($v.errors.Count){throw 'R18_STEP03_PRODUCT_ERROR'}}
    function Assert-R18ResolveNoneForPreparation($s){if($script:bad){throw 'RESOLVE_EXISTS'}}
    . ([scriptblock]::Create((Get-FunctionText $data.old 'Wait-R18Step03Button')))
    try {$null=Wait-R18Step03Button $scope '读取本案复核数据';throw 'OLD_ACCEPTED'}catch{if($_.Exception.Message -cne 'R18_STEP03_PRODUCT_ERROR'){throw}}
    . ([scriptblock]::Create($data.helper))
    . ([scriptblock]::Create((Get-FunctionText $data.ui 'Wait-R18Step03Button')))
    $accepted=Wait-R18Step03Button $scope '读取本案复核数据' -ReviewPhase BeforeGroup
    if($accepted.errors.Count -ne 1){throw 'RAW_ERROR_LOST'}
    $script:bad=$true
    try {$null=Wait-R18Step03Button $scope '读取本案复核数据' -ReviewPhase BeforeGroup;throw 'UNSAFE'}catch{if($_.Exception.Message -cne 'RESOLVE_EXISTS'){throw}}
    $script:bad=$false
    foreach($change in 'mixed','wrongPanel','duplicate','wrongWorkspace','strict'){
      $view=$data.view | ConvertTo-Json -Depth 25 | ConvertFrom-Json
      switch($change){
        mixed {$view.errors+=@('PRIVATE_CANARY')}
        wrongPanel {($view.rows|Where-Object id -ceq 'review-title').id='other'}
        duplicate {$view.rows+=@($view.rows|Where-Object id -ceq 'review-title')}
        wrongWorkspace {$view.workspaceId='other'}
      }
      try {$null=Wait-R18Step03Button $scope '读取本案复核数据' -ReviewPhase $(if($change -ceq 'strict'){'Strict'}else{'BeforeGroup'});throw 'UNSAFE'}
      catch {if($_.Exception.Message -ceq 'UNSAFE'){throw}}
    }
    'PASS'`, {view:archived,old:text('artifacts/WB-08/r18-step03-single-20261121-07/state/main/chain/transfer/review-ui.ps1'),
    ui:source.get('review-ui.ps1').bytes.toString(),helper:source.get('review-diagnostics.ps1')?.bytes.toString() ?? ''});
  assert.equal(result,'PASS');
});

test('runner maps nested exceptions to closed fields including phase, type and signed HRESULT', () => {
  const result=ps(load+String.raw`
    . ([scriptblock]::Create((Get-FunctionText $data.runner 'Get-R18StepFault')))
    try {
      try {throw [IO.IOException]::new('C:\PRIVATE_CANARY\material')}
      catch {$_.Exception.Data['R18Phase']='enter03';throw}
    }catch{$fault=Get-R18StepFault $_ 'review'}
    $fault|ConvertTo-Json -Compress
    try {throw 'R18_PRIVATE_CANARY'}catch{(Get-R18StepFault $_ 'PRIVATE_CANARY')|ConvertTo-Json -Compress}
  `,{runner:text(runner)});
  assert.doesNotMatch(result,/PRIVATE_CANARY|material/);
  const [io,unknown]=result.split(/\r?\n/u).map(line=>JSON.parse(line));
  assert.deepEqual(io,{stage:'review',phase:'enter03',code:'R18_STEP_IO_ERROR',exceptionType:'System.IO.IOException',hresult:-2146232800});
  assert.deepEqual(Object.keys(unknown).sort(),Object.keys(io).sort());
  assert.equal(unknown.stage,'UNKNOWN');
  assert.equal(unknown.code,'R18_UNCLASSIFIED_EXCEPTION');
});

test('resolve and pre-refresh can observe the bound passive panel; final capture waits for an error-free rendered snapshot', () => {
  const source=inspectR18Sources().chain;
  const result=ps(load+String.raw`
    $scope=@{workspaceId=$data.view.workspaceId};$RunDir=$env:TEMP
    function Assert-R18ViewScope($v,$s){if($v.workspaceId -cne $s.workspaceId){throw 'SCOPE_DRIFT'}}
    function Read-R18GroupFact($p){if($p.EndsWith('intent.json')){
      return @{value=@{workspaceId=$scope.workspaceId;control='生成初始跨文件分组';actionId='step03-initial-groups'}}
    };@{value=@{workspaceId=$scope.workspaceId;status='GROUP_PREPARATION_VIEW_ONLY';resolveNone=@{state='none'};scanContainerSha256='pinned'}}}
    function Read-R18ActiveResource($name){@{sha256=$script:scan}}
    function Get-R18View {
      $script:calls++
      if($script:calls -gt 1){ $data.view.errors=@();($data.view.rows|Where-Object id -ceq 'review-title').name='复核进度' }
      $data.view
    }
    . ([scriptblock]::Create($data.helper))
    . ([scriptblock]::Create((Get-FunctionText $data.ui 'Wait-R18Step03Button')))
    $script:scan='different'
    try {$null=Get-R18ReviewDiagnosticState $data.view $scope AfterGroup;throw 'UNSAFE'}catch{if($_.Exception.Message -cne 'R18_REVIEW_GROUP_BINDING'){throw}}
    $script:scan='pinned'
    if((Get-R18ReviewDiagnosticState $data.view $scope AfterGroup) -cne 'PASSIVE_SNAPSHOT_REFUSAL'){throw 'PHASE'}
    $script:calls=0
    $final=Wait-R18Step03Button $scope '读取本案复核数据' -ReviewPhase Final
    if($script:calls -ne 2 -or $final.errors.Count -ne 0){throw 'FINAL_ACCEPTED_STALE'}
    'PASS'`,{view:view[0].view,helper:source.get('review-diagnostics.ps1').bytes.toString(),ui:source.get('review-ui.ps1').bytes.toString()});
  assert.equal(result,'PASS');
  const note=view[0].view.errors[0];
  const report={status:'GROUP_PREPARATION_VIEW_ONLY',reviewDiagnostic:'PASSIVE_SNAPSHOT_REFUSAL',rawDiagnostics:[note],view:{errors:[note]}};
  assert(groupPreparationReady(report));
  assert(!groupPreparationReady({...report,view:{errors:[note,'unknown']}}));
  assert(!groupPreparationReady({...report,reviewDiagnostic:'CLEAR'}));
  assert(!groupPreparationReady({...report,rawDiagnostics:['other']}));
  assert(!groupPreparationReady({...report,status:'BLOCKED'}));
});

test('a failed verified review entry publishes one closed mailbox response and retains its original fault for result.json', () => {
  const result=ps(load+String.raw`
    . ([scriptblock]::Create((Get-FunctionText $data.runner 'Get-R18StepFault')))
    $ast=[Management.Automation.Language.Parser]::ParseInput($data.runner,[ref]$null,[ref]$null)
    $handler=$ast.Find({param($n) $n -is [Management.Automation.Language.CatchClauseAst] -and $n.Body.Extent.Text.Contains('$fault=Get-R18StepFault')},$true)
    if(!$handler){throw 'NO_HANDLER'}
    $script=$handler.Extent.Text
    $config=@{run='test'};$step=@{phase='chain';id='review'};$index=21;$stage='review'
    $pendingResponse=Join-Path $env:TEMP ([guid]::NewGuid().ToString()+'.json')
    function Write-R18Receipt($file,$body){if($file -ne $pendingResponse){throw 'UNEXPECTED_WRITE'};$script:receipt=$body;$script:calls++}
    $calls=0
    . ([scriptblock]::Create("try {throw [System.TimeoutException]::new('PRIVATE_CANARY')} "+$script))
    if($calls -ne 1 -or $receipt.report.fault.code -ne 'R18_STEP_TIMEOUT' -or $receipt.report.status -ne 'BLOCKED' -or $receipt.files.Count -ne 0 -or $receipt.index -ne 21 -or $receipt.id -ne 'review' -or $fault -ne $receipt.report.fault){throw 'INVALID_TERMINAL_RECEIPT'}
    $receipt|ConvertTo-Json -Depth 8 -Compress
  `,{runner:text(runner)});
  assert.doesNotMatch(result,/PRIVATE_CANARY/);
  assert.equal(JSON.parse(result).report.fault.exceptionType,'System.TimeoutException');
});

test('the separate grouping request rechecks readiness and stops before its one allowed submission', () => {
  const source=inspectR18Sources().chain.get('generate-groups-once.ps1').bytes.toString();
  const result=ps(load+String.raw`
    $entry=[scriptblock]::Create($data.source)
    $start=$data.source.IndexOf('$livePreparation=Wait-R18GroupPreparationView')
    $end=$data.source.IndexOf('$evidence=Save-R18GuardEvidence',$start)
    $check=[scriptblock]::Create($data.source.Substring($start,$end-$start))
    function Wait-R18GroupPreparationView($s){@{ready=$script:ready;view=@{workspaceId=$s.workspaceId}}}
    $scope=@{workspaceId='id'};$script:ready=$false
    try {. $check;throw 'UNSAFE'}catch{if($_.Exception.Message -cne 'R18_GROUP_PREPARATION_NOT_READY'){throw}}
    $script:ready=$true;. $check
    if($view.workspaceId -cne 'id'){throw 'VIEW_DRIFT'}
    'PASS'`,{source});
  assert.equal(result,'PASS');
  assert.equal((source.match(/\$intent=Invoke-R18Button/g) ?? []).length,1);
});
