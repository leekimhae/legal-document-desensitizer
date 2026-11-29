$ErrorActionPreference = 'Stop'
$request = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:STEP05_NATIVE_REQUEST)) | ConvertFrom-Json
if ($request.button) { Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes }
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class Step05Windows {
    private const int FileNameControl = 1148, FolderNameControl = 1152;
    private const uint WM_SETTEXT = 0x000C, WM_NEXTDLGCTL = 0x0028, WM_COMMAND = 0x0111, BM_CLICK = 0x00F5;
    private delegate bool Visitor(IntPtr handle, IntPtr data);
    [DllImport("user32.dll")] private static extern bool EnumWindows(Visitor callback, IntPtr data);
    [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr parent, Visitor callback, IntPtr data);
    [DllImport("user32.dll")] private static extern IntPtr GetParent(IntPtr handle);
    [DllImport("user32.dll")] private static extern int GetDlgCtrlID(IntPtr handle);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr handle);
    [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr handle, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] private static extern bool PostMessage(IntPtr handle, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern IntPtr SendMessageTimeout(IntPtr handle,
        uint msg, IntPtr wParam, string value, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr handle, out uint pid);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetWindowText(IntPtr handle, StringBuilder text, int length);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr handle, StringBuilder text, int length);
    public static IntPtr Find(uint pid, string title) {
        var matches = new List<IntPtr>();
        EnumWindows(delegate(IntPtr handle, IntPtr unused) {
            uint owner;
            GetWindowThreadProcessId(handle, out owner);
            if (owner != pid) return true;
            var text = new StringBuilder(512);
            GetClassName(handle, text, text.Capacity);
            if (text.ToString() != "#32770") return true;
            GetWindowText(handle, text, text.Capacity);
            if (text.ToString() == title) matches.Add(handle);
            return true;
        }, IntPtr.Zero);
        if (matches.Count > 1) throw new Exception("Native dialog title is not unique");
        return matches.Count == 1 ? matches[0] : IntPtr.Zero;
    }
    public static IntPtr FileNameEdit(IntPtr dialog) {
        var result = IntPtr.Zero;
        EnumChildWindows(dialog, delegate(IntPtr child, IntPtr unused) {
            var name = new StringBuilder(128);
            GetClassName(child, name, name.Capacity);
            if (name.ToString() != "Edit" || !IsWindowVisible(child)) return true;
            for (var p = child; p != dialog && p != IntPtr.Zero; p = GetParent(p)) {
                var id = GetDlgCtrlID(p);
                if (id == FileNameControl || id == FolderNameControl) { result = child; return false; }
            }
            return true;
        }, IntPtr.Zero);
        return result;
    }
    public static void SetSelection(IntPtr dialog, IntPtr edit, string selection) {
        IntPtr result;
        SendMessage(dialog, WM_NEXTDLGCTL, edit, new IntPtr(1));
        if (SendMessageTimeout(edit, WM_SETTEXT, IntPtr.Zero, selection, 2, 2000, out result) == IntPtr.Zero || result == IntPtr.Zero)
            throw new Exception("Native filename field did not accept the fixture");
    }
    public static void AcceptFile(IntPtr dialog) {
        if (!PostMessage(dialog, WM_COMMAND, new IntPtr(1), IntPtr.Zero))
            throw new Exception("Native dialog did not accept the command");
    }
    public static IntPtr WarningButton(IntPtr dialog, string label) {
        var result = IntPtr.Zero;
        EnumChildWindows(dialog, delegate(IntPtr child, IntPtr unused) {
            var text = new StringBuilder(256);
            GetClassName(child, text, text.Capacity);
            if (text.ToString() != "Button" || !IsWindowVisible(child)) return true;
            GetWindowText(child, text, text.Capacity);
            if (text.ToString().Replace("&", "") != label.Replace("&", "")) return true;
            result = child;
            return false;
        }, IntPtr.Zero);
        return result;
    }
    public static void Click(IntPtr button) {
        if (!PostMessage(button, BM_CLICK, IntPtr.Zero, IntPtr.Zero))
            throw new Exception("Native warning did not accept the click");
    }
}
'@

function Test-DisplayedWarning([IntPtr]$handle) {
    $root = [Windows.Automation.AutomationElement]::FromHandle($handle)
    $expected = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty, $request.message)
    foreach ($element in $root.FindAll([Windows.Automation.TreeScope]::Descendants, $expected)) {
        $visible = $element.Current
        if ($visible.ProcessId -eq $request.pid -and !$visible.IsOffscreen -and $visible.Name -ceq $request.message) {
            return $true
        }
    }
    return $false
}

try {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    do {
        $handle = [Step05Windows]::Find($request.pid, $request.title)
        if ($handle -ne [IntPtr]::Zero) {
            if ($request.button) {
                $button = [Step05Windows]::WarningButton($handle, $request.button)
                $accept = $button -ne [IntPtr]::Zero -and (Test-DisplayedWarning $handle)
            } else {
                $edit = [Step05Windows]::FileNameEdit($handle)
                $accept = $edit -ne [IntPtr]::Zero
            }
            if ($accept) { break }
        }
        Start-Sleep -Milliseconds 120
    } while ($timer.Elapsed.TotalSeconds -lt 17)
    if ($handle -eq [IntPtr]::Zero) { throw 'Owned dialog not found' }
    if ($request.button -and !$accept) { throw 'Owned dialog warning text or confirmation button not found' }
    if (!$request.button) {
        if ($edit -eq [IntPtr]::Zero) { throw 'Owned dialog filename field not found' }
        $paths = @($request.paths)
        $value = if ($paths.Count -eq 1) { $paths[0] } else { ($paths | ForEach-Object { '"' + $_ + '"' }) -join ' ' }
        if (!$request.defaultFolder) { [Step05Windows]::SetSelection($handle, $edit, $value) }
        [Step05Windows]::AcceptFile($handle)
        if ($request.folder -and !$request.defaultFolder) {
            # A typed absolute directory first navigates to that folder on some Shell versions.
            Start-Sleep -Milliseconds 850
            if ([Step05Windows]::Find($request.pid, $request.title) -eq $handle) {
                [Step05Windows]::AcceptFile($handle)
            }
        }
    } else {
        [Step05Windows]::Click($button)
    }
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
