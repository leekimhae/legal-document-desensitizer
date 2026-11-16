. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$main=Get-R17Main
$handle=[intptr]$main.Current.NativeWindowHandle
[void][R17Ui.Native]::SetForegroundWindow($handle)
$source=Find-R17Element (Get-R17Area '选择原文并先看影响范围') '^原文选区$' Edit
$source.SetFocus()
if([R17Ui.Native]::GetForegroundWindow() -ne $handle -or ![Windows.Automation.Automation]::Compare([Windows.Automation.AutomationElement]::FocusedElement,$source)){throw 'R17_SELECTION_FOCUS_DIFFERS'}
$provider=$source.GetCurrentPattern([Windows.Automation.TextPattern]::Pattern)
$exact=$provider.DocumentRange.FindText('林示例',$false,$false)
if(!$exact -or $exact.GetText(-1) -cne '林示例'){throw 'R17_TARGET_RANGE_NOT_EXACT'}
$exact.Select()
Start-Sleep -Milliseconds 150
# A real modifier key-up lets Chromium report the existing selection to React.
[R17Ui.Native]::keybd_event(0x10,0,0,[uintptr]::Zero)
[R17Ui.Native]::keybd_event(0x10,0,2,[uintptr]::Zero)
Start-Sleep -Milliseconds 300
[ordered]@{selected=@($provider.GetSelection()|ForEach-Object {$_.GetText(-1)});selectionStatus=@((Get-R17View).rows|Where-Object {$_.type -eq 'Text' -and $_.name -match '^已选 |^请在原文框'});view=Get-R17View}
