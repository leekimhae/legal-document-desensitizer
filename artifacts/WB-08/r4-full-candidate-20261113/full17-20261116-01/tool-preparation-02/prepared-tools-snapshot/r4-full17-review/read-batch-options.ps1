. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step4-ui.ps1'))))
$null=Expand-R17Summary '^指定代称或撤销已有决定$' $false
$null=Expand-R17Summary '^批量复核（可选，先查看影响范围）$' $true
[ordered]@{options=@(Get-R17Step4Options @('操作','方式','范围轴'));checks=@(Get-R17PolicyChoices);view=Get-R17View}
