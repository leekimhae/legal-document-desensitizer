. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step4-ui.ps1'))))
$intent=Invoke-R18BatchStep apply 'step04-enterprise-apply' '企业名称'
if($intent.status -cne 'INVOKED'){return $intent}
[ordered]@{status='SUBMITTED';intent=$intent}
