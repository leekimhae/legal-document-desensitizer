using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

namespace CaseRedactor {
public static class PortableLauncher {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int MessageBoxW(IntPtr hWnd, string text, string caption, uint type);

    static string Quote(string arg) {
        if (string.IsNullOrEmpty(arg)) return "\"\"";
        bool needs = false;
        foreach (char c in arg) {
            if (char.IsWhiteSpace(c) || c == '"') { needs = true; break; }
        }
        if (!needs) return arg;
        var sb = new StringBuilder();
        sb.Append('"');
        int slashes = 0;
        foreach (char c in arg) {
            if (c == '\\') { slashes++; }
            else if (c == '"') { sb.Append('\\', slashes * 2 + 1); sb.Append('"'); slashes = 0; }
            else { if (slashes > 0) { sb.Append('\\', slashes); slashes = 0; } sb.Append(c); }
        }
        if (slashes > 0) sb.Append('\\', slashes * 2);
        sb.Append('"');
        return sb.ToString();
    }

    [STAThread]
    public static int Main(string[] args) {
        try {
            string here = AppDomain.CurrentDomain.BaseDirectory;
            string electron = Path.Combine(here, "runtime\\electron\\electron.exe");
            string script = Path.Combine(here, "tools\\portable-start.mjs");
            if (!File.Exists(electron) || !File.Exists(script)) {
                MessageBoxW(IntPtr.Zero,
                    "未找到完整的便携版运行文件，请确认已完整解压整个压缩包后再双击启动。\n\n缺少文件：\n"
                    + (!File.Exists(electron) ? electron + "\n" : "")
                    + (!File.Exists(script) ? script + "\n" : ""),
                    "法律文书脱敏助手", 0x10);
                return 1;
            }

            var argBuilder = new StringBuilder();
            argBuilder.Append(Quote(script));
            bool isSelfCheck = false;
            if (args != null) {
                foreach (string a in args) {
                    if (string.Equals(a, "--self-check", StringComparison.OrdinalIgnoreCase)) isSelfCheck = true;
                    argBuilder.Append(' ').Append(Quote(a));
                }
            }

            var psi = new ProcessStartInfo {
                FileName = electron,
                Arguments = argBuilder.ToString(),
                WorkingDirectory = here,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardError = !isSelfCheck,
                StandardErrorEncoding = !isSelfCheck ? Encoding.UTF8 : null,
            };
            psi.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1";

            using (var proc = Process.Start(psi)) {
                if (proc == null) {
                    MessageBoxW(IntPtr.Zero, "无法启动法律文书脱敏助手运行环境。", "法律文书脱敏助手", 0x10);
                    return 1;
                }
                string stderr = !isSelfCheck ? proc.StandardError.ReadToEnd() : "";
                proc.WaitForExit();
                if (proc.ExitCode != 0 && !isSelfCheck) {
                    string detail = string.IsNullOrWhiteSpace(stderr) ? ("退出码：" + proc.ExitCode) : stderr.Trim();
                    if (detail.Length > 800) detail = detail.Substring(0, 800) + "...";
                    MessageBoxW(IntPtr.Zero, "启动失败：\n\n" + detail, "法律文书脱敏助手", 0x10);
                }
                return proc.ExitCode;
            }
        } catch (Exception ex) {
            MessageBoxW(IntPtr.Zero, "启动异常：" + ex.Message, "法律文书脱敏助手", 0x10);
            return 1;
        }
    }
}
}
