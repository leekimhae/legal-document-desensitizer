import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const dir=new URL('../../artifacts/WB-08/r4-round18-20261121-07/',import.meta.url);
const bytes=name=>readFileSync(new URL(name,dir));
const source=name=>bytes(name).toString('utf8');
const read=name=>JSON.parse(source(name));
const psPath=name=>fileURLToPath(new URL(name,dir)).replaceAll("'","''");
const ps=code=>execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
  Buffer.from("$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';"+code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true});
const load=name=>". ([scriptblock]::Create([IO.File]::ReadAllText('"+psPath(name)+"',[Text.Encoding]::UTF8)))\n";
const fixture=`
function Edit($id,$name,$enabled=$true,$password=$false){
    [pscustomobject]@{Current=[pscustomobject]@{AutomationId=$id;Name=$name;IsEnabled=$enabled;IsOffscreen=$false;IsPassword=$password};Parent=$null}
}
$parentOf={param($e) $e.Parent}
`;

test('Run 06 misses an ID 1152 editor when the label is insufficient, though its UTF-8 label works', {skip:process.platform!=='win32'}, () => {
  assert.match(ps(fixture+`
    $old='@OLD@'
    $legacy=[IO.File]::ReadAllText($old)
    if($legacy -cne [IO.File]::ReadAllText($old,[Text.Encoding]::UTF8)){throw 'LEGACY_DECODER_NOT_UTF8'}
    . ([scriptblock]::Create($legacy))
    $unknownLabel=Edit '1152' 'PRIVATE_LABEL'
    $recognizedLabel=Edit 'unknown' '文件夹：'
    if(Find-R18NativePathEdit @($unknownLabel) $parentOf){throw 'LEGACY_REPRODUCTION_FAILED'}
    if((Find-R18NativePathEdit @($recognizedLabel) $parentOf) -ne $recognizedLabel){throw 'LEGACY_LABEL_BROKEN'}
    @NEW@
    $diag=New-R18NativePathDiagnostics
    if((Find-R18NativePathEdit @($unknownLabel) $parentOf $diag) -ne $unknownLabel){throw 'ID_1152_NOT_SELECTED'}
    if($diag.editorCount -ne 1 -or $diag.readyCount -ne 1 -or $diag.primaryMatchCount -ne 1 -or
      $diag.automationIdCategory -cne 'ID_1152'){throw 'DIAGNOSTICS_WRONG'}
    $diag=New-R18NativePathDiagnostics
    if((Find-R18NativePathEdit @($recognizedLabel) $parentOf $diag) -ne $recognizedLabel -or
      $diag.automationIdCategory -cne 'LOCALIZED_LABEL'){throw 'UTF8_LABEL_NOT_SELECTED'}
    'PASS'
  `.replace('@OLD@',psPath('../r4-round18-20261121-06/payload/runner/native-path.ps1')).replace('@NEW@',load('src/native-path.ps1'))),/PASS/);
});

test('primary and fallback ambiguity fail closed and diagnostics contain only structural fields', {skip:process.platform!=='win32'}, () => {
  assert.match(ps(load('src/native-path.ps1')+fixture+`
    $first=Edit '1148' 'PRIVATE_ONE'
    $second=Edit '1152' 'PRIVATE_TWO'
    $nested=Edit '1001' 'PRIVATE_THREE'
    $nested.Parent=Edit '1152' 'PRIVATE_PARENT'
    $hidden=Edit '1152' 'PRIVATE_SECRET' $true $true
    $ignored=Edit 'CUSTOM-ID' 'PRIVATE_UNMATCHED'
    $diag=New-R18NativePathDiagnostics
    if(Find-R18NativePathEdit @($ignored) $parentOf $diag){throw 'UNRECOGNIZED_EDIT_ACCEPTED'}
    if($diag.readyCount -ne 1 -or $diag.primaryMatchCount -ne 0 -or $diag.fallbackMatchCount -ne 0 -or
       $diag.automationIdCategory -cne 'UNRECOGNIZED'){throw 'UNRECOGNIZED_DIAGNOSTICS_WRONG'}
    $diag=New-R18NativePathDiagnostics
    if(Find-R18NativePathEdit @($first,$second,$nested,$hidden) $parentOf $diag){throw 'AMBIGUOUS_BECAME_ACTIONABLE'}
    if($diag.editorCount -ne 4 -or $diag.readyCount -ne 3 -or $diag.primaryMatchCount -ne 2 -or
       $diag.fallbackMatchCount -ne 0 -or $diag.automationIdCategory -cne 'AMBIGUOUS'){throw 'PRIMARY_DIAGNOSTICS_WRONG'}
    $diag=New-R18NativePathDiagnostics
    if((Find-R18NativePathEdit @($nested,$hidden) $parentOf $diag) -ne $nested -or
       $diag.fallbackMatchCount -ne 1 -or $diag.automationIdCategory -cne 'ID_1001'){throw 'FALLBACK_NOT_BOUND'}
    $another=Edit '1001' 'PRIVATE_OTHER'
    $another.Parent=$nested.Parent
    $diag=New-R18NativePathDiagnostics
    if(Find-R18NativePathEdit @($nested,$another) $parentOf $diag){throw 'AMBIGUOUS_FALLBACK'}
    if($diag.fallbackMatchCount -ne 2 -or $diag.automationIdCategory -cne 'AMBIGUOUS'){throw 'FALLBACK_DIAGNOSTICS_WRONG'}
    if(($diag.Keys|Sort-Object) -join ',' -cne 'automationIdCategory,editorCount,fallbackMatchCount,isReadOnly,patternFound,primaryMatchCount,readyCount' -or
       ($diag|ConvertTo-Json) -match 'PRIVATE'){throw 'DIAGNOSTIC_SCHEMA_OR_PRIVACY'}
    'PASS'
  `),/PASS/);
});

test('07 binds UTF-8 loading and structural diagnostics to each picker and adds the proved 06 exit', () => {
  const manifest=read('manifest.json');
  const previous=read('../r4-round18-20261121-06/manifest.json');
  const config=read('payload/runner/runner-config.json');
  const proof=read('local-preflight.json');
  assert.deepEqual(manifest.businessSteps,previous.businessSteps);
  assert.equal(manifest.businessSteps.length,113);
  assert.deepEqual(manifest.candidate,previous.candidate);
  assert.deepEqual(manifest.budgets,previous.budgets);
  assert(manifest.outputRoot.endsWith('\\WB08-R4-Round18-20261121-07'));
  assert(config.protection.additionalRoots.includes(previous.outputRoot));
  for(const name of ['runner.ps1','native-path.ps1','create-dialog.ps1','native-dialog.cs','pre-create.ps1',
    'step10-create-negative.ps1','import-six.ps1','step10-import-negative.ps1','later-ui.ps1']){
    const key='payload/runner/'+name;
    const digest=createHash('sha256').update(bytes(key)).digest('hex');
    assert.equal(manifest.files[key].sha256,digest);
    assert.equal(config.files.find(row=>row.name===name).sha256,digest);
  }
  for(const name of ['native-dialog.cs','release-tree.cs']){
    const key='payload/runner/'+name;
    assert.equal(manifest.files[key].sha256,previous.files[key].sha256);
  }
  const runner=source('payload/runner/runner.ps1');
  assert.match(runner,/function Load-Source[^\n]+ReadAllText[^\n]+\[Text\.Encoding\]::UTF8/u);
  assert.match(runner,/\. \(Load-Source 'native-path\.ps1'\)/u);
  assert.match(runner,/\$fault\.nativePathDiagnostics=if\(\$pickerProgress\.binding\)/u);
  assert.doesNotMatch(source('payload/runner/picker.ps1'),/native-path\.ps1/u);
  for(const stage of ['pre-create.ps1','step10-create-negative.ps1','step10-import-negative.ps1','later-ui.ps1']){
    const script=source('payload/runner/'+stage);
    assert.match(script,/\$pickerProgress\.binding\s*=\s*\$picker/u);
    assert.match(script,/Set-R18NativePath \$picker/u);
  }
  const positive=source('payload/runner/import-six.ps1');
  assert.match(positive,/\$pickerProgress\.binding=\$picker/u);
  assert.match(positive,/Read-R18NativePathPattern \$picker/u);
  assert.deepEqual(proof.closeout.run06,manifest.archive.run06);
  assert.equal(manifest.archive.run06.remaining,false);
  assert.equal(manifest.archive.run06.networkRemaining,false);
  assert.equal(manifest.archive.run06.sameProcessExitVerified,true);
  assert.equal(proof.manifestSha256,createHash('sha256').update(bytes('manifest.json')).digest('hex'));
  assert.deepEqual([proof.vmActions,proof.network.vmActions,proof.main.vmActions,proof.transportFactoryOrBrokerCalls],[0,0,0,0]);
  assert.equal(proof.authorizationPresent,false);
  assert.equal(proof.statePresent,false);
});

test('the shipped scripts parse under PS 5.1 with UTF-8 and the native C# sources compile together', {skip:process.platform!=='win32'}, () => {
  assert.match(ps(`
    $folder='${psPath('payload/runner/')}'
    foreach($file in (Get-ChildItem -LiteralPath $folder -Filter '*.ps1' -File)){
      $tokens=$null;$errors=$null
      $null=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($file.FullName,[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)
      if(@($errors).Count){throw ($file.Name+' '+$errors[0].Message)}
    }
    Add-Type -Path @('query-pin.cs','window-metadata.cs','release-tree.cs','native-dialog.cs' | ForEach-Object {Join-Path $folder $_})
    'PASS'
  `),/PASS/);
});

test('the bound picker records missing, read-only and writable ValuePattern outcomes', {skip:process.platform!=='win32'}, () => {
  assert.match(ps(load('src/native-path.ps1')+fixture+`
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
    $editor=Edit '1152' 'PRIVATE_PATH'
    $editor | Add-Member NoteProperty FakePattern $null
    $editor | Add-Member ScriptMethod TryGetCurrentPattern {
      param($id,$result)
      $result.Value=$this.FakePattern
      [bool]$this.FakePattern
    }
    $dialog=[pscustomobject]@{}
    $dialog | Add-Member ScriptMethod FindAll {param($scope,$condition) ,@($editor)}
    function Get-R18BoundPickerDialog($Picker){$dialog}
    $picker=@{diagnostics=$null}
    if(Read-R18NativePathPattern $picker){throw 'MISSING_PATTERN_ACCEPTED'}
    if($picker.diagnostics.patternFound -or $null -ne $picker.diagnostics.isReadOnly){throw 'MISSING_PATTERN_UNOBSERVABLE'}
    $editor.FakePattern=[pscustomobject]@{Current=[pscustomobject]@{IsReadOnly=$true;Value='PRIVATE_VALUE'}}
    if(Read-R18NativePathPattern $picker){throw 'READONLY_PATTERN_ACCEPTED'}
    if(!$picker.diagnostics.patternFound -or $picker.diagnostics.isReadOnly -ne $true){throw 'READONLY_STATE_MISSING'}
    $editor.FakePattern.Current.IsReadOnly=$false
    if((Read-R18NativePathPattern $picker) -ne $editor.FakePattern){throw 'WRITABLE_PATTERN_REFUSED'}
    if(!$picker.diagnostics.patternFound -or $picker.diagnostics.isReadOnly -ne $false -or
       ($picker.diagnostics|ConvertTo-Json) -match 'PRIVATE'){throw 'WRITABLE_DIAGNOSTICS_INVALID'}
    'PASS'
  `),/PASS/);
});
