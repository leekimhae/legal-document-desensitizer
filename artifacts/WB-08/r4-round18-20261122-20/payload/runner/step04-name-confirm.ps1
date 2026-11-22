. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step4-ui.ps1'))))
$rowOption=Get-R18BoundRowOption '01-同名甲-合成.txt' '姓名' '林示例'
$prepared=Prepare-R18RowDecision -RowOption $rowOption -KindOption '确认建议'
if($prepared.status -cne 'PREPARED_NOT_SUBMITTED'){return $prepared}
$submitted=Submit-R18RowDecision -RowOption $rowOption -KindOption '确认建议' -ActionId 'step04-name-confirm'
if($submitted.status -cne 'SUBMITTED'){return $submitted}
[ordered]@{status='SUBMITTED';prepared=$prepared;submitted=$submitted}
