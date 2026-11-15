. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'negative-lib.ps1'))))
$Product=Get-StepProcess
$case=Find-StepCase
$bound=Read-StepJson (Join-Path $RunDir 'negative-case.json')
if(!$case -or $case.workspaceId -cne $bound.workspaceId){throw 'R13_NEGATIVE_ACTIVE_CASE_BINDING'}
$material=Get-R13NegativeMaterial
if(Test-Path -LiteralPath (Join-Path $RunDir 'negative-import-intent.json')){throw 'R13_NEGATIVE_IMPORT_ALREADY_RECORDED_OBSERVE_ONLY'}
$receipts=Join-Path $case.caseRoot '00_任务配置\imports'
if(Test-Path -LiteralPath $receipts){if(@(Get-ChildItem -LiteralPath $receipts -File -Filter '*.json').Count){throw 'R13_NEGATIVE_IMPORT_RECEIPT_EXISTS_OBSERVE_ONLY'}}
$button=Wait-StepControl '^选择文件$' Button
Invoke-StepElement $button
$dialog=Wait-StepDialog $FileTitle
$null=Set-R13NativePath $FileTitle $material.source
$confirm=Find-R13Element $dialog '.*' '' '1'
if($confirm.Current.ControlType.ProgrammaticName -notin 'ControlType.Button','ControlType.SplitButton'){throw 'R13_NEGATIVE_CONFIRM_NOT_BUTTON'}
Save-StepEvidence 'negative-import-intent.json' @{utc=[DateTime]::UtcNow.ToString('o');workspaceId=$case.workspaceId;materials=@($material);button=$confirm.Current.Name}
Invoke-StepElement $confirm
[ordered]@{status='SUBMITTED_ONCE';workspaceId=$case.workspaceId;material=$material}
