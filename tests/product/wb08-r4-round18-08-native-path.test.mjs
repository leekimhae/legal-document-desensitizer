import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const dir=new URL('../../artifacts/WB-08/r4-round18-20261121-08/',import.meta.url);
const psPath=name=>fileURLToPath(new URL(name,dir)).replaceAll("'","''");
const load=name=>". ([scriptblock]::Create([IO.File]::ReadAllText('"+psPath(name)+"',[Text.Encoding]::UTF8)))\n";
const ps=code=>execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
  Buffer.from("$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';"+code,'utf16le').toString('base64')],
  {encoding:'utf8',windowsHide:true});
const windows={skip:process.platform!=='win32'};
const fixture=`
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$dialog=[pscustomobject]@{Current=[pscustomobject]@{ClassName='#32770'}}
$empty=[pscustomobject]@{Current=[pscustomobject]@{IsReadOnly=$false;Value='PRIVATE_VALUE'}}
function Edit($id,$name,$class,$parent=$dialog){
  $edit=[pscustomobject]@{Current=[pscustomobject]@{AutomationId=$id;Name=$name;ClassName=$class;
    IsEnabled=$true;IsOffscreen=$false;IsPassword=$false};Parent=$parent;FakePattern=$empty}
  $edit | Add-Member ScriptMethod TryGetCurrentPattern {
    param($patternId,$result)
    $result.Value=$this.FakePattern
    return ($null -ne $this.FakePattern)
  }
  $edit
}
$dialog | Add-Member ScriptMethod FindAll {param($scope,$condition) ,$script:editors}
function Get-R18BoundPickerDialog($Picker){$dialog}
function Get-R18Win32PickerControl($Picker,[bool]$Confirm){
  if($script:unexpectedNative){throw 'AMBIGUITY_BYPASSED'}
  if(!$Confirm){$script:nativeEdit}
}
$parentOf={param($node) $node.Parent}
$picker=@{diagnostics=$null}
`;

test('the Windows 11 Folder: Win32 Edit is preferred to the writable search box',windows,()=>{
  assert.match(ps(load('src/native-path.ps1')+fixture+`
    $folder=Edit '1152' 'Folder:' 'Edit'
    $search=Edit 'SearchEditBox' '搜索框' 'SearchEditBox'
    $diag=New-R18NativePathDiagnostics
    $selected=Find-R18NativePathEdit @($search,$folder) $parentOf $diag $dialog
    if($selected -ne $folder -or $diag.editorCount -ne 2 -or $diag.readyCount -ne 2 -or
       $diag.primaryMatchCount -ne 1 -or $diag.automationIdCategory -cne 'ID_1152'){throw 'FOLDER_EDIT_NOT_SELECTED'}
    'PASS'
  `),/PASS/);
});

test('verified Win32 folder and file Edits recover a search-only or empty descendant view',windows,()=>{
  assert.match(ps(load('src/native-path.ps1')+fixture+`
    $folder=Edit '1152' 'Folder:' 'Edit'
    $search=Edit 'SearchEditBox' '搜索框' 'SearchEditBox'
    $script:nativeEdit=[pscustomobject]@{Id=1152;ReadOnly=$false}
    $script:nativeEdit | Add-Member ScriptMethod IsReadOnly { $this.ReadOnly }
    $script:editors=@($search)
    if((Read-R18NativePathPattern $picker -ParentOf $parentOf) -ne $script:nativeEdit -or
       $picker.diagnostics.selectionTier -cne 'WIN32_1152'){throw 'NATIVE_EDIT_NOT_RECOVERED'}
    $script:editors=@()
    $script:nativeEdit.Id=1148
    if((Read-R18NativePathPattern $picker -ParentOf $parentOf) -ne $script:nativeEdit -or
       $picker.diagnostics.selectionTier -cne 'WIN32_1148'){throw 'FILE_EDIT_NOT_RECOVERED'}
    $script:editors=@((Edit 'PRIVATE_ID' 'PRIVATE_NAME' 'Edit'))
    $script:nativeEdit.ReadOnly=$true
    if(Read-R18NativePathPattern $picker -ParentOf $parentOf){throw 'NATIVE_READ_ONLY_BYPASSED'}
    $first=Edit '1148' 'File name:' 'Edit'
    $script:editors=@($first,$folder)
    $script:unexpectedNative=$true
    if(Read-R18NativePathPattern $picker -ParentOf $parentOf){
      throw 'TWO_KNOWN_EDITS_ACCEPTED'
    }
    'PASS'
  `),/PASS/);
});

test('the fallback requires one ready writable path edit and refuses search and ambiguous views',windows,()=>{
  assert.match(ps(load('src/native-path.ps1')+fixture+`
    function ReadPattern { Read-R18NativePathPattern $picker -ParentOf $parentOf }
    $edit=Edit 'PRIVATE_ID' 'PRIVATE_NAME' 'Edit'
    $script:editors=@($edit)
    if((ReadPattern) -ne $empty -or $picker.diagnostics.selectionTier -cne 'SOLE_WRITABLE_EDIT'){
      throw 'SOLE_EDIT_NOT_ACCEPTED'
    }
    if(($picker.diagnostics | ConvertTo-Json) -match 'PRIVATE'){throw 'PRIVATE_DIAGNOSTICS'}
    $edit.FakePattern=[pscustomobject]@{Current=[pscustomobject]@{IsReadOnly=$true}}
    if((ReadPattern) -or !$picker.diagnostics.patternFound -or $picker.diagnostics.isReadOnly -ne $true){
      throw 'READ_ONLY_ACCEPTED'
    }
    $edit.FakePattern=$null
    if((ReadPattern) -or $picker.diagnostics.patternFound){throw 'MISSING_PATTERN_ACCEPTED'}
    $edit.FakePattern=$empty
    $edit.Current.IsPassword=$true
    if(ReadPattern){throw 'PASSWORD_ACCEPTED'}
    $edit.Current.IsPassword=$false
    $search=Edit 'SearchEditBox' 'Folder:' 'SearchEditBox'
    $script:editors=@($search)
    if(ReadPattern){throw 'SEARCH_ACCEPTED'}
    $nested=Edit 'PRIVATE_ID' 'Folder:' 'Edit' (Edit '' '' 'SearchEditBoxWrapperClass')
    $script:editors=@($nested)
    if(ReadPattern){throw 'NESTED_SEARCH_ACCEPTED'}
    $disabled=Edit 'PRIVATE_SECOND' 'PRIVATE_SECOND' 'Edit'
    $disabled.Current.IsEnabled=$false
    $script:editors=@($edit,$disabled)
    if((ReadPattern) -or $picker.diagnostics.editorCount -ne 2 -or $picker.diagnostics.readyCount -ne 1){
      throw 'MULTIPLE_EDITORS_ACCEPTED'
    }
    $script:editors=@($edit,$search)
    if(ReadPattern){throw 'SEARCH_PLUS_UNKNOWN_NOT_SOLE'}
    $edit.Parent=$null
    $script:editors=@($edit)
    if(ReadPattern){throw 'EDIT_OUTSIDE_BOUND_DIALOG_ACCEPTED'}
    'PASS'
  `),/PASS/);
});
