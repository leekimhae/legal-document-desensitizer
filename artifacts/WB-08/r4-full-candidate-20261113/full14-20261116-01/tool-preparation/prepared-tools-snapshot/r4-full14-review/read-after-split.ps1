. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$choice=Set-R14Choice '待编辑类别' '姓名' '逐项核对替换建议'
$fields=@(Get-R14GroupFields)
$table=@(Get-R14Table '跨文件实体分组')
$options=@(Get-R14Options '复核行' '逐项核对替换建议')
$capture=@(& ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'capture-review.ps1')))))
[ordered]@{choice=$choice;fields=$fields;table=$table;options=$options;capture=$capture;view=Get-R14View}
