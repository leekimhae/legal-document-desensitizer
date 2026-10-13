using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;

namespace T011
{
    public sealed class SmokeRequest
    {
        public string ProfileName { get; set; }
        public string PythonPath { get; set; }
        public string CorePath { get; set; }
        public string ProbePath { get; set; }
        public string SentinelPath { get; set; }
    }

    // WB08_RECEIPT_BEGIN STAGES
    public enum BootstrapOperationStage
    {
        NotStarted = 0,
        CreateProfile = 1,
        ResolveProfileDirectory = 2,
        GrantRuntime = 3,
        GrantCore = 4,
        GrantProbe = 5,
        SelfCheck = 6,
        DenyProbe = 7,
        Completed = 8
    }

    public enum BootstrapCleanupStage
    {
        NotStarted = 0,
        RestoreAcl = 1,
        DeleteProfile = 2,
        CheckProfile = 3,
        ChecksFinished = 4
    }
    // WB08_RECEIPT_END STAGES
    // WB08_RECEIPT_BEGIN RESULT_SERIALIZABLE
    [Serializable]
    // WB08_RECEIPT_END RESULT_SERIALIZABLE
    public sealed class SmokeResult
    {
        public string ProfileName { get; set; }
        public int SelfCheckExitCode { get; set; }
        public string SelfCheckJson { get; set; }
        public string SelfCheckStderr { get; set; }
        public int DenyProbeExitCode { get; set; }
        public string DenyProbeStderr { get; set; }
        public bool DenyProbeDenied { get; set; }
        public int CapabilitiesGranted { get; set; }
        public bool ProfileDeleted { get; set; }
        public bool AclRestored { get; set; }
        // WB08_RECEIPT_BEGIN RESULT_FIELDS
        public bool SelfCheckAttempted { get; set; }
        public bool SelfCheckReturned { get; set; }
        public bool DenyProbeAttempted { get; set; }
        public bool DenyProbeReturned { get; set; }
        public BootstrapOperationStage OperationStage { get; set; }
        public BootstrapCleanupStage CleanupStage { get; set; }
        // WB08_RECEIPT_END RESULT_FIELDS
    }

    internal sealed class ProcessResult
    {
        public int ExitCode { get; set; }
        public string Stdout { get; set; }
        public string Stderr { get; set; }
    }

    internal sealed class AclSnapshot
    {
        internal AclSnapshot(string path, bool isDirectory, string originalAccessSddl)
        {
            Path = path;
            IsDirectory = isDirectory;
            OriginalAccessSddl = originalAccessSddl;
        }

        internal string Path { get; private set; }
        internal bool IsDirectory { get; private set; }
        internal string OriginalAccessSddl { get; private set; }
    }

    internal sealed class AclLease : IDisposable
    {
        private readonly List<AclSnapshot> snapshots;
        private bool restored;

        internal AclLease(List<AclSnapshot> snapshots)
        {
            this.snapshots = snapshots;
        }

        public void Dispose()
        {
            if (restored)
            {
                return;
            }

            List<Exception> failures = new List<Exception>();
            for (int index = snapshots.Count - 1; index >= 0; index -= 1)
            {
                AclSnapshot snapshot = snapshots[index];
                try
                {
                    FileSystemSecurity security = snapshot.IsDirectory
                        ? (FileSystemSecurity)new DirectorySecurity()
                        : new FileSecurity();
                    security.SetSecurityDescriptorSddlForm(
                        snapshot.OriginalAccessSddl,
                        AccessControlSections.Access);
                    if (snapshot.IsDirectory)
                    {
                        Directory.SetAccessControl(snapshot.Path, (DirectorySecurity)security);
                    }
                    else
                    {
                        File.SetAccessControl(snapshot.Path, (FileSecurity)security);
                    }
                }
                catch (Exception error)
                {
                    failures.Add(error);
                }
            }

            restored = failures.Count == 0;
            if (failures.Count > 0)
            {
                throw new AggregateException("Could not restore every ACL snapshot.", failures);
            }
        }

        internal bool IsRestored()
        {
            if (!restored)
            {
                return false;
            }

            foreach (AclSnapshot snapshot in snapshots)
            {
                FileSystemSecurity security = snapshot.IsDirectory
                    ? (FileSystemSecurity)Directory.GetAccessControl(snapshot.Path, AccessControlSections.Access)
                    : File.GetAccessControl(snapshot.Path, AccessControlSections.Access);
                string currentSddl = security.GetSecurityDescriptorSddlForm(AccessControlSections.Access);
                if (!SameAccess(currentSddl, snapshot.OriginalAccessSddl))
                {
                    return false;
                }
            }
            return true;
        }

        // A SetSecurityDescriptorSddlForm round trip re-enumerates explicit ACEs in a
        // different order once a DACL carries many entries, so comparing the serialized
        // string reports a false negative for an ACL that is in fact back to its
        // original contents. Compare the owner/group/flags prefix exactly and the ACEs
        // as an order-insensitive multiset: with allow-only DACLs the order is not
        // access-significant, and the temporary grant is still required to be gone.
        private static bool SameAccess(string currentSddl, string originalSddl)
        {
            if (String.Equals(currentSddl, originalSddl, StringComparison.Ordinal))
            {
                return true;
            }

            return String.Equals(PrefixOf(currentSddl), PrefixOf(originalSddl), StringComparison.Ordinal)
                && String.Equals(SignatureOf(currentSddl), SignatureOf(originalSddl), StringComparison.Ordinal);
        }

        private static string PrefixOf(string sddl)
        {
            int index = sddl.IndexOf('(');
            return index < 0 ? sddl : sddl.Substring(0, index);
        }

        private static string SignatureOf(string sddl)
        {
            List<string> tokens = new List<string>();
            foreach (Match match in Regex.Matches(sddl, @"\([^)]*\)"))
            {
                tokens.Add(match.Value);
            }
            tokens.Sort(StringComparer.Ordinal);
            return String.Join(String.Empty, tokens.ToArray());
        }
    }

    public static class AppContainerHarness
    {
        private const int ErrorInsufficientBuffer = 122;
        private const uint ExtendedStartupInfoPresent = 0x00080000;
        private const uint CREATE_UNICODE_ENVIRONMENT = 0x00000400;
        private const uint CreateNoWindow = 0x08000000;
        private const uint StartfUseStdHandles = 0x00000100;
        private const uint HandleFlagInherit = 0x00000001;
        private const uint WaitObject0 = 0x00000000;
        private const uint WaitTimeout = 0x00000102;
        private static readonly IntPtr ProcThreadAttributeSecurityCapabilities = new IntPtr(0x00020009);
        private static readonly IntPtr PROC_THREAD_ATTRIBUTE_HANDLE_LIST = new IntPtr(0x00020002);

        [StructLayout(LayoutKind.Sequential)]
        private struct SECURITY_ATTRIBUTES
        {
            public int nLength;
            public IntPtr lpSecurityDescriptor;
            [MarshalAs(UnmanagedType.Bool)]
            public bool bInheritHandle;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct STARTUPINFO
        {
            public int cb;
            public string lpReserved;
            public string lpDesktop;
            public string lpTitle;
            public int dwX;
            public int dwY;
            public int dwXSize;
            public int dwYSize;
            public int dwXCountChars;
            public int dwYCountChars;
            public int dwFillAttribute;
            public uint dwFlags;
            public short wShowWindow;
            public short cbReserved2;
            public IntPtr lpReserved2;
            public IntPtr hStdInput;
            public IntPtr hStdOutput;
            public IntPtr hStdError;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct STARTUPINFOEX
        {
            public STARTUPINFO StartupInfo;
            public IntPtr lpAttributeList;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct PROCESS_INFORMATION
        {
            public IntPtr hProcess;
            public IntPtr hThread;
            public uint dwProcessId;
            public uint dwThreadId;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct SECURITY_CAPABILITIES
        {
            public IntPtr AppContainerSid;
            public IntPtr Capabilities;
            public int CapabilityCount;
            public int Reserved;
        }

        [DllImport("userenv.dll", CharSet = CharSet.Unicode)]
        private static extern int CreateAppContainerProfile(
            string pszAppContainerName,
            string pszDisplayName,
            string pszDescription,
            IntPtr pCapabilities,
            int dwCapabilityCount,
            out IntPtr ppSidAppContainerSid);

        [DllImport("userenv.dll", CharSet = CharSet.Unicode)]
        private static extern int DeleteAppContainerProfile(string pszAppContainerName);

        [DllImport("userenv.dll", CharSet = CharSet.Unicode)]
        private static extern int DeriveAppContainerSidFromAppContainerName(
            string pszAppContainerName,
            out IntPtr ppsidAppContainerSid);

        [DllImport("userenv.dll", CharSet = CharSet.Unicode)]
        private static extern int GetAppContainerFolderPath(
            string pszAppContainerSid,
            out IntPtr ppszPath);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern IntPtr FreeSid(IntPtr pSid);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool InitializeProcThreadAttributeList(
            IntPtr lpAttributeList,
            int dwAttributeCount,
            int dwFlags,
            ref IntPtr lpSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool UpdateProcThreadAttribute(
            IntPtr lpAttributeList,
            uint dwFlags,
            IntPtr attribute,
            IntPtr lpValue,
            IntPtr cbSize,
            IntPtr lpPreviousValue,
            IntPtr lpReturnSize);

        [DllImport("kernel32.dll")]
        private static extern void DeleteProcThreadAttributeList(IntPtr lpAttributeList);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CreateProcessW(
            string lpApplicationName,
            StringBuilder lpCommandLine,
            IntPtr lpProcessAttributes,
            IntPtr lpThreadAttributes,
            [MarshalAs(UnmanagedType.Bool)] bool bInheritHandles,
            uint dwCreationFlags,
            IntPtr lpEnvironment,
            string lpCurrentDirectory,
            ref STARTUPINFOEX lpStartupInfo,
            out PROCESS_INFORMATION lpProcessInformation);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CreatePipe(
            out IntPtr hReadPipe,
            out IntPtr hWritePipe,
            ref SECURITY_ATTRIBUTES lpPipeAttributes,
            uint nSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetHandleInformation(IntPtr hObject, uint dwMask, uint dwFlags);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern uint WaitForSingleObject(IntPtr hHandle, uint dwMilliseconds);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool GetExitCodeProcess(IntPtr hProcess, out uint lpExitCode);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool TerminateProcess(IntPtr hProcess, uint uExitCode);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CloseHandle(IntPtr hObject);

        private static SecurityIdentifier CreateUniqueProfile(string profileName)
        {
            IntPtr nativeSid = IntPtr.Zero;
            int result = CreateAppContainerProfile(
                profileName,
                "T01.1 Python verification",
                "Disposable zero-capability verification profile",
                IntPtr.Zero,
                0,
                out nativeSid);
            if (result < 0)
            {
                Marshal.ThrowExceptionForHR(result);
            }
            if (nativeSid == IntPtr.Zero)
            {
                throw new InvalidOperationException("AppContainer profile returned no package SID.");
            }

            try
            {
                return new SecurityIdentifier(nativeSid);
            }
            finally
            {
                FreeSid(nativeSid);
            }
        }

        private static void DeleteProfile(string profileName)
        {
            int result = DeleteAppContainerProfile(profileName);
            if (result < 0)
            {
                Marshal.ThrowExceptionForHR(result);
            }
        }

        private static string GetProfileDirectory(SecurityIdentifier packageSid)
        {
            IntPtr nativePath = IntPtr.Zero;
            int result = GetAppContainerFolderPath(packageSid.Value, out nativePath);
            if (result < 0)
            {
                Marshal.ThrowExceptionForHR(result);
            }
            if (nativePath == IntPtr.Zero)
            {
                throw new InvalidOperationException("AppContainer profile returned no storage path.");
            }

            try
            {
                string profileDirectory = Marshal.PtrToStringUni(nativePath);
                if (String.IsNullOrWhiteSpace(profileDirectory))
                {
                    throw new InvalidOperationException("AppContainer profile returned an empty storage path.");
                }
                profileDirectory = Path.GetFullPath(profileDirectory);
                if (!Directory.Exists(profileDirectory))
                {
                    throw new DirectoryNotFoundException("AppContainer profile storage does not exist: " + profileDirectory);
                }
                Directory.CreateDirectory(Path.Combine(profileDirectory, "Temp"));
                return profileDirectory;
            }
            finally
            {
                Marshal.FreeCoTaskMem(nativePath);
            }
        }

        private static AclLease GrantReadExecute(string path, SecurityIdentifier packageSid)
        {
            return GrantAccess(path, packageSid, FileSystemRights.ReadAndExecute | FileSystemRights.Synchronize);
        }

        private static AclLease GrantAccess(
            string path,
            SecurityIdentifier packageSid,
            FileSystemRights rights)
        {
            bool isDirectory = Directory.Exists(path);
            if (!isDirectory && !File.Exists(path))
            {
                throw new FileNotFoundException("ACL target is missing.", path);
            }

            List<string> targets = new List<string>();
            targets.Add(path);
            if (isDirectory)
            {
                foreach (string directory in Directory.GetDirectories(path, "*", SearchOption.AllDirectories))
                {
                    targets.Add(directory);
                }
                foreach (string file in Directory.GetFiles(path, "*", SearchOption.AllDirectories))
                {
                    targets.Add(file);
                }
            }
            targets.Sort(StringComparer.Ordinal);

            List<AclSnapshot> snapshots = new List<AclSnapshot>();
            foreach (string target in targets)
            {
                bool targetIsDirectory = Directory.Exists(target);
                if ((File.GetAttributes(target) & FileAttributes.ReparsePoint) != 0)
                {
                    throw new InvalidOperationException("ACL target tree contains a reparse point: " + target);
                }
                FileSystemSecurity original = targetIsDirectory
                    ? (FileSystemSecurity)Directory.GetAccessControl(target, AccessControlSections.Access)
                    : File.GetAccessControl(target, AccessControlSections.Access);
                snapshots.Add(new AclSnapshot(
                    target,
                    targetIsDirectory,
                    original.GetSecurityDescriptorSddlForm(AccessControlSections.Access)));
            }

            AclLease lease = new AclLease(snapshots);
            try
            {
                foreach (AclSnapshot snapshot in snapshots)
                {
                    FileSystemSecurity security = snapshot.IsDirectory
                        ? (FileSystemSecurity)Directory.GetAccessControl(snapshot.Path, AccessControlSections.Access)
                        : File.GetAccessControl(snapshot.Path, AccessControlSections.Access);
                    InheritanceFlags inheritance = snapshot.IsDirectory
                        ? InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit
                        : InheritanceFlags.None;
                    FileSystemAccessRule rule = new FileSystemAccessRule(
                        packageSid,
                        rights,
                        inheritance,
                        PropagationFlags.None,
                        AccessControlType.Allow);
                    security.AddAccessRule(rule);
                    if (snapshot.IsDirectory)
                    {
                        Directory.SetAccessControl(snapshot.Path, (DirectorySecurity)security);
                    }
                    else
                    {
                        File.SetAccessControl(snapshot.Path, (FileSecurity)security);
                    }
                }
                return lease;
            }
            catch
            {
                lease.Dispose();
                throw;
            }
        }

        private static ProcessResult LaunchAppContainer(
            string executable,
            string[] arguments,
            string workingDirectory,
            SecurityIdentifier packageSid)
        {
            IntPtr stdinRead = IntPtr.Zero;
            IntPtr stdinWrite = IntPtr.Zero;
            IntPtr stdoutRead = IntPtr.Zero;
            IntPtr stdoutWrite = IntPtr.Zero;
            IntPtr stderrRead = IntPtr.Zero;
            IntPtr stderrWrite = IntPtr.Zero;
            IntPtr attributeList = IntPtr.Zero;
            IntPtr handleList = IntPtr.Zero;
            IntPtr sidBuffer = IntPtr.Zero;
            IntPtr capabilitiesBuffer = IntPtr.Zero;
            IntPtr environmentBlock = IntPtr.Zero;
            PROCESS_INFORMATION processInformation = new PROCESS_INFORMATION();

            try
            {
                SECURITY_ATTRIBUTES attributes = new SECURITY_ATTRIBUTES();
                attributes.nLength = Marshal.SizeOf(typeof(SECURITY_ATTRIBUTES));
                attributes.bInheritHandle = true;

                CreatePipeOrThrow(out stdinRead, out stdinWrite, ref attributes);
                CreatePipeOrThrow(out stdoutRead, out stdoutWrite, ref attributes);
                CreatePipeOrThrow(out stderrRead, out stderrWrite, ref attributes);
                ClearInheritanceOrThrow(stdinWrite);
                ClearInheritanceOrThrow(stdoutRead);
                ClearInheritanceOrThrow(stderrRead);

                IntPtr attributeListSize = IntPtr.Zero;
                bool firstPass = InitializeProcThreadAttributeList(IntPtr.Zero, 2, 0, ref attributeListSize);
                int firstPassError = Marshal.GetLastWin32Error();
                if (firstPass || firstPassError != ErrorInsufficientBuffer)
                {
                    throw new Win32Exception(firstPassError, "Could not size the process attribute list.");
                }

                attributeList = Marshal.AllocHGlobal(attributeListSize);
                if (!InitializeProcThreadAttributeList(attributeList, 2, 0, ref attributeListSize))
                {
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "Could not initialize the process attribute list.");
                }

                byte[] sidBytes = new byte[packageSid.BinaryLength];
                packageSid.GetBinaryForm(sidBytes, 0);
                sidBuffer = Marshal.AllocHGlobal(sidBytes.Length);
                Marshal.Copy(sidBytes, 0, sidBuffer, sidBytes.Length);

                SECURITY_CAPABILITIES securityCapabilities = new SECURITY_CAPABILITIES();
                securityCapabilities.AppContainerSid = sidBuffer;
                securityCapabilities.Capabilities = IntPtr.Zero;
                securityCapabilities.CapabilityCount = 0;
                securityCapabilities.Reserved = 0;
                capabilitiesBuffer = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(SECURITY_CAPABILITIES)));
                Marshal.StructureToPtr(securityCapabilities, capabilitiesBuffer, false);
                if (!UpdateProcThreadAttribute(
                    attributeList,
                    0,
                    ProcThreadAttributeSecurityCapabilities,
                    capabilitiesBuffer,
                    new IntPtr(Marshal.SizeOf(typeof(SECURITY_CAPABILITIES))),
                    IntPtr.Zero,
                    IntPtr.Zero))
                {
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "Could not apply AppContainer security capabilities.");
                }

                handleList = Marshal.AllocHGlobal(IntPtr.Size * 3);
                Marshal.WriteIntPtr(handleList, 0, stdinRead);
                Marshal.WriteIntPtr(handleList, IntPtr.Size, stdoutWrite);
                Marshal.WriteIntPtr(handleList, IntPtr.Size * 2, stderrWrite);
                if (!UpdateProcThreadAttribute(
                    attributeList,
                    0,
                    PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
                    handleList,
                    new IntPtr(IntPtr.Size * 3),
                    IntPtr.Zero,
                    IntPtr.Zero))
                {
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "Could not restrict inherited process handles.");
                }

                STARTUPINFOEX startup = new STARTUPINFOEX();
                startup.StartupInfo.cb = Marshal.SizeOf(typeof(STARTUPINFOEX));
                startup.StartupInfo.dwFlags = StartfUseStdHandles;
                startup.StartupInfo.hStdInput = stdinRead;
                startup.StartupInfo.hStdOutput = stdoutWrite;
                startup.StartupInfo.hStdError = stderrWrite;
                startup.lpAttributeList = attributeList;

                environmentBlock = BuildEnvironmentBlock(workingDirectory);
                StringBuilder commandLine = new StringBuilder();
                commandLine.Append(QuoteArgument(executable));
                foreach (string argument in arguments)
                {
                    commandLine.Append(' ');
                    commandLine.Append(QuoteArgument(argument));
                }

                bool created = CreateProcessW(
                    executable,
                    commandLine,
                    IntPtr.Zero,
                    IntPtr.Zero,
                    true,
                    ExtendedStartupInfoPresent | CREATE_UNICODE_ENVIRONMENT | CreateNoWindow,
                    environmentBlock,
                    workingDirectory,
                    ref startup,
                    out processInformation);
                if (!created)
                {
                    int nativeErrorCode = Marshal.GetLastWin32Error();
                    string nativeErrorMessage = new Win32Exception(nativeErrorCode).Message;
                    throw new Win32Exception(
                        nativeErrorCode,
                        "Could not launch the AppContainer process [win32="
                            + nativeErrorCode
                            + "]: "
                            + nativeErrorMessage);
                }

                CloseNativeHandle(ref stdinRead);
                CloseNativeHandle(ref stdoutWrite);
                CloseNativeHandle(ref stderrWrite);
                CloseNativeHandle(ref stdinWrite);

                uint waitResult = WaitForSingleObject(processInformation.hProcess, 30000);
                if (waitResult == WaitTimeout)
                {
                    TerminateProcess(processInformation.hProcess, 124);
                    WaitForSingleObject(processInformation.hProcess, 5000);
                    throw new TimeoutException("AppContainer process exceeded the fixed 30 second verification timeout.");
                }
                if (waitResult != WaitObject0)
                {
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "Could not wait for the AppContainer process.");
                }

                uint exitCode;
                if (!GetExitCodeProcess(processInformation.hProcess, out exitCode))
                {
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "Could not read the AppContainer exit code.");
                }

                IntPtr ownedStdoutRead = stdoutRead;
                stdoutRead = IntPtr.Zero;
                IntPtr ownedStderrRead = stderrRead;
                stderrRead = IntPtr.Zero;
                return new ProcessResult
                {
                    ExitCode = unchecked((int)exitCode),
                    Stdout = ReadPipe(ownedStdoutRead),
                    Stderr = ReadPipe(ownedStderrRead)
                };
            }
            finally
            {
                CloseNativeHandle(ref stdinRead);
                CloseNativeHandle(ref stdinWrite);
                CloseNativeHandle(ref stdoutRead);
                CloseNativeHandle(ref stdoutWrite);
                CloseNativeHandle(ref stderrRead);
                CloseNativeHandle(ref stderrWrite);
                CloseNativeHandle(ref processInformation.hThread);
                CloseNativeHandle(ref processInformation.hProcess);
                if (attributeList != IntPtr.Zero)
                {
                    DeleteProcThreadAttributeList(attributeList);
                    Marshal.FreeHGlobal(attributeList);
                }
                if (handleList != IntPtr.Zero)
                {
                    Marshal.FreeHGlobal(handleList);
                }
                if (capabilitiesBuffer != IntPtr.Zero)
                {
                    Marshal.DestroyStructure(capabilitiesBuffer, typeof(SECURITY_CAPABILITIES));
                    Marshal.FreeHGlobal(capabilitiesBuffer);
                }
                if (sidBuffer != IntPtr.Zero)
                {
                    Marshal.FreeHGlobal(sidBuffer);
                }
                if (environmentBlock != IntPtr.Zero)
                {
                    Marshal.FreeHGlobal(environmentBlock);
                }
            }
        }

        private static bool ProfileStillExists(string profileName)
        {
            IntPtr nativeSid = IntPtr.Zero;
            int result = DeriveAppContainerSidFromAppContainerName(profileName, out nativeSid);
            if (result < 0)
            {
                Marshal.ThrowExceptionForHR(result);
            }

            try
            {
                SecurityIdentifier sid = new SecurityIdentifier(nativeSid);
                string keyPath = @"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppContainer\Mappings\" + sid.Value;
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(keyPath, false))
                {
                    return key != null;
                }
            }
            finally
            {
                if (nativeSid != IntPtr.Zero)
                {
                    FreeSid(nativeSid);
                }
            }
        }

        // WB08_RECEIPT_BEGIN ATTACH
        private static Exception WithBootstrapReceipt(Exception failure, SmokeResult result, Exception operationFailure)
        {
            failure.Data["WB08BootstrapResult"] = result;
            failure.Data["WB08BootstrapOperationFailure"] = operationFailure;
            return failure;
        }
        // WB08_RECEIPT_END ATTACH
        public static SmokeResult Run(SmokeRequest request)
        {
            ValidateRequest(request);
            SmokeResult result = new SmokeResult
            {
                ProfileName = request.ProfileName,
                CapabilitiesGranted = 0,
                ProfileDeleted = false,
                AclRestored = false
            };
            List<AclLease> leases = new List<AclLease>();
            bool profileCreated = false;
            Exception operationFailure = null;
            List<Exception> cleanupFailures = new List<Exception>();

            try
            {
                result.OperationStage = BootstrapOperationStage.CreateProfile; // WB08_RECEIPT
                SecurityIdentifier packageSid = CreateUniqueProfile(request.ProfileName);
                profileCreated = true;
                result.OperationStage = BootstrapOperationStage.ResolveProfileDirectory; // WB08_RECEIPT
                string profileDirectory = GetProfileDirectory(packageSid);
                result.OperationStage = BootstrapOperationStage.GrantRuntime; // WB08_RECEIPT
                leases.Add(GrantReadExecute(Path.GetDirectoryName(request.PythonPath), packageSid));
                result.OperationStage = BootstrapOperationStage.GrantCore; // WB08_RECEIPT
                leases.Add(GrantReadExecute(request.CorePath, packageSid));
                result.OperationStage = BootstrapOperationStage.GrantProbe; // WB08_RECEIPT
                leases.Add(GrantReadExecute(request.ProbePath, packageSid));

                result.OperationStage = BootstrapOperationStage.SelfCheck; // WB08_RECEIPT
                result.SelfCheckAttempted = true; // WB08_RECEIPT
                ProcessResult selfCheck = LaunchAppContainer(
                    request.PythonPath,
                    new[] { request.CorePath, "--self-check" },
                    profileDirectory,
                    packageSid);
                result.SelfCheckReturned = true; // WB08_RECEIPT
                result.SelfCheckExitCode = selfCheck.ExitCode;
                result.SelfCheckJson = selfCheck.Stdout.Trim();
                result.SelfCheckStderr = selfCheck.Stderr;

                result.OperationStage = BootstrapOperationStage.DenyProbe; // WB08_RECEIPT
                result.DenyProbeAttempted = true; // WB08_RECEIPT
                ProcessResult denyProbe = LaunchAppContainer(
                    request.PythonPath,
                    new[] { request.ProbePath, request.SentinelPath },
                    profileDirectory,
                    packageSid);
                result.DenyProbeReturned = true; // WB08_RECEIPT
                result.DenyProbeExitCode = denyProbe.ExitCode;
                result.DenyProbeStderr = denyProbe.Stderr;
                result.DenyProbeDenied = denyProbe.ExitCode == 13;
                result.OperationStage = BootstrapOperationStage.Completed; // WB08_RECEIPT
            }
            catch (Exception error)
            {
                operationFailure = error;
            }
            finally
            {
                result.CleanupStage = BootstrapCleanupStage.RestoreAcl; // WB08_RECEIPT
                bool aclRestored = true;
                for (int index = leases.Count - 1; index >= 0; index -= 1)
                {
                    try
                    {
                        leases[index].Dispose();
                        aclRestored = aclRestored && leases[index].IsRestored();
                    }
                    catch (Exception cleanupError)
                    {
                        aclRestored = false;
                        cleanupFailures.Add(cleanupError);
                    }
                }
                result.AclRestored = aclRestored;

                if (profileCreated)
                {
                    result.CleanupStage = BootstrapCleanupStage.DeleteProfile; // WB08_RECEIPT
                    try
                    {
                        DeleteProfile(request.ProfileName);
                    }
                    catch (Exception cleanupError)
                    {
                        cleanupFailures.Add(cleanupError);
                    }
                }

                result.CleanupStage = BootstrapCleanupStage.CheckProfile; // WB08_RECEIPT
                try
                {
                    result.ProfileDeleted = !ProfileStillExists(request.ProfileName);
                }
                catch (Exception cleanupError)
                {
                    result.ProfileDeleted = false;
                    cleanupFailures.Add(cleanupError);
                }
                result.CleanupStage = BootstrapCleanupStage.ChecksFinished; // WB08_RECEIPT
            }

            if (cleanupFailures.Count > 0)
            {
                throw WithBootstrapReceipt(new AggregateException("AppContainer cleanup verification failed.", cleanupFailures), result, operationFailure);
            }
            if (!result.AclRestored || !result.ProfileDeleted)
            {
                throw WithBootstrapReceipt(new InvalidOperationException("AppContainer cleanup did not restore every boundary."), result, operationFailure);
            }
            if (operationFailure != null)
            {
                throw WithBootstrapReceipt(new InvalidOperationException(
                    "AppContainer verification failed: " + operationFailure.GetBaseException().Message,
                    operationFailure), result, operationFailure);
            }
            return result;
        }

        private static void ValidateRequest(SmokeRequest request)
        {
            if (request == null)
            {
                throw new ArgumentNullException("request");
            }
            if (!Regex.IsMatch(request.ProfileName ?? String.Empty, @"^T011-[a-f0-9]{32}$"))
            {
                throw new ArgumentException("Profile name is not a generated T01.1 moniker.");
            }

            RequireAbsoluteFile(request.PythonPath, "PythonPath");
            RequireAbsoluteFile(request.CorePath, "CorePath");
            RequireAbsoluteFile(request.ProbePath, "ProbePath");
            RequireAbsoluteFile(request.SentinelPath, "SentinelPath");
        }

        private static void RequireAbsoluteFile(string path, string name)
        {
            if (String.IsNullOrWhiteSpace(path) || !Path.IsPathRooted(path) || !File.Exists(path))
            {
                throw new ArgumentException(name + " must be an existing absolute file.");
            }
            if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
            {
                throw new ArgumentException(name + " cannot be a reparse point.");
            }
        }

        private static void RequireAbsoluteDirectory(string path, string name)
        {
            if (String.IsNullOrWhiteSpace(path) || !Path.IsPathRooted(path) || !Directory.Exists(path))
            {
                throw new ArgumentException(name + " must be an existing absolute directory.");
            }
            if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
            {
                throw new ArgumentException(name + " cannot be a reparse point.");
            }
        }

        private static void CreatePipeOrThrow(
            out IntPtr readHandle,
            out IntPtr writeHandle,
            ref SECURITY_ATTRIBUTES attributes)
        {
            if (!CreatePipe(out readHandle, out writeHandle, ref attributes, 0))
            {
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Could not create a standard I/O pipe.");
            }
        }

        private static void ClearInheritanceOrThrow(IntPtr handle)
        {
            if (!SetHandleInformation(handle, HandleFlagInherit, 0))
            {
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Could not clear pipe handle inheritance.");
            }
        }

        private static IntPtr BuildEnvironmentBlock(string profileDirectory)
        {
            string systemRoot = Environment.GetEnvironmentVariable("SystemRoot");
            if (String.IsNullOrWhiteSpace(systemRoot))
            {
                throw new InvalidOperationException("SystemRoot is unavailable for the fixed child environment.");
            }
            string tempDirectory = Path.Combine(profileDirectory, "Temp");

            SortedDictionary<string, string> values = new SortedDictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                { "LOCALAPPDATA", profileDirectory },
                { "PYTHONNOUSERSITE", "1" },
                { "SystemRoot", systemRoot },
                { "TEMP", tempDirectory },
                { "TMP", tempDirectory }
            };
            StringBuilder block = new StringBuilder();
            foreach (KeyValuePair<string, string> pair in values)
            {
                block.Append(pair.Key);
                block.Append('=');
                block.Append(pair.Value);
                block.Append('\0');
            }
            block.Append('\0');
            return Marshal.StringToHGlobalUni(block.ToString());
        }

        private static string QuoteArgument(string value)
        {
            if (value == null)
            {
                throw new ArgumentNullException("value");
            }
            if (value.Length > 0 && value.IndexOfAny(new[] { ' ', '\t', '\n', '\v', '"' }) < 0)
            {
                return value;
            }

            StringBuilder quoted = new StringBuilder();
            quoted.Append('"');
            int backslashes = 0;
            foreach (char character in value)
            {
                if (character == '\\')
                {
                    backslashes += 1;
                    continue;
                }
                if (character == '"')
                {
                    quoted.Append('\\', backslashes * 2 + 1);
                    quoted.Append('"');
                    backslashes = 0;
                    continue;
                }
                quoted.Append('\\', backslashes);
                backslashes = 0;
                quoted.Append(character);
            }
            quoted.Append('\\', backslashes * 2);
            quoted.Append('"');
            return quoted.ToString();
        }

        private static string ReadPipe(IntPtr handle)
        {
            using (SafeFileHandle safeHandle = new SafeFileHandle(handle, true))
            using (FileStream stream = new FileStream(safeHandle, FileAccess.Read))
            using (StreamReader reader = new StreamReader(stream, Encoding.UTF8, true, 4096))
            {
                return reader.ReadToEnd();
            }
        }

        private static void CloseNativeHandle(ref IntPtr handle)
        {
            if (handle != IntPtr.Zero)
            {
                CloseHandle(handle);
                handle = IntPtr.Zero;
            }
        }
    }
}
