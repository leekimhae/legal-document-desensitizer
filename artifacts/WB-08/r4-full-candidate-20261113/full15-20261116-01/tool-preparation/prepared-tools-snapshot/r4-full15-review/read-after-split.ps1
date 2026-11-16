. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$choice=Set-R15Choice '待编辑类别' '姓名' '逐项核对替换建议'
$fields=@(Get-R15GroupFields)
$table=@(Get-R15Table '跨文件实体分组')
$options=@(Get-R15Options '复核行' '逐项核对替换建议')
$capture=@(& ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'capture-review.ps1')))))
[ordered]@{choice=$choice;fields=$fields;table=$table;options=$options;capture=$capture;view=Get-R15View}
