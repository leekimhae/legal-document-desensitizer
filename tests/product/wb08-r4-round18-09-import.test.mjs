import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const packageRoot=new URL('../../artifacts/WB-08/r4-round18-20261121-09/',import.meta.url);
const psPath=url=>fileURLToPath(url).replaceAll("'","''");
const load=url=>". ([scriptblock]::Create([IO.File]::ReadAllText('"+psPath(url)+"',[Text.Encoding]::UTF8)))\n";
const source=name=>new URL('src/'+name,packageRoot);
const runPs=code=>execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',
  Buffer.from("$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';"+code,'utf16le').toString('base64')],
  {encoding:'utf8',windowsHide:true,timeout:40000});
const windows={skip:process.platform!=='win32'};

test('the R4-09 import source commits quoted filenames once and drops ShellView selections',()=>{
  const file=new URL('src/import-six.ps1',packageRoot);
  assert.doesNotMatch(readFileSync(file,'utf8'),/SelectionItemPattern|FocusedElement|Clipboard/u);
  const script=readFileSync(file,'utf8');
  assert.match(script,/Set-R18MultiImportSelection/u);
  assert.match(script,/Save-StepEvidence 'import-intent\.json'[\s\S]*Invoke-R18PickerConfirm/u);
  assert.equal([...script.matchAll(/Invoke-R18PickerConfirm/gu)].length,1);
});

test('import, observation and reopen faults always keep a closed phase and omit private exception text',windows,()=>{
  assert.match(runPs(load(source('picker-fault.ps1'))+`
    function Get-R18StepFault($Record,[string]$Stage) {
      $outer=$Record.Exception
      [ordered]@{stage=$Stage;phase='UNKNOWN';code='R18_UNCLASSIFIED_EXCEPTION';
        exceptionType='System.Management.Automation.RuntimeException';hresult=[int]$outer.HResult}
    }
    $cases=@(
      @('import','input','R18_IMPORT_INPUT_FAILED'),@('import','folder-edit','R18_IMPORT_FOLDER_EDIT_FAILED'),
      @('import','folder-readback','R18_IMPORT_FOLDER_READBACK_FAILED'),@('import','file-readback','R18_IMPORT_FILE_READBACK_FAILED'),
      @('import','confirm-control','R18_IMPORT_CONFIRM_CONTROL_FAILED'),@('import','intent','R18_IMPORT_INTENT_FAILED'),
      @('import','confirm','R18_IMPORT_CONFIRM_FAILED'),@('step10-import-negative','file-write','R18_NEGATIVE_IMPORT_FILE_WRITE_FAILED'),
      @('verify-import','receipt-verify','R18_IMPORT_RECEIPT_VERIFY_FAILED'),
      @('verify-negative','receipt-verify','R18_NEGATIVE_IMPORT_RECEIPT_VERIFY_FAILED'),
      @('open-original','bind-dialog','R18_REOPEN_BIND_DIALOG_FAILED'),@('open-recovery','confirm','R18_REOPEN_CONFIRM_FAILED'),
      @('import','PRIVATE_CANARY','R18_IMPORT_REQUEST_FAILED')
    )
    try{throw 'PRIVATE_FILENAME C:\\PRIVATE_PATH'}catch{$record=$_}
    foreach($case in $cases){
      $fault=Get-R18PickerStepFault $record $case[0] @{phase=$case[1]}
      if($fault.code -cne $case[2] -or $fault.phase -ceq 'UNKNOWN' -or
         ($fault|ConvertTo-Json) -match 'PRIVATE'){throw 'PICKER_FAULT_SCHEMA'}
    }
    'PASS'
  `),/PASS/u);
});

test('the filename list rejects traversal, quotes, duplicates and the wrong count',windows,()=>{
  assert.match(runPs(load(source('multi-import.ps1'))+`
    $names=@('01-alpha.txt','02 名字.txt','03.docx','04.html','05.pdf','06.pdf')
    $list=New-R18ImportFilenameList $names
    if($list -cne '"01-alpha.txt" "02 名字.txt" "03.docx" "04.html" "05.pdf" "06.pdf"'){throw 'FILENAME_LIST'}
    foreach($invalid in '..\\private.txt','bad"name.txt','C:\\private.txt','02 名字.TXT'){
      $bad=@($names)
      $bad[0]=$invalid
      $denied=$false
      try{$null=New-R18ImportFilenameList $bad}catch{$denied=$true}
      if(!$denied){throw 'INVALID_NAME_ALLOWED'}
    }
    $denied=$false
    try{$null=New-R18ImportFilenameList $names[0..4]}catch{$denied=$true}
    if(!$denied){throw 'FIVE_NAMES_ALLOWED'}
    'PASS'
  `),/PASS/u);
});

test('a separate Windows FileOpenDialog process returns exactly six expected IShellItemArray paths',
  {skip:process.platform!=='win32'||process.env.WB08_RUN_NATIVE_PICKER_TEST!=='1',timeout:45000},()=>{
  const fixture=new URL('fixtures/wb08-native-multi-picker.cs',import.meta.url);
  const harness=new URL('fixtures/wb08-native-multi-picker.ps1',import.meta.url);
  const output=runPs(" & ([scriptblock]::Create([IO.File]::ReadAllText('"+psPath(harness)+"',[Text.Encoding]::UTF8)))"+
    " '"+psPath(source(''))+"' '"+psPath(fixture)+"'");
  assert.match(output,/PASS exactFiles=6 intentBeforeConfirm=True fileOkCount=1/u);
});
