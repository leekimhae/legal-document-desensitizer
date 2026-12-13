using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace CaseRedactor.Installer {
    internal static class WindowsInstaller {
        private const string Product = InstallerConstants.DefaultProductName;
        private const string Shortcut = Product + ".lnk";
        private const string RemoveShortcut = "卸载 " + Product + ".lnk";

        private sealed class Options {
            internal bool Silent, Verify, NoLaunch;
            internal bool Desktop = true, StartMenu = true;
            internal string Dir, DesktopDir, MenuDir, Log, Existing;
            internal string Registry = InstallerConstants.DefaultUninstallRegSubkey;

            internal void Parse(string[] args) {
                for (int i = 0; i < args.Length; i++) {
                    string arg = args[i].ToLowerInvariant();
                    switch (arg) {
                        case "--silent": case "/s": case "--verify-only": break;
                        case "--no-launch": NoLaunch = true; break;
                        case "--desktop-shortcut": Desktop = true; break;
                        case "--no-desktop-shortcut": Desktop = false; break;
                        case "--start-menu": StartMenu = true; break;
                        case "--no-start-menu": StartMenu = false; break;
                        case "--dir": Dir = Value(args, ref i); break;
                        case "--desktop-dir": DesktopDir = Value(args, ref i); break;
                        case "--start-menu-dir": MenuDir = Value(args, ref i); break;
                        case "--registry-subkey": Registry = Value(args, ref i); break;
                        case "--log": Log = Value(args, ref i); break;
                        default: throw new ArgumentException("未知安装参数：" + args[i]);
                    }
                }
                if (Verify) return;
                Existing = InstallerHelper.ReadExistingInstallLocation(Registry);
                if (Dir == null) Dir = InstallerHelper.ValidateInstallDirectory(Existing) == null
                    ? Existing : InstallerHelper.DefaultInstallDir();
                if (DesktopDir == null) DesktopDir = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                if (MenuDir == null) MenuDir = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
            }

            private static string Value(string[] args, ref int index) {
                if (++index >= args.Length || args[index].StartsWith("--", StringComparison.Ordinal))
                    throw new ArgumentException("安装参数缺少参数值：" + args[index - 1]);
                return args[index];
            }
        }

        private sealed class Result {
            public bool ok, upgraded;
            public string mode, error, installDir, appDir, launcherExe, uninstallerExe;
            public string payloadSha256, desktopShortcut, startMenuShortcut, registrySubkey;
            public int exitCode = InstallerConstants.ExitCancelled;
            public int extractedFiles;
            public string stage = "读取安装参数", recovery = "not-needed";
            public string appVersion, exceptionType, hresult;
            public int? win32Error;
            internal string RecoveryWarning;

            internal void Fail(Exception ex) {
                Failure failure = ex as Failure;
                exitCode = failure == null ? InstallerConstants.ExitError : failure.Code;
                error = ex.Message + RecoveryWarning;
                exceptionType = ex.GetType().Name;
                hresult = "0x" + ex.HResult.ToString("X8");
                if ((unchecked((uint)ex.HResult) >> 16) == 0x8007) win32Error = ex.HResult & 0xffff;
                var native = ex as System.ComponentModel.Win32Exception;
                if (native != null) win32Error = native.NativeErrorCode;
                ok = false;
            }

            internal string SaveFailureSummary() {
                // Only the explicitly requested --log may include paths and the full exception message.
                try {
                    string local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
                    if (string.IsNullOrEmpty(local) || local.Length < 3 || local[1] != ':' || local[2] != '\\' ||
                        new DriveInfo(local.Substring(0, 3)).DriveType != DriveType.Fixed) return null;
                    string dir = Path.Combine(local, "CaseRedactor-SetupLogs");
                    if (LongPathIO.HasReparsePointInPath(dir)) return null;
                    Directory.CreateDirectory(dir);
                    if (LongPathIO.HasReparsePointInPath(dir)) return null;
                    string path = Path.Combine(dir, "setup-" + Guid.NewGuid().ToString("N") + ".json");
                    string json = new JavaScriptSerializer().Serialize(new {
                        appVersion, stage, exitCode, extractedFiles, exceptionType, hresult, win32Error, recovery
                    });
                    using (var output = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                    using (var writer = new StreamWriter(output, new UTF8Encoding(false))) writer.WriteLine(json);
                    return path;
                } catch (Exception) {
                    return null; // Diagnostics must not hide the installation error or change the exit code.
                }
            }

            internal string FailureMessage() {
                string path = SaveFailureSummary();
                return "安装未完成，出错步骤为“" + stage + "”。\n" + error +
                    "\n\n退出码 " + exitCode + "，已解压 " + extractedFiles + " 个文件。" +
                    (path == null ? "\n无法保存诊断摘要，请记下错误提示。" : "\n诊断摘要已保存到\n" + path);
            }
        }

        private sealed class Failure : Exception {
            internal readonly int Code;
            internal Failure(int code, string message) : base(message) { Code = code; }
        }

        [STAThread]
        private static int Main(string[] args) {
            Options options = new Options();
            options.Silent = Array.Exists(args, delegate(string a) {
                return string.Equals(a, "--silent", StringComparison.OrdinalIgnoreCase) || string.Equals(a, "/S", StringComparison.OrdinalIgnoreCase);
            });
            options.Verify = Array.Exists(args, delegate(string a) {
                return string.Equals(a, "--verify-only", StringComparison.OrdinalIgnoreCase);
            });
            Result result = new Result { mode = options.Verify ? "verify-only" : (options.Silent ? "silent" : "gui") };
            try {
                options.Parse(args);
                result.registrySubkey = options.Registry;
                result.stage = "读取安装包";
                string self = Process.GetCurrentProcess().MainModule.FileName;
                using (FileStream source = LongPathIO.OpenRead(self)) {
                    TrailerInfo trailer;
                    try {
                        trailer = InstallerHelper.ReadTrailer(source);
                    } catch (Exception ex) {
                        throw new Failure(InstallerConstants.ExitIntegrityFailed, "安装包尾部校验失败：" + ex.Message);
                    }
                    Version version;
                    if (Version.TryParse(trailer.Metadata.appVersion, out version)) result.appVersion = version.ToString();
                    result.payloadSha256 = trailer.Metadata.payloadSha256;
                    if (options.Verify || options.Silent) {
                        Run(options, result, source, trailer, delegate { });
                    } else {
                        Application.EnableVisualStyles();
                        Application.SetCompatibleTextRenderingDefault(false);
                        using (Wizard wizard = new Wizard(options, result, source, trailer)) Application.Run(wizard);
                    }
                }
            } catch (Exception ex) {
                result.Fail(ex);
                if (!options.Silent && !options.Verify) MessageBox.Show(result.FailureMessage(), Product, MessageBoxButtons.OK, MessageBoxIcon.Error);
                else if (!options.Verify && string.IsNullOrEmpty(options.Log)) result.SaveFailureSummary();
            }
            try { InstallerHelper.WriteJsonLog(options.Log, result); }
            catch { return InstallerConstants.ExitError; }
            return result.exitCode;
        }

        private static void Run(Options o, Result r, FileStream source, TrailerInfo trailer, Action<int, string> progress) {
            if (!o.Verify) {
                r.stage = "检查安装路径";
                r.installDir = o.Dir;
                string error = InstallerHelper.ValidateInstallDirectory(o.Dir);
                if (error != null) throw new Failure(InstallerConstants.ExitUnsafePath, error);
                r.installDir = InstallerHelper.NormalizeDir(o.Dir);
                r.appDir = Path.Combine(r.installDir, trailer.Metadata.archiveRoot);
                r.launcherExe = Path.Combine(r.appDir, InstallerConstants.LauncherExeName);
                r.uninstallerExe = Path.Combine(r.installDir, InstallerConstants.UninstallerExeName);
                error = InstallerHelper.ValidateInstallDirectory(r.appDir);
                if (error != null) throw new Failure(InstallerConstants.ExitUnsafePath, error);
            }
            r.stage = "校验安装包完整性";
            progress(0, "正在校验安装包完整性…");
            string uninstallerHash = InstallerHelper.Sha256Stream(source, trailer.UninstallerOffset, trailer.UninstallerLength, null);
            int last = -1;
            string payloadHash = InstallerHelper.Sha256Stream(source, trailer.PayloadOffset, trailer.PayloadLength, delegate(long done, long total) {
                int percent = (int)(20.0 * done / total);
                if (percent != last) { last = percent; progress(percent, "正在校验安装包完整性…"); }
            });
            if (!Equal(uninstallerHash, trailer.Metadata.uninstallerSha256) || !Equal(payloadHash, trailer.Metadata.payloadSha256))
                throw new Failure(InstallerConstants.ExitIntegrityFailed, "安装包 SHA-256 校验失败，文件可能损坏。");
            if (!o.Verify) {
                r.stage = "获取安装锁";
                using (InstallerHelper.AcquireMaintenanceLock(r.installDir)) Install(o, r, source, trailer, progress);
            }
            r.stage = o.Verify ? "校验完成" : "安装完成";
            r.exitCode = InstallerConstants.ExitOk;
            r.ok = true;
        }

        private static bool Equal(string a, string b) {
            return string.Equals(a, b, StringComparison.OrdinalIgnoreCase);
        }

        private static void CheckRunning(string appDir) {
            List<string> running = InstallerHelper.FindRunningProcessesInDir(appDir);
            if (running.Count > 0) throw new Failure(InstallerConstants.ExitAppRunning, "请先关闭正在运行的程序：" + string.Join("、", running));
        }

        private static void Extract(FileStream source, TrailerInfo trailer, string staging, Result result, Action<int, string> progress) {
            string root = trailer.Metadata.archiveRoot;
            result.stage = "解压程序文件";
            progress(20, "正在解压程序文件…");
            using (SubStream slice = new SubStream(source, trailer.PayloadOffset, trailer.PayloadLength))
            using (ZipArchive zip = new ZipArchive(slice, ZipArchiveMode.Read, false, Encoding.UTF8)) {
                int count = zip.Entries.Count, index = 0, last = 20;
                foreach (ZipArchiveEntry entry in zip.Entries) {
                    string name = entry.FullName.Replace('\\', '/');
                    bool directory = name.EndsWith("/", StringComparison.Ordinal);
                    string[] parts = (directory ? name.Substring(0, name.Length - 1) : name).Split('/');
                    if (parts[0] != root || (parts.Length == 1 && !directory) ||
                        Array.Exists(parts, delegate(string part) { return !InstallerHelper.IsSafePathComponent(part); }))
                        throw new Failure(InstallerConstants.ExitUnsafePath, "压缩包包含不安全的路径：" + entry.FullName);
                    // Each validated component is a single Win32 name. No component can change the base directory.
                    string target = staging + "\\" + string.Join("\\", parts);
                    if (directory) LongPathIO.EnsureDirectory(target);
                    else {
                        if (LongPathIO.Exists(target)) throw new InvalidDataException("压缩包条目重复：" + name);
                        using (Stream input = entry.Open())
                        using (FileStream output = LongPathIO.OpenWrite(target)) {
                            input.CopyTo(output);
                            if (output.Position != entry.Length) throw new InvalidDataException("解压长度不符：" + name);
                        }
                        result.extractedFiles++;
                    }
                    int percent = 20 + 65 * ++index / count;
                    if (percent != last) { last = percent; progress(percent, "正在解压程序文件…"); }
                }
            }
            result.stage = "检查启动程序与便携清单";
            string app = Path.Combine(staging, root);
            if (!LongPathIO.FileExists(Path.Combine(app, InstallerConstants.LauncherExeName)) ||
                !LongPathIO.FileExists(Path.Combine(app, InstallerConstants.PortableManifestName)))
                throw new InvalidDataException("安装包缺少应用启动程序或便携清单。");
        }

        private static InstallManifest MakeManifest(Options o, Result r, InstallerMetadata m) {
            if ((o.Desktop && string.IsNullOrWhiteSpace(o.DesktopDir)) || (o.StartMenu && string.IsNullOrWhiteSpace(o.MenuDir)))
                throw new ArgumentException("无法定位快捷方式目录。");
            string menu = o.StartMenu ? Path.Combine(InstallerHelper.NormalizeDir(o.MenuDir), Product) : null;
            r.desktopShortcut = o.Desktop ? Path.Combine(InstallerHelper.NormalizeDir(o.DesktopDir), Shortcut) : null;
            r.startMenuShortcut = menu == null ? null : Path.Combine(menu, Shortcut);
            return new InstallManifest {
                schemaVersion = 1, productName = Product, publisher = m.publisher, appVersion = m.appVersion,
                archiveRoot = m.archiveRoot, payloadSha256 = m.payloadSha256, payloadBytes = m.payloadBytes,
                uninstallerSha256 = m.uninstallerSha256, installDir = r.installDir, appDir = r.appDir,
                launcherExe = r.launcherExe, uninstallerExe = r.uninstallerExe,
                desktopShortcut = r.desktopShortcut, startMenuDir = menu, startMenuShortcut = r.startMenuShortcut,
                startMenuUninstallShortcut = menu == null ? null : Path.Combine(menu, RemoveShortcut),
                registrySubkey = o.Registry, installedAtUtc = DateTime.UtcNow.ToString("o")
            };
        }

        // Keep old copies until every published file and the uninstall registration are in place.
        private sealed class FileChanges {
            private readonly string staging;
            private readonly Stack<Action> undo = new Stack<Action>();
            internal FileChanges(string staging) { this.staging = staging; }

            private static void Copy(string from, string to) {
                using (Stream input = LongPathIO.OpenRead(from))
                using (Stream output = LongPathIO.OpenWrite(to)) input.CopyTo(output);
            }

            internal void Change(string path, Action<string> write) {
                string old = null;
                if (LongPathIO.FileExists(path)) {
                    old = Path.Combine(staging, Guid.NewGuid().ToString("N") + ".old");
                    Copy(path, old);
                }
                if (write == null) LongPathIO.DeleteFileIfExists(path);
                else {
                    // ShellLink requires a .lnk suffix. Each temporary file is on the destination volume.
                    string temp = path + "." + Guid.NewGuid().ToString("N") + (path.EndsWith(".lnk", StringComparison.OrdinalIgnoreCase) ? ".tmp.lnk" : ".tmp");
                    try {
                        write(temp);
                        LongPathIO.MovePath(temp, path, true);
                    } finally { LongPathIO.DeleteFileIfExists(temp); }
                }
                undo.Push(delegate { if (old == null) LongPathIO.DeleteFileIfExists(path); else Copy(old, path); });
            }

            internal void Rollback() {
                List<Exception> errors = new List<Exception>();
                while (undo.Count > 0) {
                    try { undo.Pop()(); } catch (Exception ex) { errors.Add(ex); }
                }
                if (errors.Count > 0) throw new AggregateException("恢复安装文件时发生错误。", errors);
            }
        }

        private static void CreateLink(FileChanges files, string path, string target, string workDir, string icon) {
            if (path != null) files.Change(path, delegate(string temp) {
                InstallerHelper.CreateShortcut(temp, target, workDir, Path.GetFileNameWithoutExtension(path), icon);
            });
        }

        private static void RetireLink(FileChanges files, string old, string name, string target, InstallManifest next) {
            if (string.IsNullOrEmpty(old) || !Path.IsPathRooted(old) || !Equal(Path.GetFileName(old), name) ||
                Equal(old, next.desktopShortcut) || Equal(old, next.startMenuShortcut) || Equal(old, next.startMenuUninstallShortcut) ||
                !Equal(old, InstallerHelper.NormalizeDir(old)) || InstallerHelper.IsSameOrChildPath(old, InstallerHelper.CaseDataRoot()) ||
                !LongPathIO.FileExists(old) || LongPathIO.HasReparsePointInPath(old)) return;
            try {
                if (!Equal(InstallerHelper.ReadShortcutTarget(old), target)) return;
            } catch (COMException) {
                return; // The user may have replaced the shortcut.
            }
            files.Change(old, null);
        }

        private static void RetirePreviousLinks(FileChanges files, InstallManifest previous, InstallManifest next) {
            if (previous == null || !InstallerHelper.IsSafePathComponent(previous.productName)) return;
            // Earlier manifests name their own launcher. Only trust a target directly inside this installation.
            string launcher = Path.Combine(next.appDir, previous.productName + ".exe");
            if (!Equal(previous.launcherExe, launcher)) return;
            string name = previous.productName + ".lnk";
            RetireLink(files, previous.desktopShortcut, name, launcher, next);
            string menu = previous.startMenuDir;
            if (string.IsNullOrEmpty(menu) || !Equal(Path.GetFileName(menu), previous.productName)) return;
            if (Equal(previous.startMenuShortcut, Path.Combine(menu, name)))
                RetireLink(files, previous.startMenuShortcut, name, launcher, next);
            string uninstall = "卸载 " + name;
            if (Equal(previous.uninstallerExe, next.uninstallerExe) && Equal(previous.startMenuUninstallShortcut, Path.Combine(menu, uninstall)))
                RetireLink(files, previous.startMenuUninstallShortcut, uninstall, next.uninstallerExe, next);
        }

        private static void Install(Options o, Result r, FileStream source, TrailerInfo trailer, Action<int, string> progress) {
            r.stage = "检查运行中的程序";
            CheckRunning(r.appDir);
            r.stage = "检查安装清单与快捷方式目录";
            InstallManifest manifest = MakeManifest(o, r, trailer.Metadata);
            string manifestPath = Path.Combine(r.installDir, InstallerConstants.InstallManifestName);
            InstallManifest previous = null;
            if (LongPathIO.FileExists(manifestPath)) {
                using (StreamReader reader = new StreamReader(LongPathIO.OpenRead(manifestPath), Encoding.UTF8))
                    previous = new JavaScriptSerializer().Deserialize<InstallManifest>(reader.ReadToEnd());
                if (previous == null || !Equal(previous.installDir, r.installDir) || !Equal(previous.appDir, r.appDir))
                    throw new Failure(InstallerConstants.ExitUnsafePath, "已有安装清单与目标目录不一致。");
            }
            r.stage = "准备安装临时目录";
            string tag = Guid.NewGuid().ToString("N").Substring(0, 8);
            string staging = Path.Combine(r.installDir, ".staging-" + tag);
            string backup = Path.Combine(r.installDir, ".backup-" + tag);
            if (LongPathIO.Exists(staging) || LongPathIO.Exists(backup)) throw new IOException("安装临时目录已存在，请重试。");
            LongPathIO.EnsureDirectory(staging);
            FileChanges files = new FileChanges(staging);
            bool saved = false, switched = false;
            try {
                Extract(source, trailer, staging, r, progress);
                r.stage = "切换安装目录";
                progress(86, "正在切换安装目录…");
                CheckRunning(r.appDir);
                RetirePreviousLinks(files, previous, manifest);
                if (LongPathIO.DirectoryExists(r.appDir)) {
                    LongPathIO.MovePath(r.appDir, backup, false);
                    saved = true;
                }
                LongPathIO.MovePath(Path.Combine(staging, manifest.archiveRoot), r.appDir, false);
                switched = true;
                r.stage = "写入卸载程序";
                files.Change(r.uninstallerExe, delegate(string temp) {
                    using (SubStream bytes = new SubStream(source, trailer.UninstallerOffset, trailer.UninstallerLength))
                    using (Stream output = LongPathIO.OpenWrite(temp)) bytes.CopyTo(output);
                });
                progress(93, "正在创建快捷方式与卸载项…");
                r.stage = "创建桌面快捷方式";
                CreateLink(files, manifest.desktopShortcut, r.launcherExe, r.appDir, r.launcherExe);
                r.stage = "创建开始菜单快捷方式";
                CreateLink(files, manifest.startMenuShortcut, r.launcherExe, r.appDir, r.launcherExe);
                r.stage = "创建卸载快捷方式";
                CreateLink(files, manifest.startMenuUninstallShortcut, r.uninstallerExe, r.installDir, r.uninstallerExe);
                r.stage = "写入安装清单";
                files.Change(manifestPath, delegate(string temp) { InstallerHelper.WriteJsonLog(temp, manifest); });
                r.stage = "注册卸载项";
                InstallerHelper.WriteUninstallRegistry(manifest, trailer.Metadata.unpackedBytes);
            } catch (Exception) {
                List<Exception> errors = new List<Exception>();
                try { files.Rollback(); } catch (Exception ex) { errors.Add(ex); }
                try {
                    if (switched) LongPathIO.MovePath(r.appDir, Path.Combine(staging, manifest.archiveRoot), false);
                    if (saved) LongPathIO.MovePath(backup, r.appDir, false);
                } catch (Exception ex) { errors.Add(ex); }
                if (errors.Count == 0) {
                    try { LongPathIO.DeleteTree(staging); } catch (Exception ex) { errors.Add(ex); }
                }
                // Preserve the failing operation and its error even when cleanup also fails.
                r.recovery = errors.Count == 0 ? "rolled-back" : "incomplete";
                if (errors.Count > 0)
                    r.RecoveryWarning = " 恢复或清理未完成，请保留临时目录 " + staging + "。 " + errors[0].Message;
                throw;
            }
            r.stage = "清理安装临时目录";
            LongPathIO.DeleteTree(staging);
            if (saved) LongPathIO.DeleteTree(backup);
            r.upgraded = saved || previous != null;
            progress(100, "安装完成。");
        }

        private sealed class Wizard : Form {
            private readonly Options options;
            private readonly Result result;
            private readonly FileStream source;
            private readonly TrailerInfo trailer;
            private readonly Label hint = new Label(), stage = new Label();
            private readonly TextBox directory = new TextBox();
            private readonly Button browse = new Button(), install = new Button(), cancel = new Button();
            private readonly CheckBox desktop = new CheckBox(), menu = new CheckBox(), launch = new CheckBox();
            private readonly ProgressBar bar = new ProgressBar();
            private bool busy, done;

            internal Wizard(Options o, Result r, FileStream src, TrailerInfo info) {
                options = o; result = r; source = src; trailer = info;
                Text = Product + " " + info.Metadata.appVersion + " 安装程序";
                AutoScaleMode = AutoScaleMode.Dpi;
                Font = new Font("Microsoft YaHei UI", 10);
                FormBorderStyle = FormBorderStyle.FixedDialog;
                MaximizeBox = false;
                StartPosition = FormStartPosition.CenterScreen;
                ClientSize = new Size(600, 370);
                Add(new Label(), "此程序可离线安装，全程无需联网。\n既有案件数据保存在用户目录中，升级和卸载都会保留。\n署名：" +
                    InstallerConstants.DefaultPublisher, 22, 14, 556, 66);
                Add(new Label(), "安装目录", 22, 84, 100, 25);
                Add(directory, o.Dir, 22, 112, 455, 28);
                Add(browse, "浏览...", 485, 110, 90, 30);
                Add(hint, "", 22, 147, 560, 43);
                Add(desktop, "创建桌面快捷方式", 22, 191, 240, 27);
                Add(menu, "创建开始菜单快捷方式", 275, 191, 280, 27);
                desktop.Checked = o.Desktop; menu.Checked = o.StartMenu;
                Add(stage, "", 22, 232, 552, 38);
                Add(bar, "", 22, 273, 552, 16);
                Add(launch, "立即启动 " + Product, 22, 312, 289, 34);
                launch.Visible = false;
                Add(install, "立即安装", 374, 312, 100, 34);
                Add(cancel, "取消", 485, 312, 90, 34);
                AcceptButton = install; CancelButton = cancel;
                directory.TextChanged += delegate { UpdateHint(); };
                browse.Click += delegate {
                    using (FolderBrowserDialog picker = new FolderBrowserDialog()) {
                        picker.Description = "请选择安装目录";
                        picker.SelectedPath = directory.Text;
                        if (picker.ShowDialog(this) == DialogResult.OK) directory.Text = picker.SelectedPath;
                    }
                };
                cancel.Click += delegate { Close(); };
                install.Click += delegate { if (done) Finish(); else StartInstall(); };
                FormClosing += delegate(object sender, FormClosingEventArgs e) { if (busy) e.Cancel = true; };
                UpdateHint();
            }

            private void Add(Control c, string text, int x, int y, int width, int height) {
                c.Text = text; c.SetBounds(x, y, width, height); Controls.Add(c);
            }

            private void UpdateHint() {
                bool exists = !string.IsNullOrEmpty(options.Existing);
                try {
                    if (InstallerHelper.ValidateInstallDirectory(directory.Text) == null)
                        exists |= LongPathIO.DirectoryExists(Path.Combine(directory.Text, trailer.Metadata.archiveRoot));
                } catch (ArgumentException) { }
                hint.Text = exists ? "检测到已安装版本，将执行覆盖升级并保留既有案件数据" : "";
            }

            private void StartInstall() {
                options.Dir = directory.Text; options.Desktop = desktop.Checked; options.StartMenu = menu.Checked;
                busy = true;
                directory.Enabled = browse.Enabled = desktop.Enabled = menu.Enabled = install.Enabled = cancel.Enabled = false;
                Thread worker = new Thread(new ThreadStart(delegate {
                    try {
                        Run(options, result, source, trailer, delegate(int percent, string text) {
                            BeginInvoke(new Action(delegate { bar.Value = percent; stage.Text = text; }));
                        });
                    } catch (Exception ex) { result.Fail(ex); }
                    BeginInvoke(new Action(delegate {
                        busy = false; done = true; install.Enabled = true; install.Text = "完成"; cancel.Visible = false;
                        launch.Visible = result.ok; launch.Checked = result.ok && !options.NoLaunch; launch.Enabled = !options.NoLaunch;
                        if (!result.ok) {
                            stage.Text = "安装未完成。";
                            MessageBox.Show(this, result.FailureMessage(), Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
                        }
                    }));
                }));
                worker.SetApartmentState(ApartmentState.STA);
                worker.Start();
            }

            private void Finish() {
                if (result.ok && launch.Checked) {
                    try { Process.Start(new ProcessStartInfo(result.launcherExe) { WorkingDirectory = result.appDir }); }
                    catch (Exception ex) { MessageBox.Show(this, "安装已完成，启动失败：" + ex.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Warning); }
                }
                Close();
            }
        }
    }
}
