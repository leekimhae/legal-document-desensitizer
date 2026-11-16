. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$source=Find-R17Element (Get-R17Area '选择原文并先看影响范围') '^原文选区$' Edit
$source.SetFocus()
$provider=$source.GetCurrentPattern([Windows.Automation.TextPattern]::Pattern)
$selection=$provider.DocumentRange.FindText('林示例',$false,$false)
if(!$selection -or $selection.GetText(-1) -cne '林示例'){throw 'R17_TARGET_RANGE_NOT_EXACT'}
$selection.Select()
$clock=[Diagnostics.Stopwatch]::StartNew()
do{
    $actual=@($provider.GetSelection()|ForEach-Object {$_.GetText(-1)})
    if($actual.Count -eq 1 -and $actual[0] -ceq '林示例'){break}
    Start-Sleep -Milliseconds 150
}while($clock.Elapsed.TotalSeconds -lt 3)
[ordered]@{status=$(if($actual.Count -eq 1 -and $actual[0] -ceq '林示例'){'EXACT_SELECTED'}else{'SELECTION_DIFFERS'});selected=$actual;selectionStatus=@((Get-R17View).rows|Where-Object {$_.type -eq 'Text' -and $_.name -match '^已选 |^请在原文框'});view=Get-R17View}
