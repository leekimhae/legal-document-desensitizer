. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'negative-lib.ps1'))))
$Product=Get-StepProcess
$case=Find-StepCase
$bound=Read-StepJson (Join-Path $RunDir 'negative-case.json')
if(!$case -or $case.workspaceId -cne $bound.workspaceId){throw 'R18_NEGATIVE_ACTIVE_CASE_BINDING'}
$material=Get-R18NegativeMaterial
if(Test-Path -LiteralPath (Join-Path $RunDir 'negative-import-intent.json')){throw 'R18_NEGATIVE_IMPORT_ALREADY_RECORDED_OBSERVE_ONLY'}
$receipts=Join-Path $case.caseRoot '00_任务配置\imports'
if(Test-Path -LiteralPath $receipts){if(@(Get-ChildItem -LiteralPath $receipts -File -Filter '*.json').Count){throw 'R18_NEGATIVE_IMPORT_RECEIPT_EXISTS_OBSERVE_ONLY'}}
$button=Wait-StepControl '^选择文件$' Button
Invoke-StepElement $button
$dialog=Wait-StepDialog $FileTitle
$null=Set-R18NativePath $FileTitle $material.source -Dialog $dialog
$confirm=Read-R18CreateButton $dialog '1' $life.anchor.mainPid
if($confirm.Current.ControlType.ProgrammaticName -notin 'ControlType.Button','ControlType.SplitButton'){throw 'R18_NEGATIVE_CONFIRM_NOT_BUTTON'}
Save-StepEvidence 'negative-import-intent.json' @{utc=[DateTime]::UtcNow.ToString('o');workspaceId=$case.workspaceId;materials=@($material);button=$confirm.Current.Name}
Invoke-StepElement $confirm
[ordered]@{status='SUBMITTED_ONCE';workspaceId=$case.workspaceId;material=$material}
