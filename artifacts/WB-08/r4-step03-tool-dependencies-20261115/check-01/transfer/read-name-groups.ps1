. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$expanded=Expand-R12Summary '调整跨文件分组'
$choice=Set-R12Choice '待编辑类别' '姓名'
[ordered]@{expanded=$expanded;choice=$choice;table=@(Get-R12Table '跨文件实体分组');fields=@(Get-R12GroupFields);view=Get-R12View}
