. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step4-ui.ps1'))))
$view=Get-R16View
if(@($view.rows|Where-Object {$_.type -eq 'Text' -and $_.name -match '^影响 1 份材料、1 处、共 3 字'}).Count -ne 1){throw 'R16_MANUAL_PLAN_NOT_ONE_OCCURRENCE'}
if((Read-R16FieldValue '范围' '选择原文并先看影响范围') -cne '仅本处'){throw 'R16_MANUAL_SCOPE_CHANGED'}
$intent=Invoke-R16Button '^确认并写入规则$' 'step04-manual-apply' '选择原文并先看影响范围'
[ordered]@{status='SUBMITTED';intent=$intent;before=$view}
