using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

namespace Wb08.P2Recorder
{
    public interface IWindowMetadataApi
    {
        long[] Handles();
        int OwnerPid(long handle);
        bool Visible(long handle);
        string ClassName(long handle);
    }

    public sealed class WindowMetadataResult
    {
        public long Handle { get; private set; }
        public bool Visible { get; private set; }
        internal WindowMetadataResult(long handle, bool visible) { Handle = handle; Visible = visible; }
    }

    public sealed class WindowMetadataException : Win32Exception
    {
        public string CauseType { get; private set; }
        public int? CauseHResult { get; private set; }
        internal WindowMetadataException(string safeCode, Exception cause)
            : base(cause is Win32Exception ? ((Win32Exception)cause).NativeErrorCode : 13, safeCode)
        {
            if (cause != null) { CauseType = cause.GetType().FullName; CauseHResult = cause.HResult; }
        }
    }

    public static class WindowMetadataReader
    {
        private static WindowMetadataException Invalid(string code) { return new WindowMetadataException(code, null); }

        public static WindowMetadataResult Read(IWindowMetadataApi api, int pid)
        {
            if (api == null || pid <= 0) throw Invalid("P2_WINDOW_METADATA_ARGUMENT_INVALID");
            try
            {
                long[] handles = api.Handles();
                if (handles == null || handles.Length > 8192) throw Invalid("P2_WINDOW_METADATA_HANDLES_INVALID");
                var seen = new HashSet<long>();
                // Validate the complete enumeration before reading any window properties.
                foreach (long handle in handles)
                    if (handle <= 0 || !seen.Add(handle)) throw Invalid("P2_WINDOW_METADATA_HANDLES_INVALID");

                long selected = 0;
                foreach (long handle in handles)
                {
                    int owner = api.OwnerPid(handle);
                    if (owner <= 0) throw Invalid("P2_WINDOW_METADATA_IDENTITY_INVALID");
                    if (owner != pid) continue;
                    string className = api.ClassName(handle);
                    bool visible = api.Visible(handle);
                    int ownerAgain = api.OwnerPid(handle);
                    string classAgain = api.ClassName(handle);
                    bool visibleAgain = api.Visible(handle);
                    if (String.IsNullOrWhiteSpace(className) || String.IsNullOrWhiteSpace(classAgain) || className.Length > 255 || classAgain.Length > 255)
                        throw Invalid("P2_WINDOW_METADATA_CLASS_INVALID");
                    if (ownerAgain != owner || !String.Equals(className, classAgain, StringComparison.Ordinal) || visibleAgain != visible)
                        throw Invalid("P2_WINDOW_METADATA_IDENTITY_DRIFT");
                    if (!visible || !String.Equals(className, "Chrome_WidgetWin_1", StringComparison.Ordinal)) continue;
                    if (selected != 0) throw Invalid("P2_WINDOW_METADATA_AMBIGUOUS");
                    selected = handle;
                }
                return new WindowMetadataResult(selected, selected != 0);
            }
            catch (WindowMetadataException) { throw; }
            catch (Exception cause) { throw new WindowMetadataException("P2_WINDOW_METADATA_API_FAILED", cause); }
        }
    }

    public sealed class NativeWindowMetadataApi : IWindowMetadataApi
    {
        [return: MarshalAs(UnmanagedType.Bool)]
        private delegate bool WindowCallback(IntPtr handle, IntPtr parameter);

        [DllImport("user32.dll", ExactSpelling = true, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool EnumWindows(WindowCallback callback, IntPtr parameter);
        [DllImport("user32.dll", ExactSpelling = true, SetLastError = true)]
        private static extern uint GetWindowThreadProcessId(IntPtr handle, out uint pid);
        [DllImport("user32.dll", ExactSpelling = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool IsWindowVisible(IntPtr handle);
        [DllImport("user32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
        private static extern int GetClassNameW(IntPtr handle, StringBuilder className, int maximum);

        private static IntPtr Pointer(long handle)
        {
            if (handle <= 0 || (IntPtr.Size == 4 && handle > UInt32.MaxValue))
                throw new WindowMetadataException("P2_WINDOW_METADATA_HANDLES_INVALID", null);
            return IntPtr.Size == 4 ? new IntPtr(unchecked((int)(uint)handle)) : new IntPtr(handle);
        }

        public long[] Handles()
        {
            var handles = new List<long>();
            bool overflow = false;
            WindowCallback callback = delegate(IntPtr handle, IntPtr parameter)
            {
                if (handles.Count >= 8192) { overflow = true; return false; }
                handles.Add(IntPtr.Size == 4 ? (long)unchecked((uint)handle.ToInt32()) : handle.ToInt64());
                return true;
            };
            bool complete = EnumWindows(callback, IntPtr.Zero);
            int error = Marshal.GetLastWin32Error();
            GC.KeepAlive(callback);
            if (overflow) throw new WindowMetadataException("P2_WINDOW_METADATA_HANDLES_INVALID", null);
            if (!complete) throw new Win32Exception(error == 0 ? 13 : error);
            return handles.ToArray();
        }

        public int OwnerPid(long handle)
        {
            uint pid;
            if (GetWindowThreadProcessId(Pointer(handle), out pid) == 0)
                throw new Win32Exception(Marshal.GetLastWin32Error());
            return checked((int)pid);
        }

        public bool Visible(long handle) { return IsWindowVisible(Pointer(handle)); }

        public string ClassName(long handle)
        {
            var className = new StringBuilder(256);
            int length = GetClassNameW(Pointer(handle), className, className.Capacity);
            if (length == 0) throw new Win32Exception(Marshal.GetLastWin32Error());
            if (length >= className.Capacity - 1) throw new WindowMetadataException("P2_WINDOW_METADATA_CLASS_INVALID", null);
            return className.ToString();
        }
    }
}
