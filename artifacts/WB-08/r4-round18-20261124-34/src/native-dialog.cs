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
        private const uint WmClose = 0x0010;
        private const uint WmSetText = 0x000C;
        private const uint WmGetText = 0x000D;
        private const uint WmKeyDown = 0x0100;
        private const uint WmKeyUp = 0x0101;
        private const int VkReturn = 0x0D;
        private const uint BmClick = 0x00F5;
        private const uint MessageFlags = 0x0023; // BLOCK | ABORTIFHUNG | ERRORONEXIT
        private const uint MessageTimeoutMs = 500;
        private const int GwlStyle = -16;
        private const int EsPassword = 0x0020;
        private const int EsReadOnly = 0x0800;
        private const int WsChild = 0x40000000;
        private const int IdOk = 1;
        private const int IdCancel = 2;
        private const int FolderEditId = 1152;
        private const int FileEditId = 1148;
        private const int BreadcrumbId = 1001;
        private const int AddressBandId = 41477;
        private const string DialogClass = "#32770";

        private delegate bool EnumWindowsCallback(IntPtr handle, IntPtr data);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool EnumWindows(EnumWindowsCallback callback, IntPtr data);

        [DllImport("user32.dll")]
        private static extern bool EnumChildWindows(IntPtr parent, EnumWindowsCallback callback, IntPtr data);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr handle);

        [DllImport("user32.dll")]
        private static extern bool IsWindow(IntPtr handle);

        [DllImport("user32.dll")]
        private static extern bool IsWindowEnabled(IntPtr handle);

        [DllImport("user32.dll")]
        private static extern int GetDlgCtrlID(IntPtr handle);

        [DllImport("user32.dll")]
        private static extern IntPtr GetParent(IntPtr handle);

        [DllImport("user32.dll")]
        private static extern bool IsChild(IntPtr parent, IntPtr child);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
        private static extern int GetClassNameW(IntPtr handle, StringBuilder result, int capacity);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
        private static extern int GetWindowTextW(IntPtr handle, StringBuilder result, int capacity);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
        private static extern bool PostMessageW(IntPtr handle, uint message, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
        private static extern int GetWindowLongW(IntPtr handle, int index);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageTimeoutW")]
        private static extern IntPtr SendText(IntPtr handle, uint message, IntPtr wParam, string text,
            uint flags, uint timeoutMs, out UIntPtr result);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageTimeoutW")]
        private static extern IntPtr ReceiveText(IntPtr handle, uint message, IntPtr wParam, StringBuilder text,
            uint flags, uint timeoutMs, out UIntPtr result);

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

        private static bool IsOwnedPublicationModal(int productPid, IntPtr mainHandle, IntPtr dialog)
        {
            var dialogs = FindOwnedMessageDialogs(productPid, mainHandle);
            if (dialogs.Length != 1 || dialogs[0] != dialog || !IsWindowEnabled(dialog) || IsWindowEnabled(mainHandle))
                return false;
            bool password = false;
            EnumChildWindows(dialog, delegate(IntPtr child, IntPtr data) {
                password = HasClass(child, "Edit") && (GetWindowLongW(child, GwlStyle) & EsPassword) != 0;
                return !password;
            }, IntPtr.Zero);
            return !password;
        }

        public static bool IsOwnedPublicationButton(int productPid, IntPtr mainHandle, IntPtr dialog, IntPtr button, string caption)
        {
            uint pid;
            if (!IsOwnedPublicationModal(productPid, mainHandle, dialog) || !IsChild(dialog, button) ||
                GetWindowThreadProcessId(button, out pid) == 0 || pid != (uint)productPid ||
                !HasClass(button, "Button") || GetDlgCtrlID(button) != 0 || !IsWindowVisible(button) || !IsWindowEnabled(button) ||
                String.IsNullOrEmpty(caption))
                return false;
            var text = new StringBuilder(64);
            UIntPtr length;
            return ReceiveText(button, WmGetText, new IntPtr(text.Capacity), text, MessageFlags, MessageTimeoutMs, out length)
                != IntPtr.Zero && length.ToUInt64() == (ulong)caption.Length && String.Equals(text.ToString(), caption, StringComparison.Ordinal);
        }

        public static void PostOwnedPublicationConfirmation(int productPid, IntPtr mainHandle, IntPtr dialog, IntPtr button, string caption)
        {
            if ((caption != "确定" && caption != "OK") || !IsOwnedPublicationButton(productPid, mainHandle, dialog, button, caption))
                throw new InvalidOperationException("R18_PUBLISH_DIALOG_DRIFT");
            if (!PostMessageW(button, BmClick, IntPtr.Zero, IntPtr.Zero))
                throw new InvalidOperationException("R18_PUBLISH_DIALOG_POST_FAILED");
        }

        public static void DismissOwnedPublicationDialog(int productPid, IntPtr mainHandle, IntPtr dialog)
        {
            if (!IsOwnedPublicationModal(productPid, mainHandle, dialog) || !PostMessageW(dialog, WmClose, IntPtr.Zero, IntPtr.Zero))
                throw new InvalidOperationException("R18_PUBLISH_DIALOG_DISMISS_FAILED");
        }

        public static bool IsOwnedPublicationDialogClosed(int productPid, IntPtr mainHandle, IntPtr dialog)
        {
            uint pid;
            if (GetWindowThreadProcessId(mainHandle, out pid) == 0 || pid != (uint)productPid)
                throw new InvalidOperationException("R18_PUBLISH_DIALOG_DRIFT");
            if (IsWindow(dialog))
            {
                if (GetWindowThreadProcessId(dialog, out pid) == 0 || pid != (uint)productPid ||
                    GetWindow(dialog, GwOwner) != mainHandle || !HasClass(dialog, DialogClass))
                    throw new InvalidOperationException("R18_PUBLISH_DIALOG_DRIFT");
                return false;
            }
            return IsWindowEnabled(mainHandle) && FindOwnedMessageDialogs(productPid, mainHandle).Length == 0;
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

        public static bool IsOwnedDialogClosed(int productPid, IntPtr mainHandle, string title, IntPtr dialogHandle)
        {
            uint pid;
            if (productPid <= 0 || dialogHandle == IntPtr.Zero ||
                GetWindowThreadProcessId(mainHandle, out pid) == 0 || pid != (uint)productPid)
                throw new InvalidOperationException("R18_NATIVE_DIALOG_SCOPE");
            var visible = FindOwnedDialogs(productPid, mainHandle, title);
            if (visible.Length > 1 || (visible.Length == 1 && visible[0] != dialogHandle))
                throw new InvalidOperationException("R18_NATIVE_DIALOG_CHANGED");
            if (!IsWindow(dialogHandle))
                return visible.Length == 0;

            // A hidden picker can still be winding down. Require destruction of the original HWND.
            bool same = GetWindowThreadProcessId(dialogHandle, out pid) != 0 && pid == (uint)productPid &&
                GetWindow(dialogHandle, GwOwner) == mainHandle && HasClass(dialogHandle, DialogClass);
            if (!same && IsWindow(dialogHandle))
                throw new InvalidOperationException("R18_NATIVE_DIALOG_CHANGED");
            return false;
        }

        public static bool IsBoundProductWindow(int productPid, IntPtr handle)
        {
            uint pid;
            return productPid > 0 && GetWindowThreadProcessId(handle, out pid) != 0 && pid == (uint)productPid &&
                HasClass(handle, "Chrome_WidgetWin_1") && IsWindowVisible(handle) &&
                GetWindowThreadProcessId(handle, out pid) != 0 && pid == (uint)productPid;
        }

        private static void RequireOwnedDialog(int productPid, IntPtr mainHandle, string title, IntPtr dialogHandle)
        {
            var dialogs = FindOwnedDialogs(productPid, mainHandle, title);
            if (dialogs.Length != 1 || dialogs[0] != dialogHandle)
                throw new InvalidOperationException("R18_NATIVE_DIALOG_CHANGED");
        }

        public static PickerControl FindOwnedPickerAddress(int productPid, IntPtr mainHandle, string title, IntPtr dialogHandle)
        {
            return FindOwnedControl(productPid, mainHandle, title, dialogHandle, IsAddressBar,
                "R18_IMPORT_FOLDER_VERIFY_FAILED");
        }

        public static PickerControl FindOwnedPickerControl(int productPid, IntPtr mainHandle, string title,
            IntPtr dialogHandle, bool confirm)
        {
            return FindOwnedControl(productPid, mainHandle, title, dialogHandle,
                confirm ? (Func<IntPtr, IntPtr, int, bool>)IsConfirmButton : IsPathEdit,
                confirm ? "R18_NATIVE_CONFIRM_AMBIGUOUS" : "R18_NATIVE_PATH_EDIT_WAIT");
        }

        private static PickerControl FindOwnedControl(int productPid, IntPtr mainHandle, string title, IntPtr dialogHandle,
            Func<IntPtr, IntPtr, int, bool> isMatch, string ambiguityCode)
        {
            RequireOwnedDialog(productPid, mainHandle, title, dialogHandle);

            IntPtr match = IntPtr.Zero;
            int matchId = 0;
            bool ambiguous = false;
            EnumChildWindows(dialogHandle, delegate(IntPtr child, IntPtr data) {
                int id = GetDlgCtrlID(child);
                if (!isMatch(child, dialogHandle, id))
                    return true;
                if (match != IntPtr.Zero)
                {
                    ambiguous = true;
                    return false;
                }
                match = child;
                matchId = id;
                return true;
            }, IntPtr.Zero);
            if (ambiguous)
                throw new InvalidOperationException(ambiguityCode);
            uint pid;
            if (match == IntPtr.Zero || !IsWindowVisible(match) || !IsWindowEnabled(match) ||
                GetWindowThreadProcessId(match, out pid) == 0 || pid != (uint)productPid)
                return null;
            return new PickerControl(productPid, mainHandle, title, dialogHandle, match, matchId);
        }

        private static bool IsConfirmButton(IntPtr control, IntPtr dialog, int id)
        {
            return id == IdOk && GetParent(control) == dialog && HasClass(control, "Button");
        }

        private static bool IsAddressBar(IntPtr control, IntPtr dialog, int id)
        {
            if (id != BreadcrumbId || !HasClass(control, "ToolbarWindow32"))
                return false;
            IntPtr breadcrumb = GetParent(control);
            IntPtr progress = GetParent(breadcrumb);
            IntPtr address = GetParent(progress);
            IntPtr parent = GetParent(address);
            if (!HasClass(breadcrumb, "Breadcrumb Parent") || !HasClass(progress, "msctls_progress32") ||
                GetDlgCtrlID(address) != AddressBandId || !HasClass(address, "Address Band Root") ||
                !HasClass(parent, "ReBarWindow32"))
                return false;
            for (int depth = 0; parent != IntPtr.Zero && depth < 4; depth++, parent = GetParent(parent))
            {
                if (parent == dialog)
                    return true;
            }
            return false;
        }

        private static bool IsPathEdit(IntPtr control, IntPtr dialog, int id)
        {
            if ((id != FolderEditId && id != FileEditId) || !HasClass(control, "Edit"))
                return false;
            IntPtr parent = GetParent(control);
            if (id == FolderEditId)
                return parent == dialog;
            IntPtr host = GetParent(parent);
            return GetParent(host) == dialog && GetDlgCtrlID(parent) == FileEditId &&
                GetDlgCtrlID(host) == FileEditId && HasClass(parent, "ComboBox") && HasClass(host, "ComboBoxEx32");
        }

        private static bool HasClass(IntPtr handle, string expected)
        {
            var name = new StringBuilder(expected.Length + 2);
            return GetClassNameW(handle, name, name.Capacity) == expected.Length &&
                String.Equals(name.ToString(), expected, StringComparison.Ordinal);
        }

        public sealed class PickerControl
        {
            private readonly int productPid;
            private readonly IntPtr mainHandle;
            private readonly string title;
            private readonly IntPtr dialog;
            private readonly IntPtr control;
            public int Id { get; private set; }

            internal PickerControl(int productPid, IntPtr mainHandle, string title, IntPtr dialog, IntPtr control, int id)
            {
                this.productPid = productPid;
                this.mainHandle = mainHandle;
                this.title = title;
                this.dialog = dialog;
                this.control = control;
                Id = id;
            }

            private void Revalidate()
            {
                PickerControl current = Id == BreadcrumbId
                    ? FindOwnedPickerAddress(productPid, mainHandle, title, dialog)
                    : FindOwnedPickerControl(productPid, mainHandle, title, dialog, Id == IdOk);
                if (current == null || current.control != control || current.Id != Id)
                    throw new InvalidOperationException("R18_NATIVE_DIALOG_CHANGED");
            }

            public bool IsReadOnly()
            {
                Revalidate();
                int style = GetWindowLongW(control, GwlStyle);
                return (Id != FileEditId && Id != FolderEditId) || (style & WsChild) == 0 ||
                    (style & (EsReadOnly | EsPassword)) != 0;
            }

            public void SetPath(string value)
            {
                UIntPtr result;
                if (IsReadOnly() || SendText(control, WmSetText, IntPtr.Zero, value, MessageFlags, MessageTimeoutMs, out result)
                    == IntPtr.Zero || result == UIntPtr.Zero)
                    throw new InvalidOperationException("R18_NATIVE_PATH_SET_VALUE");
            }

            public string ReadText()
            {
                Revalidate();
                var text = new StringBuilder(32768);
                UIntPtr length;
                string fault = Id == IdOk ? "R18_NATIVE_CONFIRM_WAIT" : "R18_NATIVE_PATH_READBACK";
                if (ReceiveText(control, WmGetText, new IntPtr(text.Capacity), text, MessageFlags, MessageTimeoutMs, out length)
                    == IntPtr.Zero || length.ToUInt64() >= (ulong)(text.Capacity - 1))
                    throw new InvalidOperationException(fault);
                return text.ToString();
            }

            public void Confirm()
            {
                Revalidate();
                if (Id != IdOk || !PostMessageW(control, BmClick, IntPtr.Zero, IntPtr.Zero))
                    throw new InvalidOperationException("R18_NATIVE_CONFIRM_WAIT");
            }

            public void NavigateFolder(string expected)
            {
                // FileOpenDialog consumes Enter on its exact File name Edit as directory navigation.
                if (Id != FileEditId || !String.Equals(ReadText(), expected, StringComparison.Ordinal) ||
                    !PostMessageW(control, WmKeyDown, new IntPtr(VkReturn), new IntPtr(0x001C0001)) ||
                    !PostMessageW(control, WmKeyUp, new IntPtr(VkReturn), new IntPtr(unchecked((int)0xC01C0001))))
                    throw new InvalidOperationException("R18_IMPORT_FOLDER_NAVIGATION_FAILED");
            }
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
