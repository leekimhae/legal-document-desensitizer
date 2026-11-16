. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step4-ui.ps1'))))
$rowOption=Get-R14BoundRowOption '01-同名甲-合成.txt' '姓名' '林示例'
$prepared=Prepare-R14RowDecision -RowOption $rowOption -KindOption '指定代称' -Token '【姓名88】'
$submitted=Submit-R14RowDecision -RowOption $rowOption -KindOption '指定代称' -Token '【姓名88】' -ActionId 'step04-name-edit'
[ordered]@{status='SUBMITTED';prepared=$prepared;submitted=$submitted}
