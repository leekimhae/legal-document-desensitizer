. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step4-ui.ps1'))))
$prepared=Prepare-R18EnterpriseBatch -OperationOption '批量替换' -MethodOption '接受建议代称' -AxisOption '类别' -OrganizationCheckbox '企业名称'
$intent=Invoke-R18BatchStep plan 'step04-enterprise-plan' '企业名称'
if($intent.status -cne 'INVOKED'){return $intent}
[ordered]@{status='SUBMITTED_PLAN_ONLY';prepared=$prepared;intent=$intent}
