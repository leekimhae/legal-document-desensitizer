. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step4-ui.ps1'))))
$null=Expand-R12Summary '^调整跨文件分组（按需操作）$' $false
$null=Expand-R12Summary '^指定代称或撤销已有决定$' $true
[ordered]@{options=@(Get-R12Step4Options @('复核行','操作'));view=Get-R12View}
