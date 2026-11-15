. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$source=Find-R13Element (Get-R13Area '选择原文并先看影响范围') '^原文选区$' Edit
$provider=$source.GetCurrentPattern([Windows.Automation.TextPattern]::Pattern)
$actual=$source.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value
[ordered]@{sourceLength=$actual.Length;targetOffset=$actual.IndexOf('林示例');selected=@($provider.GetSelection()|ForEach-Object {$_.GetText(-1)});patterns=@($source.GetSupportedPatterns()|ForEach-Object {$_.ProgrammaticName});selectionStatus=@((Get-R13View).rows|Where-Object {$_.type -eq 'Text' -and $_.name -match '^已选 |^请在原文框'});view=Get-R13View}
