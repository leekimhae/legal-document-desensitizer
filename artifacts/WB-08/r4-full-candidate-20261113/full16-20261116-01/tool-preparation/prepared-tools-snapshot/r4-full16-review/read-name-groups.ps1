. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$expanded=Expand-R16Summary '调整跨文件分组'
$choice=Set-R16Choice '待编辑类别' '姓名'
[ordered]@{expanded=$expanded;choice=$choice;table=@(Get-R16Table '跨文件实体分组');fields=@(Get-R16GroupFields);view=Get-R16View}
