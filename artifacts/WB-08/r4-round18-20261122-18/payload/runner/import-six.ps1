$pickerStepProgress.phase='dependencies'
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'),[Text.Encoding]::UTF8)))
$pickerStepProgress.phase='case-binding'
$Product=Get-StepProcess
$case=Find-StepCase
$binding=Read-StepJson (Join-Path $RunDir 'positive-case.json')
if(!$case -or $case.workspaceId -cne $binding.workspaceId){throw 'IMPORT_CASE_MISMATCH'}

$pickerStepProgress.phase='input'
$inputs=@(Get-StepMaterials)
$folder=Join-Path $Bundle 'materials\positive'
if(!(Assert-P3Plain $folder).PSIsContainer){throw 'R18_IMPORT_FOLDER_MISSING'}
foreach($entry in $inputs){
    $file=Assert-P3Plain $entry.source
    if($file.PSIsContainer -or $file.DirectoryName -ine $folder){throw 'R18_IMPORT_FILE_SCOPE'}
}
$names=@($inputs.name)
$pickerStepProgress.phase='prior-confirmation'
$receiptDir=Join-Path $case.caseRoot '00_任务配置\imports'
$prior=@(if(Test-Path -LiteralPath $receiptDir){
    Get-ChildItem -LiteralPath $receiptDir -File -Filter '*.json' | Where-Object {$_.BaseName -match $Uuid}
})
if($prior.Count -or (Test-Path -LiteralPath (Join-Path $RunDir 'import-intent.json'))){
    [ordered]@{stage='existing-confirmation-observe-only';workspaceId=$case.workspaceId;receipts=$prior.Count}
    return
}

$pickerStepProgress.phase='open-picker'
$dialog=Get-StepDialog $FileTitle
if(!$dialog){
    $button=Wait-StepControl '^选择文件$' Button
    Invoke-StepElement $button
}
$pickerStepProgress.phase='bind-dialog'
if(!$dialog){$dialog=Wait-StepDialog $FileTitle}
$picker=New-R18PickerBinding $FileTitle $dialog $life.anchor.mainPid ([intptr]$life.anchor.handle)
$pickerProgress.binding=$picker
$confirm=Set-R18MultiImportSelection $picker $folder $names $pickerStepProgress
$pickerStepProgress.phase='intent'
$intent=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');workspaceId=$case.workspaceId;folder=$folder;
    button=$confirm.ReadText();materials=$inputs;selectedNames=$names}
Save-StepEvidence 'import-intent.json' $intent
$pickerStepProgress.phase='confirm'
Invoke-R18PickerConfirm $picker $confirm $pickerStepProgress
[ordered]@{stage='confirmed-once';workspaceId=$case.workspaceId;selected=$intent.selectedNames;utc=$intent.utc}
