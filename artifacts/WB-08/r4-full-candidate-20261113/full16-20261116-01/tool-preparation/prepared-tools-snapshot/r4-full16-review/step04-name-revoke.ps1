. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step4-ui.ps1'))))
$rowOption=Get-R16BoundRowOption '01-同名甲-合成.txt' '姓名' '林示例'
$prepared=Prepare-R16RowDecision -RowOption $rowOption -KindOption '撤销当前决定'
$submitted=Submit-R16RowDecision -RowOption $rowOption -KindOption '撤销当前决定' -ActionId 'step04-name-revoke'
[ordered]@{status='SUBMITTED';prepared=$prepared;submitted=$submitted}
