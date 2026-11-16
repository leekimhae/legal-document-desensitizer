Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
if (-not ('R14Ui.Native' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace R14Ui { public static class Native {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr handle);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hwnd, uint flag);
    [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
} }
'@
}

function Get-R14Windows {
    $productExe = Join-Path $Install 'runtime\electron\electron.exe'
    $productProcesses = @(Get-Process -Name electron -ErrorAction SilentlyContinue | Where-Object {
        try { $_.Path -eq $productExe } catch { $false }
    } | Select-Object -ExpandProperty Id)
    if (-not $productProcesses.Count) {throw 'R4_PRODUCT_WINDOW_PROCESS_NOT_FOUND'}
    $root = [System.Windows.Automation.AutomationElement]::RootElement
    foreach($window in $root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)) {
        if ($productProcesses -contains $window.Current.ProcessId) { $window }
    }
}

function Get-R14Main {
    $windows = @(Get-R14Windows | Where-Object {$_.Current.ClassName -eq 'Chrome_WidgetWin_1' -and $_.Current.Name})
    if ($windows.Count -ne 1) {throw "R4_MAIN_WINDOW_COUNT=$($windows.Count)"}
    return $windows[0]
}

function Get-R14Dialog([string]$Title) {
    $main = Get-R14Main
    $dialogs = @(Get-R14Windows | Where-Object {$_.Current.Name -eq $Title -and $_.Current.ClassName -eq '#32770'})
    if (-not $dialogs.Count) {
        $condition = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty,$Title)
        $dialogs = @($main.FindAll([System.Windows.Automation.TreeScope]::Descendants,$condition) | Where-Object {$_.Current.ClassName -eq '#32770'})
    }
    if ($dialogs.Count -ne 1) {throw "R4_DIALOG_COUNT=$($dialogs.Count) title=$Title"}
    return $dialogs[0]
}

function Get-R14Tree([string]$DialogTitle='', [int]$Limit=450) {
    $windows = @(Get-R14Windows)
    $win = if ($DialogTitle) {Get-R14Dialog $DialogTitle} else {Get-R14Main}
    $elements = @($win.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition))
    $rows = @(foreach ($element in $elements) {
        try {
            $props=$element.Current
            if ($props.IsPassword -or !$props.ControlType -or !$props.ControlType.ProgrammaticName) {continue}
            $type=$props.ControlType.ProgrammaticName.Replace('ControlType.','')
            if (!$props.Name -and !$props.AutomationId -and $type -notin 'Edit','Document','Window') {continue}
            [ordered]@{name=$props.Name;type=$type;id=$props.AutomationId;className=$props.ClassName;enabled=$props.IsEnabled;offscreen=$props.IsOffscreen}
        } catch [System.Windows.Automation.ElementNotAvailableException] {continue}
    })
    [ordered]@{utc=[DateTime]::UtcNow.ToString('o');windows=@($windows | ForEach-Object {
        [ordered]@{name=$_.Current.Name;className=$_.Current.ClassName;pid=$_.Current.ProcessId;handle=$_.Current.NativeWindowHandle}
    });count=$rows.Count;elements=@($rows|Select-Object -First $Limit)}
}

function Find-R14Element($Window, [string]$NamePattern, [string]$Type='', [string]$AutomationId='') {
    $all = $Window.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
    $found = @(foreach ($el in $all) {
        try {
            $p = $el.Current
            if ($p.IsPassword -or ($Type -and $p.ControlType.ProgrammaticName -ne "ControlType.$Type")) {continue}
            if ($AutomationId -and $p.AutomationId -cne $AutomationId) {continue}
            if ($p.Name -match $NamePattern -and $p.IsEnabled) {$el}
        } catch [System.Windows.Automation.ElementNotAvailableException] {continue}
    })
    if ($found.Count -ne 1) {throw "R4_CONTROL_COUNT=$($found.Count) type=$Type pattern=$NamePattern id=$AutomationId"}
    return $found[0]
}

function Send-R14Key($Window,$Element,[byte]$Key) {
    $hwnd=[intptr]$Window.Current.NativeWindowHandle
    [void][R14Ui.Native]::SetForegroundWindow($hwnd)
    $Element.SetFocus()
    $fg=[R14Ui.Native]::GetForegroundWindow()
    if ($fg -ne $hwnd) {throw 'R4_FOREGROUND_WINDOW_MISMATCH'}
    $focused=[System.Windows.Automation.AutomationElement]::FocusedElement
    if (![System.Windows.Automation.Automation]::Compare($focused,$Element)) {throw 'R4_FOCUSED_CONTROL_MISMATCH'}
    [R14Ui.Native]::keybd_event($Key,0,0,[uintptr]::Zero)
    [R14Ui.Native]::keybd_event($Key,0,2,[uintptr]::Zero)
}

function Invoke-R14Control([string]$NamePattern,[string]$Type='Button',[string]$DialogTitle='',[string]$AutomationId='') {
    $win = if ($DialogTitle) {Get-R14Dialog $DialogTitle} else {Get-R14Main}
    $el = Find-R14Element $win $NamePattern $Type $AutomationId
    $name = $el.Current.Name
    if ($name -match '^解析全部待处理') {throw 'USE_START_R4_BATCH_ONCE'}
    $key = if ($Type -eq 'Button') {[byte]32} else {[byte]13}
    Send-R14Key $win $el $key
    [ordered]@{utc=[DateTime]::UtcNow.ToString('o');action='activate';name=$name}
}

function Set-R14Field([string]$NamePattern,[string]$Value,[string]$DialogTitle='',[string]$AutomationId='') {
    $win = if ($DialogTitle) {Get-R14Dialog $DialogTitle} else {Get-R14Main}
    $el = Find-R14Element $win $NamePattern Edit $AutomationId
    $pattern = $el.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    $pattern.SetValue($Value)
    if ($pattern.Current.Value -cne $Value) {throw 'R4_FIELD_VALUE_READBACK_MISMATCH'}
    [ordered]@{utc=[DateTime]::UtcNow.ToString('o');action='set-field';field=$el.Current.Name;characters=$Value.Length}
}

