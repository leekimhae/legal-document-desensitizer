param([Parameter(Mandatory = $true)][int]$AppProcessId)

$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;

public static class C03Window {
    [StructLayout(LayoutKind.Sequential)]
    public struct Rect { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct MonitorInfo {
        public int Size;
        public Rect Monitor, Work;
        public uint Flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Device;
    }

    [StructLayout(LayoutKind.Explicit, Size = 220, CharSet = CharSet.Unicode)]
    struct DisplayMode {
        [FieldOffset(68)] public ushort Size;
        [FieldOffset(172)] public uint Width;
        [FieldOffset(176)] public uint Height;
    }

    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr window);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr window, int flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern bool EnumDisplaySettings(string device, int modeNumber, ref DisplayMode mode);
    [DllImport("shcore.dll")] static extern int GetScaleFactorForMonitor(IntPtr monitor, out int scale);

    public static object Read(int processId) {
        var prior = SetThreadDpiAwarenessContext(new IntPtr(-4)); // Per-monitor aware v2.
        if (prior == IntPtr.Zero) throw new InvalidOperationException("C03_DPI_CONTEXT");
        try {
            using (var process = Process.GetProcessById(processId)) {
                IntPtr window = process.MainWindowHandle;
                uint owner;
                if (window == IntPtr.Zero || GetWindowThreadProcessId(window, out owner) == 0 || owner != processId)
                    throw new InvalidOperationException("C03_WINDOW_OWNER");
                var monitor = MonitorFromWindow(window, 0);
                var info = new MonitorInfo { Size = Marshal.SizeOf(typeof(MonitorInfo)) };
                var mode = new DisplayMode { Size = 220 };
                Rect outer, client;
                int scale;
                uint dpi = GetDpiForWindow(window);
                if (monitor == IntPtr.Zero || dpi == 0 || !GetMonitorInfo(monitor, ref info) ||
                    !EnumDisplaySettings(info.Device, -1, ref mode) || GetScaleFactorForMonitor(monitor, out scale) != 0 ||
                    !GetWindowRect(window, out outer) || !GetClientRect(window, out client))
                    throw new InvalidOperationException("C03_WINDOW_METRICS");
                return new { pid = processId, hwnd = window.ToInt64().ToString(), dpi, scale,
                    foreground = window == GetForegroundWindow(), device = info.Device,
                    monitor = new { width = mode.Width, height = mode.Height }, monitorRect = info.Monitor,
                    outer, client, boot = process.StartTime.ToUniversalTime().ToString("o") };
            }
        } finally { SetThreadDpiAwarenessContext(prior); }
    }
}
'@

[C03Window]::Read($AppProcessId) | ConvertTo-Json -Depth 5 -Compress
