. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step4-ui.ps1'))))
$prepared=Prepare-R17ManualSingle -DocumentOption (Get-R17MaterialId '01-同名甲-合成.txt') -CategoryOption 'name' -ScopeOption '仅本处'
$intent=Invoke-R17Button '^查看影响范围$' 'step04-manual-plan' '选择原文并先看影响范围'
[ordered]@{status='SUBMITTED_PLAN_ONLY';prepared=$prepared;intent=$intent}
