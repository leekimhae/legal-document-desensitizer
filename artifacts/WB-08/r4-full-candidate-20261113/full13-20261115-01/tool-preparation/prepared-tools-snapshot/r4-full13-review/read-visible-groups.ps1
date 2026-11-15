. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$combo=Find-R13Element (Get-R13Main) '^待编辑类别$' ComboBox
$states=@(foreach($item in $combo.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)){
    $selection=$null
    if($item.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$selection)){[ordered]@{name=$item.Current.Name;selected=$selection.Current.IsSelected}}
})
[ordered]@{comboPatterns=@($combo.GetSupportedPatterns()|ForEach-Object {$_.ProgrammaticName});choices=$states;table=@(Get-R13Table '跨文件实体分组');fields=@(Get-R13GroupFields);view=Get-R13View}
