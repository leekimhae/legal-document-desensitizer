import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmdirSync,unlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const root=new URL('../../artifacts/WB-08/r4-round18-20261121-04/',import.meta.url);
const path=name=>fileURLToPath(new URL(name,root)).replaceAll("'","''");
const bytes=name=>readFileSync(new URL(name,root));
const json=name=>JSON.parse(bytes(name).toString('utf8'));
const ps=code=>execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
  Buffer.from("$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';"+code,'utf16le').toString('base64')],{encoding:'utf8'});

test('create selects the uniquely owned native picker without depending on the main UIA tree', {skip:process.platform!=='win32'}, () => {
  assert.match(ps(`
    . ([scriptblock]::Create([IO.File]::ReadAllText('${path('src/create-dialog.ps1')}')))
    function Window($handle,$process,$class,$name){[pscustomobject]@{Current=[pscustomobject]@{NativeWindowHandle=$handle;ProcessId=$process;ClassName=$class;Name=$name;IsOffscreen=$false}}}
    $owned=Window 11 700 '#32770' 'picker'
    $stale=Window 12 700 '#32770' 'picker'
    $other=Window 13 701 '#32770' 'picker'
    $owner={param($handle) if($handle.ToInt64() -eq 11){[intptr]20}else{[intptr]21}}
    $found=Find-R18OwnedCreateDialog @($stale,$other,$owned) 'picker' 700 ([intptr]20) $owner
    if($found.Current.NativeWindowHandle -ne 11){throw 'WRONG_DIALOG'}
    $missing=Find-R18OwnedCreateDialog @($stale,$other) 'picker' 700 ([intptr]20) $owner
    if($missing){throw 'OTHER_DIALOG_ACCEPTED'}
    try {$null=Find-R18OwnedCreateDialog @($owned,$owned) 'picker' 700 ([intptr]20) $owner;throw 'AMBIGUOUS_ACCEPTED'}
    catch {if($_.Exception.Message -cne 'R18_CREATE_DIALOG_AMBIGUOUS'){throw}}
    'PASS'
  `),/PASS/);
});

test('a visible same-process non-password confirmation control is required and errors are closed', {skip:process.platform!=='win32'}, () => {
  assert.match(ps(`
    . ([scriptblock]::Create([IO.File]::ReadAllText('${path('src/create-dialog.ps1')}')))
    function Control($id,$pidValue,$type,$offscreen,$password){[pscustomobject]@{Current=[pscustomobject]@{AutomationId=$id;ProcessId=$pidValue;ControlType=[pscustomobject]@{ProgrammaticName=$type};IsEnabled=$true;IsOffscreen=$offscreen;IsPassword=$password}}}
    $good=Control '1' 9 'ControlType.Button' $false $false
    $other=Control '1' 10 'ControlType.Button' $false $false
    $hidden=Control '1' 9 'ControlType.Button' $true $false
    $secret=Control '1' 9 'ControlType.Button' $false $true
    $edit=Control '1' 9 'ControlType.Edit' $false $false
    $result=Find-R18CreateButton @($good,$other,$hidden,$secret,$edit) '1' 9
    if($result -ne $good){throw 'WRONG_BUTTON'}
    try{$null=Find-R18CreateButton @($good,$good) '1' 9;throw 'AMBIGUOUS_ACCEPTED'}
    catch{if($_.Exception.Message -cne 'R18_CREATE_DIALOG_BUTTON_NOT_UNIQUE'){throw}}
    if((Get-R18CreateFailureCode 'dialog-wait') -cne 'R18_CREATE_DIALOG_WAIT_FAILED'){throw 'BAD_WAIT'}
    if((Get-R18CreateFailureCode 'native-path') -cne 'R18_CREATE_NATIVE_PATH_FAILED'){throw 'BAD_PATH'}
    if((Get-R18CreateFailureCode 'unknown') -cne 'R18_CREATE_EXECUTION_FAILED'){throw 'BAD_FALLBACK'}
    'PASS'
  `),/PASS/);
});

test('the old picker stops if the main provider is unavailable, but the bound picker still works', {skip:process.platform!=='win32'}, () => {
  const historical=bytes('../r4-round18-20261121-03/payload/runner/controls.ps1').toString('utf8');
  const oldPicker=historical.slice(historical.indexOf('function Get-R18Dialog'),historical.indexOf('function Get-R18Tree'));
  assert.match(ps(`
    ${oldPicker}
    function Get-R18Main {throw 'R4_MAIN_WINDOW_COUNT=0'}
    try {$null=Get-R18Dialog 'picker';throw 'OLD_PICKER_DID_NOT_FAIL'}
    catch {if($_.Exception.Message -cne 'R4_MAIN_WINDOW_COUNT=0'){throw}}
    . ([scriptblock]::Create([IO.File]::ReadAllText('${path('src/create-dialog.ps1')}')))
    $dialog=[pscustomobject]@{Current=[pscustomobject]@{Name='picker';ClassName='#32770';ProcessId=42;IsOffscreen=$false;NativeWindowHandle=7}}
    $found=Find-R18OwnedCreateDialog @($dialog) 'picker' 42 ([intptr]17) {param($h) [intptr]17}
    if($found -ne $dialog){throw 'BOUND_PICKER_LOST'}
    'PASS'
  `),/PASS/);
});

test('create failures cancel only the pinned picker and emit closed diagnostics for both create stages', {skip:process.platform!=='win32'}, () => {
  assert.match(ps(`
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
    . ([scriptblock]::Create([IO.File]::ReadAllText('${path('src/create-dialog.ps1')}')))
    . ([scriptblock]::Create([IO.File]::ReadAllText('${path('payload/runner/fault.ps1')}')))
    $config=@{steps=@(@{id='create'},@{id='step10-create-negative'})}
    $current=@{dialog=[pscustomobject]@{Current=[pscustomobject]@{NativeWindowHandle=7}};calls=0}
    $read={$current.dialog}
    $cancel={param($picker) $current.calls++;$picker}
    if((Invoke-R18CreateCancellation $read $cancel 8) -cne 'DIALOG_CHANGED'){throw 'CHANGED_WINDOW'}
    if((Invoke-R18CreateCancellation $read $cancel 7) -cne 'CANCEL_INVOKED'){throw 'NO_CANCELLATION'}
    if((Invoke-R18CreateCancellation $read {throw 'private cancel detail'} 7) -cne 'CANCEL_FAILED'){throw 'CANCEL_ERROR_MAPPED_WRONGLY'}
    if((Invoke-R18CreateCancellation {} $cancel 7) -cne 'DIALOG_ABSENT' -or $current.calls -ne 1){throw 'EXTRA_CANCEL'}
    foreach($id in 'create','step10-create-negative'){
      try {throw 'C:\\private-path\\private-material'} catch {
        $fault=Get-R18CreateStepFault $_ $id @{phase='native-path';cancel='CANCEL_INVOKED'}
      }
      if($fault.phase -cne 'native-path' -or $fault.stage -cne $id -or $fault.code -cne 'R18_CREATE_NATIVE_PATH_FAILED' -or
         $fault.exceptionType -cne 'System.Management.Automation.RuntimeException' -or $fault.hresult -isnot [int] -or
         $fault.createDialogCancellation -cne 'CANCEL_INVOKED' -or ($fault|ConvertTo-Json) -match 'private'){throw 'UNSAFE_CREATE_FAULT'}
    }
    'PASS'
  `),/PASS/);
});

test('create revalidates with a fresh sample and cancels a failing picker without retrying create', {skip:process.platform!=='win32'}, () => {
  const directory=mkdtempSync(join(tmpdir(),'wb08-r18-04-create-'));
  const files=['step1-lib.ps1','initial-readiness-p3.ps1','readiness-poll.ps1'].map(name=>join(directory,name));
  try{
    for(const file of files)writeFileSync(file,'# Mock dependency.\n');
    assert.match(ps(`
      . ([scriptblock]::Create([IO.File]::ReadAllText('${path('src/create-dialog.ps1')}')))
      $RunDir='${directory.replaceAll("'","''")}'
      $Install=$RunDir;$PublishParent=$RunDir;$ExpectedRoot=Join-Path $RunDir 'uncreated'
      $CaseLabel='case';$FolderTitle='picker';$SpecialConfig=@{expectedIdentity='tester';expectedSession=1}
      $createProgress=@{phase='request';cancel='NOT_ATTEMPTED'}
      $scenario=@{calls=[Collections.Generic.List[string]]::new();newButton=[object]::new();oldButton=[object]::new();samples=0}
      $picker=[pscustomobject]@{Current=[pscustomobject]@{NativeWindowHandle=91}}
      function Read-StepJson($File){@{identity='tester';session=1;entry=Join-Path $Install 'start-portable.cmd';mainPid=700}}
      function Save-StepEvidence($Name,$Receipt){$scenario.calls.Add($Name)}
      function Wait-R18InitialReadiness($Anchor,$Install,$CaseLabel,$BudgetMs,[ref]$Controls){
        if($BudgetMs -le 0 -or $BudgetMs -gt 30000){throw 'INVALID_PRECREATE_BUDGET'}
        $scenario.samples++
        $Controls.Value=@{button=if($scenario.samples -eq 1){$scenario.oldButton}else{$scenario.newButton};handle=[intptr]28}
        @{status='READY_TO_CREATE'}
      }
      function Invoke-StepElement($Element){
        if([object]::ReferenceEquals($Element,$scenario.newButton)){$scenario.calls.Add('create');return}
        if($Element -ceq 'cancel'){$scenario.calls.Add('cancel');return}
        throw 'WRONG_ACTIVATION'
      }
      function Wait-R18OwnedCreateDialog($Title,$ProductPid,$MainHandle){
        if($Title -cne 'picker' -or $ProductPid -ne 700 -or $MainHandle -ne [intptr]28){throw 'PICKER_NOT_BOUND'}
        $picker
      }
      function Read-R18OwnedCreateDialog($Title,$ProductPid,$MainHandle){Wait-R18OwnedCreateDialog $Title $ProductPid $MainHandle}
      function Read-R18CreateButton($Dialog,$Id,$ProductPid){
        if($Dialog -ne $picker -or $Id -cne '2' -or $ProductPid -ne 700){throw 'WRONG_CANCELLATION'}
        'cancel'
      }
      function Set-R18NativePath($Title,$PathText,$Dialog){
        if($Title -cne 'picker' -or $PathText -cne $PublishParent -or $Dialog -ne $picker){throw 'NATIVE_PATH_NOT_BOUND'}
        $scenario.calls.Add('set-path')
        throw 'FIRST_NATIVE_FAILURE'
      }
      try{
        $null=& ([scriptblock]::Create([IO.File]::ReadAllText('${path('payload/runner/pre-create.ps1')}')))
        throw 'CREATE_SHOULD_FAIL'
      }catch{if($_.Exception.Message -cne 'FIRST_NATIVE_FAILURE'){throw}}
      if($createProgress.phase -cne 'native-path' -or $createProgress.cancel -cne 'CANCEL_INVOKED' -or
         $scenario.samples -ne 2 -or ($scenario.calls -join ',') -cne 'r18-pre-create-first.json,create-intent.json,create,set-path,cancel'){
        throw 'FAILURE_SEQUENCE_INVALID'
      }
      'PASS'
    `),/PASS/);
  }finally{
    for(const file of files)unlinkSync(file);
    rmdirSync(directory);
  }
});

test('all packaged PowerShell sources parse under Windows PowerShell', {skip:process.platform!=='win32'}, () => {
  assert.match(ps(`
    $files=@(Get-ChildItem -LiteralPath '${path('payload/runner/')}' -File -Filter '*.ps1')
    if($files.Count -lt 100){throw 'PAYLOAD_INCOMPLETE'}
    foreach($file in $files){
      $tokens=$null;$errors=$null
      $null=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($file.FullName),[ref]$tokens,[ref]$errors)
      if(@($errors).Count){throw ($file.Name+' '+$errors[0].Message)}
    }
    'PASS'
  `),/PASS/);
});

test('04 pins the create repair, prior closeout, ASCII paths and 113 operator-led stages', () => {
  const manifest=json('manifest.json'),prev=json('../r4-round18-20261121-03/manifest.json');
  assert.deepEqual(manifest.businessSteps,prev.businessSteps);
  assert.equal(manifest.businessSteps.length,113);
  assert(manifest.outputRoot.endsWith('\\WB08-R4-Round18-20261121-04'));
  assert.equal(manifest.archive.run03.remaining,false);
  assert.equal(manifest.releaseProtection.algorithm,prev.releaseProtection.algorithm);
  const runner=json('payload/runner/runner-config.json');
  assert(runner.protection.additionalRoots.includes(prev.outputRoot));
  for(const name of ['src/create-dialog.ps1','src/create-flow.ps1','payload/runner/create-dialog.ps1','payload/runner/pre-create.ps1','payload/runner/step10-create-negative.ps1','payload/runner/native-path.ps1']){
    assert.equal(manifest.files[name].sha256,createHash('sha256').update(bytes(name)).digest('hex'),name);
  }
  const receipt=json('local-preflight.json');
  assert.equal(receipt.main.vmActions,0);
  assert.equal(receipt.network.vmActions,0);
  assert.equal(receipt.manifestSha256,createHash('sha256').update(bytes('manifest.json')).digest('hex'));
  assert.equal(manifest.candidate.pins.length,15);
  assert.deepEqual(manifest.budgets,prev.budgets);
  assert.equal(manifest.files['payload/runner/release-tree.cs'].sha256,prev.files['payload/runner/release-tree.cs'].sha256);
  assert.match(bytes('payload/runner/step1-lib.ps1').toString(),/WB08-R4-Round18-20261121-04\\positive'/u);
  assert.match(bytes('payload/runner/negative-lib.ps1').toString(),/WB08-R4-Round18-20261121-04\\negative'/u);
  assert.match(bytes('payload/runner/review-ui.ps1').toString(),/WB08-R4-Round18-20261121-04\\positive\\02_Agent/u);
  assert.equal(receipt.vmActions,0);
  assert.equal(receipt.transportFactoryOrBrokerCalls,0);
  assert.equal(receipt.authorizationPresent,false);
  assert.equal(receipt.statePresent,false);
});
