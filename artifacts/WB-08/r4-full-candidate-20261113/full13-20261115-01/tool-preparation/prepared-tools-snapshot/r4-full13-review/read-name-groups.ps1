. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$expanded=Expand-R13Summary '调整跨文件分组'
$choice=Set-R13Choice '待编辑类别' '姓名'
[ordered]@{expanded=$expanded;choice=$choice;table=@(Get-R13Table '跨文件实体分组');fields=@(Get-R13GroupFields);view=Get-R13View}
