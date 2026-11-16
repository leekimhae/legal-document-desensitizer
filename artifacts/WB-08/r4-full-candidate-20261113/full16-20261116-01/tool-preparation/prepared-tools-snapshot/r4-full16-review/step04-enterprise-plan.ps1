. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step4-ui.ps1'))))
$prepared=Prepare-R16EnterpriseBatch -OperationOption '批量替换' -MethodOption '接受建议代称' -AxisOption '类别' -OrganizationCheckbox '企业名称'
$intent=Invoke-R16Button '^查看批量影响计划$' 'step04-enterprise-plan' '逐项核对替换建议'
[ordered]@{status='SUBMITTED_PLAN_ONLY';prepared=$prepared;intent=$intent}
