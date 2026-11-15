. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step4-ui.ps1'))))
$areaName='选择原文并先看影响范围'
$source=Find-R13Element (Get-R13Area $areaName) '^原文选区$' Edit
[ordered]@{options=@(Get-R13Step4Options @('材料','类别','范围') $areaName);sourcePatterns=@($source.GetSupportedPatterns()|ForEach-Object {$_.ProgrammaticName});view=Get-R13View}
