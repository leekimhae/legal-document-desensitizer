. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$view=Get-R12View
if(($view.rows.name -match '跨文件分组与冲突').Count){[ordered]@{status='EXISTING_GROUP_RECEIPT';view=$view};return}
$null=Wait-R12Control '^生成初始跨文件分组$'
$intent=Invoke-R12Button '^生成初始跨文件分组$' 'step03-initial-groups'
[ordered]@{status='SUBMITTED';intent=$intent}
