. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step4-ui.ps1'))))
$rowOption=Get-R17BoundRowOption '01-同名甲-合成.txt' '姓名' '王同名'
$prepared=Prepare-R17RowDecision -RowOption $rowOption -KindOption '确认建议'
$submitted=Submit-R17RowDecision -RowOption $rowOption -KindOption '确认建议' -ActionId 'step04-buyer-confirm'
[ordered]@{status='SUBMITTED';prepared=$prepared;submitted=$submitted}
