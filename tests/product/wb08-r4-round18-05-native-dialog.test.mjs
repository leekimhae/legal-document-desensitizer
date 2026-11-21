import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const dir=new URL('../../artifacts/WB-08/r4-round18-20261121-05/',import.meta.url);
const bytes=name=>readFileSync(new URL(name,dir));
const source=name=>bytes(name).toString('utf8');
const read=name=>JSON.parse(source(name));
const psPath=name=>fileURLToPath(new URL(name,dir)).replaceAll("'","''");
const ps=code=>execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
  Buffer.from("$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';"+code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true});

test('Win32 uses visible owned dialog HWNDs with the exact class, title and PID', {skip:process.platform!=='win32'}, () => {
  assert.match(ps(`
    Add-Type -Path '${psPath('src/native-dialog.cs')}'
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
    . ([scriptblock]::Create([IO.File]::ReadAllText('${psPath('src/create-dialog.ps1')}')))
    Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class OwnedWindowFixture {
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr CreateWindowEx(int ex, string type, string title, uint style,
        int x, int y, int width, int height, IntPtr owner, IntPtr menu, IntPtr module, IntPtr setup);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr handle, int command);
    [DllImport("user32.dll")] public static extern bool DestroyWindow(IntPtr handle);
    public static IntPtr Create(string type, string title, IntPtr owner, bool visible) {
        var handle=CreateWindowEx(0,type,title,0x80000000,-30000,-30000,8,8,owner,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero);
        if (handle==IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
        if (visible) ShowWindow(handle,4);
        return handle;
    }
}
'@
    $windows=[Collections.Generic.List[intptr]]::new()
    function New-Window($class,$title,$owner,$visible){
      $h=[OwnedWindowFixture]::Create($class,$title,$owner,$visible)
      $windows.Add($h)
      $h
    }
    try {
      $title=('WB08 folder 目录 '+[Guid]::NewGuid().ToString())
      $owner=New-Window 'STATIC' 'owner' ([intptr]::Zero) $true
      $otherOwner=New-Window 'STATIC' 'other' ([intptr]::Zero) $true
      $wanted=New-Window '#32770' $title $owner $true
      $null=New-Window '#32770' $title $otherOwner $true
      $null=New-Window '#32770' $title ([intptr]::Zero) $true
      $null=New-Window '#32770' $title $owner $false
      $null=New-Window '#32770' ($title+' extra') $owner $true
      $null=New-Window 'STATIC' $title $owner $true
      $found=@([R18Ui.Native]::FindOwnedDialogs($PID,$owner,$title))
      if($found.Count -ne 1 -or $found[0] -ne $wanted){throw 'WRONG_WINDOW'}
      $wrapped=Read-R18OwnedCreateDialog $title $PID $owner
      if([intptr]$wrapped.Current.NativeWindowHandle -ne $wanted){throw 'HWND_WRAPPING_FAILED'}
      if(@([R18Ui.Native]::FindOwnedDialogs($PID+1,$owner,$title)).Count){throw 'WRONG_PID'}
      if(@([R18Ui.Native]::FindOwnedDialogs($PID,$owner,$title.ToUpperInvariant())).Count){throw 'WRONG_CASE'}
      $duplicate=New-Window '#32770' $title $owner $true
      $found=@([R18Ui.Native]::FindOwnedDialogs($PID,$owner,$title))
      if($found.Count -ne 2 -or $found -notcontains $wanted -or $found -notcontains $duplicate){throw 'DUPLICATE_LOST'}
      try{$null=Read-R18OwnedCreateDialog $title $PID $owner;throw 'AMBIGUOUS_ACCEPTED'}
      catch{if($_.Exception.Message -cne 'R18_CREATE_DIALOG_AMBIGUOUS'){throw}}
      $popup=@([R18Ui.Native]::FindOwnedMessageDialogs($PID,$owner))
      if($popup.Count -ne 3 -or $popup -notcontains $wanted){throw 'NATIVE_MESSAGE_WINDOWS_NOT_BOUND'}
      'PASS'
    }finally{
      for($i=$windows.Count-1;$i -ge 0;$i--){$null=[OwnedWindowFixture]::DestroyWindow($windows[$i])}
    }
  `),/PASS/);
});

test('create, imports and reopening all use the native-owned picker and the pinned runner source', () => {
  const manifest=read('manifest.json'), previous=read('../r4-round18-20261121-04/manifest.json');
  assert.deepEqual(manifest.businessSteps,previous.businessSteps);
  assert.equal(manifest.businessSteps.length,113);
  assert.deepEqual(manifest.candidate,previous.candidate);
  assert.equal(manifest.archive.run04.remaining,false);
  assert.equal(manifest.archive.run04.manualCloseConfirmed,true);
  assert(manifest.outputRoot.endsWith('\\WB08-R4-Round18-20261121-05'));
  const config=read('payload/runner/runner-config.json');
  assert(config.protection.additionalRoots.includes(previous.outputRoot));
  for(const name of ['native-dialog.cs','create-dialog.ps1','controls.ps1','native-path.ps1','import-six.ps1',
    'step10-import-negative.ps1','pre-create.ps1','step10-create-negative.ps1','later-ui.ps1']){
    const key='payload/runner/'+name;
    const sha256=createHash('sha256').update(bytes(key)).digest('hex');
    assert.equal(manifest.files[key].sha256,sha256);
    assert.equal(config.files.find(row=>row.name===name).sha256,sha256);
  }
  const create=source('payload/runner/create-dialog.ps1');
  assert.match(create,/::FindOwnedDialogs\(/u);
  assert.match(create,/::FromHandle\(/u);
  assert.doesNotMatch(create,/RootElement|TreeScope\]::Children/u);
  const controls=source('payload/runner/controls.ps1');
  const legacy=controls.slice(controls.indexOf('function Get-R18Dialog'),controls.indexOf('function Get-R18Tree'));
  assert.match(legacy,/Read-R18OwnedCreateDialog \$Title \$life\.anchor\.mainPid/u);
  assert.doesNotMatch(legacy,/Get-R18Main|Get-R18Windows|FindAll|FindFirst/u);
  assert.match(source('payload/runner/step1-lib.ps1'),/Get-R18Dialog \$Title/u);
  assert.match(source('payload/runner/import-six.ps1'),/Wait-StepDialog \$FileTitle/u);
  assert.match(source('payload/runner/step10-import-negative.ps1'),/Wait-StepDialog \$FileTitle/u);
  assert.match(source('payload/runner/step10-import-negative.ps1'),/Set-R18NativePath .+ -Dialog \$dialog/u);
  assert.doesNotMatch(source('payload/runner/native-path.ps1'),/Get-R18Dialog/u);
  assert.match(source('payload/runner/later-ui.ps1'),/Wait-.*Dialog \$title/u);
  assert.match(source('payload/runner/later-ui.ps1'),/::HasVisibleSecretPrompt\(/u);
  assert.doesNotMatch(source('payload/runner/later-ui.ps1'),/RootElement/u);
  for(const entry of ['preview-ui.ps1','later-ui.ps1']){
    const publication=source('payload/runner/'+entry);
    assert.match(publication,/Get-R18PublicationWindows/u);
    assert.doesNotMatch(publication,/Get-R18Windows/u);
  }
  for(const entry of ['pre-create.ps1','step10-create-negative.ps1']){
    assert.match(source('payload/runner/'+entry),/Wait-R18OwnedCreateDialog/u);
  }
  assert.equal(manifest.files['payload/runner/release-tree.cs'].sha256,previous.files['payload/runner/release-tree.cs'].sha256);
  const proof=read('local-preflight.json');
  assert.equal(proof.vmActions,0);
  assert.equal(proof.network.vmActions,0);
  assert.equal(proof.main.vmActions,0);
  assert.equal(proof.transportFactoryOrBrokerCalls,0);
  assert.equal(proof.manifestSha256,createHash('sha256').update(bytes('manifest.json')).digest('hex'));
  assert.equal(proof.authorizationPresent,false);
  assert.equal(proof.statePresent,false);
});

test('all shipped scripts parse and the four native sources compile together in PowerShell 5.1', {skip:process.platform!=='win32'}, () => {
  assert.match(ps(`
    $folder='${psPath('payload/runner/')}'
    $files=@(Get-ChildItem -LiteralPath $folder -Filter '*.ps1' -File)
    if($files.Count -lt 100){throw 'PAYLOAD_INCOMPLETE'}
    foreach($file in $files){
      $tokens=$null;$errors=$null
      $null=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($file.FullName),[ref]$tokens,[ref]$errors)
      if(@($errors).Count){throw ($file.Name+' '+$errors[0].Message)}
    }
    Add-Type -Path @('query-pin.cs','window-metadata.cs','release-tree.cs','native-dialog.cs' | ForEach-Object {Join-Path $folder $_})
    'PASS'
  `),/PASS/);
});
