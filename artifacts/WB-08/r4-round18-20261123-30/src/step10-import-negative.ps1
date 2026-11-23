$pickerStepProgress.phase='dependencies'
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'negative-lib.ps1'),[Text.Encoding]::UTF8)))
$pickerStepProgress.phase='case-binding'
$Product=Get-StepProcess
$case=Find-StepCase
$bound=Read-StepJson (Join-Path $RunDir 'negative-case.json')
if(!$case -or $case.workspaceId -cne $bound.workspaceId){throw 'R18_NEGATIVE_ACTIVE_CASE_BINDING'}
$pickerStepProgress.phase='input'
$material=Get-R18NegativeMaterial
$pickerStepProgress.phase='prior-confirmation'
if(Test-Path -LiteralPath (Join-Path $RunDir 'negative-import-intent.json')){throw 'R18_NEGATIVE_IMPORT_ALREADY_RECORDED_OBSERVE_ONLY'}
$receipts=Join-Path $case.caseRoot '00_任务配置\imports'
if(Test-Path -LiteralPath $receipts){
    if(@(Get-ChildItem -LiteralPath $receipts -File -Filter '*.json').Count){throw 'R18_NEGATIVE_IMPORT_RECEIPT_EXISTS_OBSERVE_ONLY'}
}
$pickerStepProgress.phase='open-picker'
Invoke-StepElement (Wait-StepControl '^选择文件$' Button)
$pickerStepProgress.phase='bind-dialog'
$dialog=Wait-StepDialog $FileTitle
$picker=New-R18PickerBinding $FileTitle $dialog $life.anchor.mainPid ([intptr]$life.anchor.handle)
$pickerProgress.binding=$picker
$confirm=Set-R18BoundImportText $picker $material.source $pickerStepProgress
$pickerStepProgress.phase='intent'
Save-StepEvidence 'negative-import-intent.json' @{utc=[DateTime]::UtcNow.ToString('o');
    workspaceId=$case.workspaceId;materials=@($material);button=$confirm.ReadText()}
$pickerStepProgress.phase='confirm'
Invoke-R18PickerConfirm $picker $confirm $pickerStepProgress
[ordered]@{status='SUBMITTED_ONCE';workspaceId=$case.workspaceId;material=$material}
