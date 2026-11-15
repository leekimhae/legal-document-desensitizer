. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$main=Get-R13Main
$handle=[intptr]$main.Current.NativeWindowHandle
[void][R13Ui.Native]::SetForegroundWindow($handle)
$source=Find-R13Element (Get-R13Area '选择原文并先看影响范围') '^原文选区$' Edit
$source.SetFocus()
if([R13Ui.Native]::GetForegroundWindow() -ne $handle -or ![Windows.Automation.Automation]::Compare([Windows.Automation.AutomationElement]::FocusedElement,$source)){throw 'R13_SELECTION_FOCUS_DIFFERS'}
$provider=$source.GetCurrentPattern([Windows.Automation.TextPattern]::Pattern)
$exact=$provider.DocumentRange.FindText('林示例',$false,$false)
if(!$exact -or $exact.GetText(-1) -cne '林示例'){throw 'R13_TARGET_RANGE_NOT_EXACT'}
$exact.Select()
Start-Sleep -Milliseconds 150
# A real modifier key-up lets Chromium report the existing selection to React.
[R13Ui.Native]::keybd_event(0x10,0,0,[uintptr]::Zero)
[R13Ui.Native]::keybd_event(0x10,0,2,[uintptr]::Zero)
Start-Sleep -Milliseconds 300
[ordered]@{selected=@($provider.GetSelection()|ForEach-Object {$_.GetText(-1)});selectionStatus=@((Get-R13View).rows|Where-Object {$_.type -eq 'Text' -and $_.name -match '^已选 |^请在原文框'});view=Get-R13View}
