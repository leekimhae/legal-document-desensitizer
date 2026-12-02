using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

namespace CaseRedactor.Installer {
    internal static class WindowsUninstaller {
        private const string Product = InstallerConstants.DefaultProductName;

        private sealed class Failure : Exception {
            internal readonly int Code;
            internal Failure(int code, string message) : base(message) { Code = code; }
        }

        [STAThread]
        private static int Main(string[] args) {
            bool silent = Array.Exists(args, IsSilentFlag);
            bool selfDelete = true;
            bool scheduled = false;
            string logPath = null;
            string error = null;
            int code = InstallerConstants.ExitOk;
            string installDir = null;
            try {
                for (int i = 0; i < args.Length; i++) {
                    if (IsSilentFlag(args[i])) continue;
                    if (args[i] == "--no-self-delete") selfDelete = false;
                    else if (args[i] == "--log" && i + 1 < args.Length) logPath = Path.GetFullPath(args[++i]);
                    else throw new ArgumentException("无法识别卸载参数或缺少参数值：" + args[i]);
                }
                string exePath;
                using (Process process = Process.GetCurrentProcess()) exePath = process.MainModule.FileName;
                installDir = Path.GetDirectoryName(exePath);
                string manifestPath = Path.Combine(installDir, InstallerConstants.InstallManifestName);
                using (InstallerHelper.AcquireMaintenanceLock(installDir)) {
                    if (!LongPathIO.FileExists(manifestPath))
                        throw new FileNotFoundException("未找到安装清单 install-manifest.json。请在原安装目录中运行卸载程序。");
                    if (LongPathIO.HasReparsePointInPath(manifestPath))
                        throw Unsafe("安装清单路径包含重解析点。");
                    InstallManifest manifest = ReadManifest(manifestPath);
                    ValidateManifest(manifest, installDir, exePath);
                    bool removeRegistry = OwnsRegistryEntry(manifest);
                    if (LongPathIO.DirectoryExists(manifest.appDir) && !removeRegistry &&
                        !(LongPathIO.FileExists(manifest.launcherExe) &&
                          LongPathIO.FileExists(Path.Combine(manifest.appDir, InstallerConstants.PortableManifestName))))
                        throw Unsafe("无法确认程序目录属于本安装。");
                    if (InstallerHelper.FindRunningProcessesInDir(manifest.appDir).Count != 0)
                        throw new Failure(InstallerConstants.ExitAppRunning, "程序仍在运行。请关闭" + Product + "后重试。");
                    if (!silent && MessageBox.Show(
                        "卸载将移除程序文件、快捷方式与卸载注册项，不会删除用户数据目录中的案件工作区与已保存的脱敏文件。\n\n确定卸载吗？",
                        Product + " 卸载程序", MessageBoxButtons.YesNo, MessageBoxIcon.Question,
                        MessageBoxDefaultButton.Button2) != DialogResult.Yes)
                        throw new Failure(InstallerConstants.ExitCancelled, "已取消卸载。");

                    RemoveShortcut(manifest.desktopShortcut, manifest.launcherExe);
                    RemoveShortcut(manifest.startMenuShortcut, manifest.launcherExe);
                    RemoveShortcut(manifest.startMenuUninstallShortcut, exePath);
                    RemoveEmptyMenuFolder(manifest.startMenuDir);
                    if (removeRegistry) InstallerHelper.DeleteUninstallRegistry(manifest.registrySubkey);
                    LongPathIO.DeleteTree(manifest.appDir);
                    // Keep the manifest available for a retry if the cleanup process cannot start.
                    if (selfDelete) {
                        ScheduleSelfDelete(exePath, installDir, manifestPath);
                        scheduled = true;
                    }
                    LongPathIO.DeleteFileIfExists(manifestPath);
                }
            } catch (Exception ex) {
                Failure failure = ex as Failure;
                code = failure == null ? InstallerConstants.ExitError : failure.Code;
                error = ex.Message;
            }
            try {
                InstallerHelper.WriteJsonLog(logPath, new {
                    ok = code == InstallerConstants.ExitOk, mode = "uninstall", exitCode = code,
                    error = error, installDir = installDir, selfDeleteScheduled = scheduled
                });
            } catch (Exception ex) {
                error = "无法写入卸载日志：" + ex.Message;
                if (code == InstallerConstants.ExitOk) code = InstallerConstants.ExitError;
            }
            if (!silent && code != InstallerConstants.ExitOk && code != InstallerConstants.ExitCancelled)
                MessageBox.Show(error, Product + " 卸载程序", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return code;
        }

        private static bool IsSilentFlag(string value) {
            return string.Equals(value, "--silent", StringComparison.OrdinalIgnoreCase) ||
                   string.Equals(value, "/S", StringComparison.OrdinalIgnoreCase);
        }

        private static Failure Unsafe(string message) {
            return new Failure(InstallerConstants.ExitUnsafePath, message);
        }

        private static InstallManifest ReadManifest(string path) {
            using (FileStream stream = LongPathIO.OpenRead(path)) {
                if (stream.Length > 1048576) throw new InvalidDataException("安装清单过大。");
                using (var reader = new StreamReader(stream, new UTF8Encoding(false, true))) {
                    InstallManifest manifest = new JavaScriptSerializer().Deserialize<InstallManifest>(reader.ReadToEnd());
                    if (manifest == null) throw new InvalidDataException("安装清单为空。");
                    return manifest;
                }
            }
        }

        private static bool SamePath(string recorded, string expected) {
            return !string.IsNullOrWhiteSpace(recorded) && Path.IsPathRooted(recorded) &&
                string.Equals(InstallerHelper.NormalizeDir(recorded), InstallerHelper.NormalizeDir(expected),
                              StringComparison.OrdinalIgnoreCase);
        }

        private static void ValidateManifest(InstallManifest m, string installDir, string exePath) {
            string problem = InstallerHelper.ValidateInstallDirectory(m.installDir);
            if (problem != null) throw Unsafe(problem);
            if (!SamePath(m.installDir, installDir) || !SamePath(m.uninstallerExe, exePath) ||
                !SamePath(exePath, Path.Combine(installDir, InstallerConstants.UninstallerExeName)))
                throw Unsafe("安装清单与当前卸载程序的位置不一致。");
            if (!InstallerHelper.IsSafePathComponent(m.archiveRoot) ||
                !SamePath(m.appDir, Path.Combine(installDir, m.archiveRoot)) ||
                !SamePath(m.launcherExe, Path.Combine(m.appDir, InstallerConstants.LauncherExeName)))
                throw Unsafe("安装清单中的程序目录或启动程序路径无效。");
            problem = InstallerHelper.ValidateInstallDirectory(m.appDir);
            if (problem != null) throw Unsafe(problem);
            if (InstallerHelper.IsSameOrChildPath(InstallerHelper.CaseDataRoot(), m.appDir))
                throw Unsafe("程序目录包含案件数据目录。");
            if (string.IsNullOrWhiteSpace(m.registrySubkey))
                throw Unsafe("安装清单缺少卸载注册表子键。");

            if (!string.IsNullOrEmpty(m.desktopShortcut))
                ValidateShortcut(m.desktopShortcut, Product + ".lnk", null);
            if (!string.IsNullOrEmpty(m.startMenuDir)) {
                if (!Path.IsPathRooted(m.startMenuDir) || !string.Equals(
                    Path.GetFileName(InstallerHelper.NormalizeDir(m.startMenuDir)), Product, StringComparison.OrdinalIgnoreCase))
                    throw Unsafe("开始菜单目录名称无效。");
            } else if (!string.IsNullOrEmpty(m.startMenuShortcut) || !string.IsNullOrEmpty(m.startMenuUninstallShortcut)) {
                throw Unsafe("安装清单缺少开始菜单目录。");
            }
            if (!string.IsNullOrEmpty(m.startMenuShortcut))
                ValidateShortcut(m.startMenuShortcut, Product + ".lnk", m.startMenuDir);
            if (!string.IsNullOrEmpty(m.startMenuUninstallShortcut))
                ValidateShortcut(m.startMenuUninstallShortcut, "卸载 " + Product + ".lnk", m.startMenuDir);
        }

        private static void ValidateShortcut(string path, string name, string parent) {
            if (!Path.IsPathRooted(path) || !string.Equals(Path.GetFileName(path), name, StringComparison.OrdinalIgnoreCase) ||
                (parent != null && !SamePath(path, Path.Combine(parent, name))))
                throw Unsafe("安装清单中的快捷方式路径无效。");
        }

        private static bool OwnsRegistryEntry(InstallManifest m) {
            using (RegistryKey key = Registry.CurrentUser.OpenSubKey(m.registrySubkey, false)) {
                if (key == null) return false;
                string uninstall = key.GetValue("UninstallString") as string;
                string icon = key.GetValue("DisplayIcon") as string;
                if (!SamePath(key.GetValue("InstallLocation") as string, m.installDir) ||
                    !string.Equals(uninstall, "\"" + m.uninstallerExe + "\"", StringComparison.OrdinalIgnoreCase))
                    return false; // Another installation can own the same registration.
                if (!string.Equals(icon, m.launcherExe + ",0", StringComparison.OrdinalIgnoreCase))
                    throw Unsafe("注册表中的启动程序与安装清单不一致。");
                return true;
            }
        }

        private static void RemoveShortcut(string path, string expectedTarget) {
            if (string.IsNullOrEmpty(path) || !LongPathIO.FileExists(path) ||
                LongPathIO.HasReparsePointInPath(path)) return;
            string target;
            try {
                target = InstallerHelper.ReadShortcutTarget(path);
            } catch (COMException) {
                return; // A user may have replaced the link with a different file.
            }
            if (SamePath(target, expectedTarget)) LongPathIO.DeleteFileIfExists(path);
        }

        private static void RemoveEmptyMenuFolder(string path) {
            if (string.IsNullOrEmpty(path) || !LongPathIO.DirectoryExists(path) ||
                LongPathIO.HasReparsePointInPath(path)) return;
            try {
                Directory.Delete(path, false);
            } catch (IOException ex) {
                // ERROR_DIR_NOT_EMPTY is expected when the user has added other links.
                if ((ex.HResult & 65535) != 145) throw;
            }
        }

        private static void ScheduleSelfDelete(string exe, string dir, string manifest) {
            // Delayed expansion inserts path values after cmd has parsed its operators.
            // The command itself is constant, including when a folder contains %, ! or &.
            const string args = "/d /q /v:on /c for /l %i in (1,1,30) do @(" +
                "if not exist \"!CR_UNINSTALL_MANIFEST!\" (" +
                "del /f /q /a \"!CR_UNINSTALL_IMAGE!\" 2>nul & " +
                "if not exist \"!CR_UNINSTALL_IMAGE!\" (rd \"!CR_UNINSTALL_DIR!\" 2>nul & exit /b 0)) & " +
                "\"!CR_UNINSTALL_PING!\" -n 2 127.0.0.1 >nul)";
            var info = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "cmd.exe"), args);
            info.WorkingDirectory = Environment.SystemDirectory;
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.WindowStyle = ProcessWindowStyle.Hidden;
            info.EnvironmentVariables["CR_UNINSTALL_MANIFEST"] = manifest;
            info.EnvironmentVariables["CR_UNINSTALL_IMAGE"] = exe;
            info.EnvironmentVariables["CR_UNINSTALL_DIR"] = dir;
            info.EnvironmentVariables["CR_UNINSTALL_PING"] = Path.Combine(Environment.SystemDirectory, "ping.exe");
            using (Process child = Process.Start(info)) {
                if (child == null) throw new IOException("无法启动卸载程序清理进程。");
            }
        }
    }
}
