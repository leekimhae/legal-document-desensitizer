. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$view=Get-R18View
$planned=@($view.rows|Where-Object {$_.type -eq 'ListItem' -and $_.name -match ' → confirm 【企业[123]】$'})
if(!$planned.Count){throw 'R18_ENTERPRISE_PLAN_ROWS_NOT_OBSERVED'}
$intent=Invoke-R18Button '^确认并写入批量决定$' 'step04-enterprise-apply' '逐项核对替换建议'
[ordered]@{status='SUBMITTED';plannedRows=$planned;intent=$intent}
