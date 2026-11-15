. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$view=Get-R13View
$planned=@($view.rows|Where-Object {$_.type -eq 'ListItem' -and $_.name -match ' → confirm 【姓名\d+】$'})
if(!$planned.Count){throw 'R13_NAME_BATCH_PLAN_NOT_OBSERVED'}
$intent=Invoke-R13Button '^确认并写入批量决定$' 'step04-name-batch-apply' '逐项核对替换建议'
[ordered]@{status='SUBMITTED';plannedRows=$planned;intent=$intent}
