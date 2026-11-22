import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const src=fileURLToPath(new URL('../../artifacts/WB-08/r4-round18-20261122-10/src/',import.meta.url)).replaceAll("'","''");
function runPs(script){
  return execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
    Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true});
}
function powershell(body){
  const script=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
    foreach($name in 'create-dialog','picker-fault','workspace-observe'){
      . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path '${src}' ($name+'.ps1')),[Text.Encoding]::UTF8)))
    }
    function Check($actual,$expected){if($actual -cne $expected){throw "unexpected value: $actual / $expected"}}
    ${body}
    'PASS'
  `;
  assert.match(runPs(script),/PASS/u);
}

test('R4-10 waits for the bound dialog with a monotonic cap and classifies close faults',
  {skip:process.platform!=='win32'},()=>powershell(`
    $fake=@{now=0;checks=0}
    Wait-R18PickerClosed @{} -CheckClosed {param($picker) $fake.checks++;$fake.checks -eq 3} -BudgetMs 500 `+
    `-Clock {$fake.now} -Pause {param($ms) $fake.now+=$ms}
    Check $fake.checks 3;Check $fake.now 300
    $fake=@{now=0;checks=0};$fault=$null
    try {Wait-R18PickerClosed @{} -CheckClosed {$false} -BudgetMs 330 -Clock {$fake.now} -Pause {param($ms) $fake.now+=$ms}}
    catch {$fault=$_.Exception.Message}
    Check $fake.now 330;Check $fault 'R18_NATIVE_DIALOG_CLOSE_TIMEOUT'
    Check (Get-R18CreateFailureCode 'dialog-close') 'R18_CREATE_DIALOG_CLOSE_FAILED'
    function Get-R18StepFault($record,$stage){@{stage=$stage;code='R18_UNCLASSIFIED_EXCEPTION'}}
    foreach($row in @(@{stage='import';kind='IMPORT'},@{stage='step10-import-negative';kind='NEGATIVE_IMPORT'},@{stage='open-recovery';kind='REOPEN'})){
      Check (Get-R18PickerStepFault $null $row.stage @{phase='dialog-close'}).code ('R18_'+$row.kind+'_DIALOG_CLOSE_FAILED')
    }
  `));

test('R4-10 rejects PID drift, a bad manifest, an old workspace and a product error with closed receipts',
  {skip:process.platform!=='win32'},()=>powershell(`
    $progress=@{phase='workspace-tree';cancel='DIALOG_ABSENT'}
    $id='586e7641-2ffe-46c2-bfbd-2f9917ecf449'
    $fakeWindow=@{Current=@{ProcessId=42;IsPassword=$false;Name="工作区编号：$id"}}
    $fakePassword=@{Current=@{ProcessId=42;IsPassword=$true;Name='private （PRODUCT_ERROR）'}}
    $fakeForeign=@{Current=@{ProcessId=21;IsPassword=$false;Name='foreign （PRODUCT_ERROR）'}}
    Check (Select-R18WorkspaceId @($fakeWindow,$fakeWindow,$fakePassword,$fakeForeign) 42 $progress) $id
    $productError=@{Current=@{ProcessId=42;IsPassword=$false;Name='private （PRODUCT_ERROR）'}}
    $fault=$null
    function Get-R18StepFault($record,$stage){@{stage=$stage;exceptionType=$record.Exception.GetType().FullName;hresult=$record.Exception.HResult}}
    try {Select-R18WorkspaceId @($fakeWindow,$productError) 42 $progress}
    catch {$fault=Get-R18CreateStepFault $_ 'create' $progress}
    Check $fault.code 'R18_CREATE_WORKSPACE_PRODUCT_ERROR'
    if (($fault|ConvertTo-Json -Compress) -match 'private|PRODUCT_ERROR）|586e7641'){throw 'fault contains raw UIA data'}

    $now=[DateTime]::UtcNow
    $install='C:\\Candidate';$exe=Join-Path $install 'runtime\\electron\\electron.exe'
    $anchor=@{mainPid=42;startedUtc=$now.ToString('o');exe=$exe;session=1}
    $pin=[pscustomobject]@{IdentityVerified=$true;Pid=42;StartedUtc=$anchor.startedUtc;Birth=$now}
    $pin | Add-Member ScriptMethod ExitProof { @{Checked=$true;Exited=$false} }
    $pin | Add-Member ScriptMethod BirthUtc { $this.Birth }
    $life=@{active=$true;pin=$pin;anchor=@{handle=37}}
    function Read-P3ReadinessProcess($id){@{pid=43;session=1;ownerSid='S-1-5-1';exe=$exe;startedUtc=$now}}
    $fault=$null
    try {Assert-R18WorkspaceProduct $anchor 37 $life 'S-1-5-1' $install $progress}
    catch {$fault=Get-R18CreateStepFault $_ 'create' $progress}
    Check $fault.code 'R18_CREATE_WORKSPACE_IDENTITY_FAILED'

    function Assert-P3Plain($path){Get-Item -LiteralPath $path -ErrorAction Stop}
    function Read-StepJson($path){[IO.File]::ReadAllText($path)|ConvertFrom-Json}
    function Get-P3Sha($bytes){$hash=[Security.Cryptography.SHA256]::Create();try{[BitConverter]::ToString($hash.ComputeHash($bytes)).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}}
    $prefix=Join-Path ([IO.Path]::GetTempPath()) 'wb08-observe-'
    $env:LOCALAPPDATA=$prefix+[guid]::NewGuid().ToString('n')
    $workspace=Join-Path $env:LOCALAPPDATA ('CaseRedactor\\workspaces\\'+$id)
    $cfg=Join-Path $workspace '00_任务配置'
    $path=Join-Path $cfg 'versions\\00000001.json'
    try {
      $null=New-Item -ItemType Directory -Path (Split-Path $path) -Force
      $publish='C:\\Test\\新目录';$label='合成案件'
      $manifest=@{workspaceId=$id;revision=1;caseLabel=$label;publishRoot=$publish;createdAt=$now.ToString('o')}
      $bytes=[Text.Encoding]::UTF8.GetBytes(($manifest | ConvertTo-Json -Compress))
      [IO.File]::WriteAllBytes($path,$bytes)
      $pointer=@{workspaceId=$id;revision=1;manifestSha256=Get-P3Sha $bytes}
      $pointerPath=Join-Path $cfg 'current.json'
      [IO.File]::WriteAllText($pointerPath,($pointer | ConvertTo-Json -Compress))
      Check (Read-R18WorkspaceManifest $id $label $publish ($now.AddSeconds(-3).ToString('o')) @() $progress).workspaceId $id
      foreach($row in @(@{started=$now.AddSeconds(3);existing=@();code='R18_CREATE_WORKSPACE_PREDATED'},
        @{started=$now.AddSeconds(-3);existing=@($workspace);code='R18_CREATE_WORKSPACE_PREDATED'},
        @{started=$now.AddSeconds(-3);existing=@();code='R18_CREATE_WORKSPACE_MANIFEST_FAILED';badDigest=$true})){
        if($row.badDigest){$pointer.manifestSha256='0'*64;[IO.File]::WriteAllText($pointerPath,($pointer | ConvertTo-Json -Compress))}
        $progress.phase='workspace-manifest';$fault=$null
        try {Read-R18WorkspaceManifest $id $label $publish ($row.started.ToString('o')) $row.existing $progress}
        catch {$fault=Get-R18CreateStepFault $_ 'create' $progress}
        Check $fault.code $row.code
      }
    } finally {
      $resolved=(Resolve-Path -LiteralPath $env:LOCALAPPDATA -ErrorAction SilentlyContinue).Path
      if($resolved -ceq $env:LOCALAPPDATA -and $resolved.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)){
        Remove-Item -LiteralPath $resolved -Recurse -Force
      }
    }
  `));

test('R4-10 confirms a separate native six-file picker once and returns after the original HWND closes',
  {skip:process.platform!=='win32'||process.env.WB08_RUN_NATIVE_PICKER_TEST!=='1',timeout:45000},()=>{
    const fixture=name=>fileURLToPath(new URL('fixtures/wb08-native-multi-picker.'+name,import.meta.url)).replaceAll("'","''");
    const output=runPs(`$ProgressPreference='SilentlyContinue'
      & ([scriptblock]::Create([IO.File]::ReadAllText('${fixture('ps1')}',[Text.Encoding]::UTF8)))
        '${src}' '${fixture('cs')}' -VerifyCloseWait`.replace(')))\n', '))) '));
    assert.match(output,/CLOSED_BEFORE_OBSERVATION/u);
    assert.match(output,/PASS exactFiles=6 intentBeforeConfirm=True fileOkCount=1/u);
  });

test('R4-10 samples fresh trees after stale UIA or no workspace and stops on every terminal fault',
  {skip:process.platform!=='win32'},()=>powershell(`
    $progress=@{};$fake=@{now=0;samples=0;proofs=0;manifests=0}
    $verify={param($phase) $phase.phase='workspace-identity';$fake.proofs++}
    $read={param($phase) $fake.samples++;switch($fake.samples){
      1 {throw [InvalidOperationException]::new('private wrapper',[Windows.Automation.ElementNotAvailableException]::new())}
      2 {return}
      3 {'00000000-0000-0000-0000-000000000001'}
    }}
    $manifest={param($id) $fake.manifests++; @{workspaceId=$id}}
    $record=Wait-R18NewWorkspace $progress -VerifyProduct $verify -ReadTree $read -ReadManifest $manifest `+
    `-BudgetMs 1500 -Clock {$fake.now} -Pause {param($ms) $fake.now+=$ms}
    Check $record.workspaceId '00000000-0000-0000-0000-000000000001'
    Check $fake.proofs 4;Check $fake.samples 3;Check $fake.manifests 1;Check $fake.now 480

    $fake=@{now=0;samples=0;proofs=0;manifests=0}
    $caught=$false
    try {Wait-R18NewWorkspace $progress -VerifyProduct $verify -ReadTree {throw [Windows.Automation.ElementNotAvailableException]::new()} `+
    `-ReadManifest $manifest -BudgetMs 500 -Clock {$fake.now} -Pause {param($ms) $fake.now+=$ms}}
    catch {$caught=$true}
    Check $caught $true;Check $fake.now 500;Check $fake.proofs 3;Check $fake.manifests 0
    Check (Get-R18CreateFailureCode $progress.phase) 'R18_CREATE_WORKSPACE_TIMEOUT_FAILED'

    foreach($row in @(
      @{phase='workspace-process'; verify={param($p) $p.phase='workspace-process';throw 'private process'}},
      @{phase='workspace-identity'; verify={param($p) $p.phase='workspace-identity';throw 'private identity'}},
      @{phase='workspace-tree'; verify=$verify; read={throw [InvalidOperationException]::new('private product error')}},
      @{phase='workspace-manifest'; verify=$verify; read={'id'}; manifest={throw 'private manifest'}}
    )){
      $fake.now=0;$fake.samples=0;$caught=$false
      $tree=if($row.read){$row.read}else{{$fake.samples++;'id'}}
      $pin=if($row.manifest){$row.manifest}else{{$fake.manifests++;@{workspaceId='id'}}}
      try {Wait-R18NewWorkspace $progress -VerifyProduct $row.verify -ReadTree $tree -ReadManifest $pin `+
      `-Clock {$fake.now} -Pause {param($ms) $fake.now+=$ms}}
      catch {$caught=$true}
      Check $caught $true;Check $fake.now 0;Check $fake.manifests 0;Check $progress.phase $row.phase
      $code='R18_CREATE_'+$row.phase.ToUpperInvariant().Replace('-','_')+'_FAILED'
      Check (Get-R18CreateFailureCode $progress.phase) $code
    }
  `));
