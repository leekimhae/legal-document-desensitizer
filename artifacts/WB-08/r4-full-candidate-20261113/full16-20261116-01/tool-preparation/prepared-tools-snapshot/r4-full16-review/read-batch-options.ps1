. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step4-ui.ps1'))))
$null=Expand-R16Summary '^指定代称或撤销已有决定$' $false
$null=Expand-R16Summary '^批量复核（可选，先查看影响范围）$' $true
[ordered]@{options=@(Get-R16Step4Options @('操作','方式','范围轴'));checks=@(Get-R16PolicyChoices);view=Get-R16View}
