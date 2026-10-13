param([switch]$DefinitionsOnly)

$ErrorActionPreference = 'Stop'
function Show-Wb08ExistingWindows {
    param([string]$ExpectedExecutable, [object[]]$Processes, [object[]]$Windows,
        [scriptblock]$ShowAction, [scriptblock]$ForegroundAction)
    $target = [IO.Path]::GetFullPath($ExpectedExecutable)
    $allowed = @{}
    foreach ($candidate in $Processes) {
        if ([string]::IsNullOrWhiteSpace($candidate.ExecutablePath) -or
            [string]::IsNullOrWhiteSpace($candidate.CommandLine)) { continue }
        try { $actual = [IO.Path]::GetFullPath($candidate.ExecutablePath) } catch { continue }
        if (-not [StringComparer]::OrdinalIgnoreCase.Equals($target, $actual)) { continue }
        if ($candidate.CommandLine -match '(?i)(?:^|\s)"?--type(?:=|\s)') { continue }
        if ([long]$candidate.ProcessId -gt 0) { $allowed[[long]$candidate.ProcessId] = $true }
    }
    $matched = 0; $visible = 0; $lastVisible = $null
    foreach ($window in $Windows) {
        if (-not $allowed.ContainsKey([long]$window.ProcessId) -or
            $window.ClassName -cne 'Chrome_WidgetWin_1') { continue }
        $matched++
        $command = if ($window.Minimized) { 9 } else { 5 }
        if (& $ShowAction $window.Handle $command) { $visible++; $lastVisible = $window.Handle }
    }
    if ($null -ne $lastVisible) { $null = & $ForegroundAction $lastVisible }
    return [ordered]@{ matchedWindows = $matched; visibleWindows = $visible }
}
if ($DefinitionsOnly) { return }

$wb08Directory = $env:WB08_TRACE_DIR
if ([string]::IsNullOrWhiteSpace($wb08Directory)) { throw 'Please open show-existing.cmd from the diagnostic folder.' }
$wb08Config = Get-Content -LiteralPath (Join-Path $wb08Directory 'target.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$wb08Executable = Join-Path $wb08Config.installRoot 'runtime\electron\electron.exe'
$wb08Processes = @(Get-CimInstance Win32_Process -Filter "Name = 'electron.exe'" | Select-Object ProcessId, ExecutablePath, CommandLine)
if (-not ('Wb08VisibleWindows' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class Wb08VisibleWindows {
    public sealed class Window {
        public IntPtr Handle;
        public uint ProcessId;
        public string ClassName;
        public bool Minimized;
    }
    private delegate bool EnumWindowCallback(IntPtr window, IntPtr data);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowCallback callback, IntPtr data);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr window, StringBuilder text, int length);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int command);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
    public static List<Window> Read() {
        var result = new List<Window>();
        EnumWindows(delegate(IntPtr handle, IntPtr data) {
            uint processId; GetWindowThreadProcessId(handle, out processId);
            var text = new StringBuilder(256); GetClassName(handle, text, text.Capacity);
            result.Add(new Window { Handle=handle, ProcessId=processId, ClassName=text.ToString(), Minimized=IsIconic(handle) });
            return true;
        }, IntPtr.Zero);
        return result;
    }
}
'@
}
$wb08Result = Show-Wb08ExistingWindows -ExpectedExecutable $wb08Executable -Processes $wb08Processes `
    -Windows @([Wb08VisibleWindows]::Read()) -ShowAction {
        param($handle, $command)
        $null = [Wb08VisibleWindows]::ShowWindow($handle, $command)
        return [Wb08VisibleWindows]::IsWindowVisible($handle)
    } -ForegroundAction { param($handle) [Wb08VisibleWindows]::SetForegroundWindow($handle) }
Write-Output ('匹配工作台窗口：' + $wb08Result.matchedWindows + '；当前可见：' + $wb08Result.visibleWindows)
Write-Output '请逐个点击已显示工作台右上角 X 正常退出，等待关闭完成后，再启动新版诊断入口。'
Write-Output '此工具仅显示已有窗口，不启动或结束产品进程；不表示产品功能验收通过。'
