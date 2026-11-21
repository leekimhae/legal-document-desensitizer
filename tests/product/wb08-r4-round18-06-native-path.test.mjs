import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const dir=new URL('../../artifacts/WB-08/r4-round18-20261121-06/',import.meta.url);
const bytes=name=>readFileSync(new URL(name,dir));
const source=name=>bytes(name).toString('utf8');
const read=name=>JSON.parse(source(name));
const psPath=name=>fileURLToPath(new URL(name,dir)).replaceAll("'","''");
const ps=code=>execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
  Buffer.from("$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';"+code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true});
const include=name=>". ([scriptblock]::Create([IO.File]::ReadAllText('"+psPath(name)+"')))\n";

test('an edit and confirmation can initialize late within a monotonic budget', {skip:process.platform!=='win32'}, () => {
  assert.match(ps(include('src/create-dialog.ps1')+`
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
    $state=@{elapsed=0; reads=0}
    $clock={$state.elapsed}
    $pause={param($ms) $state.elapsed+=$ms}
    $target=[object]::new()
    $control=Wait-R18PickerControl {
      $state.reads++
      if($state.reads -eq 1){throw [Windows.Automation.ElementNotAvailableException]::new()}
      if($state.reads -eq 3){$target}
    } 'R18_NATIVE_PATH_EDIT_WAIT' -Clock $clock -Pause $pause -BudgetMs 400
    if($control -ne $target -or $state.reads -ne 3){throw 'DELAYED_EDIT_NOT_OBSERVED'}
    $state.reads=0
    $confirmed=Wait-R18PickerControl {if(++$state.reads -eq 2){$target}} 'R18_NATIVE_CONFIRM_WAIT' -Clock $clock -Pause $pause -BudgetMs 600
    if($confirmed -ne $target -or $state.reads -ne 2){throw 'DELAYED_CONFIRM_NOT_OBSERVED'}
    try{$null=Wait-R18PickerControl {} 'R18_NATIVE_CONFIRM_WAIT' -Clock $clock -Pause $pause -BudgetMs 480;throw 'DEADLINE_NOT_ENFORCED'}
    catch{if($_.Exception.Message -cne 'R18_NATIVE_CONFIRM_WAIT' -or $state.elapsed -ne 480){throw}}
    'PASS'
  `),/PASS/);
});

test('the Run 08 editor selectors stay on the bound dialog and path failures use closed codes', {skip:process.platform!=='win32'}, () => {
  assert.match(ps(include('src/create-dialog.ps1')+include('src/native-path.ps1')+`
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
    function Edit($id,$name,$password=$false){
      [pscustomobject]@{Current=[pscustomobject]@{AutomationId=$id;Name=$name;ProcessId=940;
        IsEnabled=$true;IsOffscreen=$false;IsPassword=$password};Parent=$null}
    }
    $token=Edit 'unreserved' 'File name:'
    $private=Edit '1148' 'private' $true
    $nested=Edit '1001' 'ordinary'
    $nested.Parent=Edit 'FileNameControlHost' 'parent'
    if((Find-R18NativePathEdit @($token,$private) {param($e) $e.Parent}) -ne $token){throw 'LOCALIZED_EDIT_MISSED'}
    if((Find-R18NativePathEdit @($nested,$private) {param($e) $e.Parent}) -ne $nested){throw 'PROVEN_NESTED_EDIT_MISSED'}
    $state=@{mode='edit';writes=0;reads=0}
    $pattern=[pscustomobject]@{Current=[pscustomobject]@{Value='';IsReadOnly=$false}}
    $pattern | Add-Member ScriptMethod SetValue {
      param($text) $state.writes++
      if($state.mode -ceq 'write'){throw 'PRIVATE WRITE DETAIL'}
      if($state.mode -ceq 'good'){$this.Current.Value=$text}
    }
    function Read-R18NativePathPattern($Picker){if($state.mode -cne 'edit'){$pattern}}
    function Get-R18BoundPickerDialog($Picker){[pscustomobject]@{owned=$true}}
    function Read-R18PickerButton($BoundDialog){if($state.mode -ceq 'good'){'confirmation'}}
    function Wait-R18PickerControl($Read,$TimeoutCode,$BudgetMs,$Clock){
      $value=& $Read
      if(!$value){throw $TimeoutCode}
      $value
    }
    $cases=@{edit='R18_NATIVE_PATH_EDIT_WAIT';write='R18_NATIVE_PATH_SET_VALUE';read='R18_NATIVE_PATH_READBACK'}
    foreach($name in 'edit','write','read'){
      $state.mode=$name
      try{$null=Set-R18NativePath @{} 'PRIVATE PATH';throw 'SHOULD_FAIL'}
      catch{if((Get-R18NativePickerFaultCode $_) -cne $cases[$name] -or $_.Exception.Message -match 'PRIVATE'){throw}}
    }
    $state.mode='good'
    if((Set-R18NativePath @{} 'PRIVATE PATH') -cne 'confirmation' -or $state.writes -ne 3){throw 'WRONG_SUBMISSION'}
    'PASS'
  `),/PASS/);
});

test('native IDCANCEL is queued only on the unique pinned dialog HWND', {skip:process.platform!=='win32'}, () => {
  assert.match(ps(include('src/create-dialog.ps1')+`
Add-Type -Path '${psPath('src/native-dialog.cs')}'
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class NativePickerFixture {
    [StructLayout(LayoutKind.Sequential)]
    struct Message { public IntPtr Handle; public uint Id; public IntPtr WParam, LParam; public uint Time; public int X,Y; public uint Private; }
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr CreateWindowEx(int ex, string type, string text, uint style,
        int x, int y, int width, int height, IntPtr owner, IntPtr menu, IntPtr instance, IntPtr data);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr handle,int command);
    [DllImport("user32.dll")] public static extern bool DestroyWindow(IntPtr handle);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    static extern bool PeekMessage(out Message message,IntPtr handle,uint min,uint max,uint remove);
    public static IntPtr Make(string type,string text,IntPtr owner) {
        var handle=CreateWindowEx(0,type,text,0x80000000,-30000,-30000,8,8,owner,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero);
        if (handle==IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
        ShowWindow(handle,4);
        return handle;
    }
    public static int ReadCommand(IntPtr handle) {
        Message message;
        return PeekMessage(out message,handle,0x0111,0x0111,1) ? message.WParam.ToInt32() : -1;
    }
}
'@
$owner=$dialog=$foreign=$duplicate=[intptr]::Zero
try {
    $title='WB08 test directory '+[Guid]::NewGuid().ToString()
    $owner=[NativePickerFixture]::Make('STATIC','owner',[intptr]::Zero)
    $dialog=[NativePickerFixture]::Make('#32770',$title,$owner)
    $foreign=[NativePickerFixture]::Make('#32770',$title,[intptr]::Zero)
    $duplicate=[NativePickerFixture]::Make('#32770',$title,$owner)
    $picker=@{pid=$PID;owner=$owner;title=$title;handle=$dialog}
    if((Invoke-R18CreateCancellation $null) -cne 'DIALOG_UNBOUND'){throw 'UNBOUND_CANCEL'}
    if((Invoke-R18CreateCancellation $picker) -cne 'DIALOG_CHANGED'){throw 'AMBIGUOUS_CANCEL'}
    $null=[NativePickerFixture]::DestroyWindow($duplicate)
    $duplicate=[intptr]::Zero
    if([NativePickerFixture]::ReadCommand($dialog) -ne -1){throw 'AMBIGUOUS_COMMAND_QUEUED'}
    $picker.handle=$foreign
    if((Invoke-R18CreateCancellation $picker) -cne 'DIALOG_CHANGED'){throw 'FOREIGN_CANCEL'}
    $picker.handle=$dialog
    if((Invoke-R18CreateCancellation $picker) -cne 'CANCEL_POSTED'){throw 'CANCEL_NOT_QUEUED'}
    if([NativePickerFixture]::ReadCommand($dialog) -ne 2 -or [NativePickerFixture]::ReadCommand($foreign) -ne -1){throw 'WRONG_COMMAND'}
    if([NativePickerFixture]::ReadCommand($dialog) -ne -1){throw 'CANCEL_QUEUED_TWICE'}
    'PASS'
}finally{
    foreach($handle in $duplicate,$foreign,$dialog,$owner){if($handle){$null=[NativePickerFixture]::DestroyWindow($handle)}}
}
  `),/PASS/);
});

test('06 pins all picker consumers and preserves the approved zero-action preparation boundary', () => {
  const manifest=read('manifest.json');
  const previous=read('../r4-round18-20261121-05/manifest.json');
  const config=read('payload/runner/runner-config.json');
  const proof=read('local-preflight.json');
  assert.deepEqual(manifest.businessSteps,previous.businessSteps);
  assert.equal(manifest.businessSteps.length,113);
  assert.deepEqual(manifest.candidate,previous.candidate);
  assert.deepEqual(manifest.budgets,previous.budgets);
  assert.equal(manifest.archive.run05.remaining,false);
  assert.equal(manifest.archive.run05.manualCloseConfirmed,true);
  assert(manifest.outputRoot.endsWith('\\WB08-R4-Round18-20261121-06'));
  assert(config.protection.additionalRoots.includes(previous.outputRoot));
  for(const name of ['native-path.ps1','create-dialog.ps1','native-dialog.cs','pre-create.ps1','step10-create-negative.ps1',
    'import-six.ps1','step10-import-negative.ps1','later-ui.ps1','runner.ps1']){
    const key='payload/runner/'+name;
    const sha=createHash('sha256').update(bytes(key)).digest('hex');
    assert.equal(manifest.files[key].sha256,sha);
    assert.equal(config.files.find(row=>row.name===name).sha256,sha);
  }
  for(const stage of ['pre-create.ps1','step10-create-negative.ps1','step10-import-negative.ps1','later-ui.ps1']){
    const script=source('payload/runner/'+stage);
    assert.match(script,/New-R18PickerBinding/u);
    assert.match(script,/Set-R18NativePath \$picker/u);
    assert.doesNotMatch(script,/Read-R18CreateButton|Set-R18NativePath \$(?:Title|FileTitle)/u);
  }
  const importSix=source('payload/runner/import-six.ps1');
  assert.match(importSix,/Wait-R18PickerControl \{Read-R18NativePathPattern/u);
  assert.match(importSix,/Wait-R18PickerControl \{Read-R18PickerButton/u);
  for(const stage of ['import-six.ps1','step10-import-negative.ps1','later-ui.ps1']){
    assert.match(source('payload/runner/'+stage),/\$pickerProgress\.binding=\$picker/u);
  }
  assert.match(source('payload/runner/runner.ps1'),/Get-R18NativePickerFaultCode \$_/u);
  assert.match(source('payload/runner/runner.ps1'),/Invoke-R18CreateCancellation \$pickerProgress\.binding/u);
  assert.equal(manifest.files['payload/runner/release-tree.cs'].sha256,previous.files['payload/runner/release-tree.cs'].sha256);
  assert.equal(proof.manifestSha256,createHash('sha256').update(bytes('manifest.json')).digest('hex'));
  assert.deepEqual([proof.vmActions,proof.network.vmActions,proof.main.vmActions,proof.transportFactoryOrBrokerCalls],[0,0,0,0]);
  assert.equal(proof.authorizationPresent,false);
  assert.equal(proof.statePresent,false);
});

test('all guest PowerShell scripts parse and the native C# sources compile together', {skip:process.platform!=='win32'}, () => {
  assert.match(ps(`
    $folder='${psPath('payload/runner/')}'
    foreach($file in (Get-ChildItem -LiteralPath $folder -Filter '*.ps1' -File)){
      $tokens=$null;$errors=$null
      $null=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($file.FullName),[ref]$tokens,[ref]$errors)
      if(@($errors).Count){throw ($file.Name+' '+$errors[0].Message)}
    }
    Add-Type -Path @('query-pin.cs','window-metadata.cs','release-tree.cs','native-dialog.cs' | ForEach-Object {Join-Path $folder $_})
    'PASS'
  `),/PASS/);
});
