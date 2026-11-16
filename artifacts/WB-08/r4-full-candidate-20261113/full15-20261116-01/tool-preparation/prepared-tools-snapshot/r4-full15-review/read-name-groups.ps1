. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$expanded=Expand-R15Summary '调整跨文件分组'
$choice=Set-R15Choice '待编辑类别' '姓名'
[ordered]@{expanded=$expanded;choice=$choice;table=@(Get-R15Table '跨文件实体分组');fields=@(Get-R15GroupFields);view=Get-R15View}
