using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

namespace R18Ui
{
    public static class Native
    {
        private const uint GwOwner = 4;
        private const uint WmCommand = 0x0111;
        private const int IdCancel = 2;
        private const string DialogClass = "#32770";

        private delegate bool EnumWindowsCallback(IntPtr handle, IntPtr data);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool EnumWindows(EnumWindowsCallback callback, IntPtr data);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr handle);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
        private static extern int GetClassNameW(IntPtr handle, StringBuilder result, int capacity);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
        private static extern int GetWindowTextW(IntPtr handle, StringBuilder result, int capacity);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
        private static extern bool PostMessageW(IntPtr handle, uint message, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr handle, out uint pid);
        [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr handle, uint flag);
        [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr handle);
        [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);

        public static IntPtr[] FindOwnedDialogs(int productPid, IntPtr mainHandle, string title)
        {
            if (String.IsNullOrEmpty(title))
                throw new ArgumentException("R18_NATIVE_DIALOG_SCOPE");
            var titleBuffer = new StringBuilder(title.Length + 2);
            return FindOwnedDialogWindows(productPid, mainHandle, delegate(IntPtr handle) {
                int length = GetWindowTextW(handle, titleBuffer, titleBuffer.Capacity);
                return length == title.Length && String.Equals(titleBuffer.ToString(), title, StringComparison.Ordinal);
            });
        }

        // Electron supplies the message-box caption. The caller checks the expected prompt body.
        public static IntPtr[] FindOwnedMessageDialogs(int productPid, IntPtr mainHandle)
        {
            return FindOwnedDialogWindows(productPid, mainHandle, delegate { return true; });
        }

        public static string PostOwnedDialogCancel(int productPid, IntPtr mainHandle, string title, IntPtr dialogHandle)
        {
            if (dialogHandle == IntPtr.Zero)
                return "DIALOG_UNBOUND";
            var dialogs = FindOwnedDialogs(productPid, mainHandle, title);
            if (dialogs.Length == 0)
                return "DIALOG_ABSENT";
            if (dialogs.Length != 1 || dialogs[0] != dialogHandle)
                return "DIALOG_CHANGED";
            return PostMessageW(dialogHandle, WmCommand, new IntPtr(IdCancel), IntPtr.Zero)
                ? "CANCEL_POSTED" : "CANCEL_FAILED";
        }

        private static IntPtr[] FindOwnedDialogWindows(int productPid, IntPtr mainHandle, Predicate<IntPtr> matches)
        {
            if (productPid <= 0 || mainHandle == IntPtr.Zero)
                throw new ArgumentException("R18_NATIVE_DIALOG_SCOPE");
            uint ownerPid;
            if (GetWindowThreadProcessId(mainHandle, out ownerPid) == 0 || ownerPid != (uint)productPid)
                return new IntPtr[0];

            return FindVisibleWindows(DialogClass, delegate(IntPtr handle) {
                uint pid;
                return handle != mainHandle && GetWindowThreadProcessId(handle, out pid) != 0 &&
                    pid == (uint)productPid && GetWindow(handle, GwOwner) == mainHandle && matches(handle);
            });
        }

        public static bool HasVisibleSecretPrompt()
        {
            return FindVisibleWindows("CaseRedactorSecretPrompt", delegate { return true; }).Length != 0;
        }

        private static IntPtr[] FindVisibleWindows(string className, Predicate<IntPtr> matches)
        {
            var handles = new List<IntPtr>();
            var classBuffer = new StringBuilder(256);
            if (!EnumWindows(delegate(IntPtr handle, IntPtr data) {
                if (IsWindowVisible(handle) &&
                    GetClassNameW(handle, classBuffer, classBuffer.Capacity) == className.Length &&
                    String.Equals(classBuffer.ToString(), className, StringComparison.Ordinal) &&
                    matches(handle))
                    handles.Add(handle);
                return true;
            }, IntPtr.Zero))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "R18_NATIVE_ENUM_WINDOWS_FAILED");
            return handles.ToArray();
        }
    }
}
