. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$expanded=Expand-R14Summary '调整跨文件分组'
$choice=Set-R14Choice '待编辑类别' '姓名'
[ordered]@{expanded=$expanded;choice=$choice;table=@(Get-R14Table '跨文件实体分组');fields=@(Get-R14GroupFields);view=Get-R14View}
