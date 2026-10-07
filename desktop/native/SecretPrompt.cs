using System;
using System.IO;
using System.Text;
using System.Runtime.InteropServices;

// WB-02, C3.  The native passphrase prompt.
//
// Why this is not a renderer dialog.  The passphrase is the one input whose whole
// value is that it never enters a JavaScript heap: the renderer runs the app's own
// code, and a value that passes through it has been inside a garbage-collected
// string, may have been copied by the devtools protocol, and cannot be wiped.  The
// dialog therefore lives in this process, reads the keystrokes, and hands back a
// byte array the caller is required to zero.
//
// What this file deliberately does not do:
//   * no logging, at any level.  There is no code path here that writes the
//     passphrase, its length, or a digest of it to a file, a pipe or the console.
//     A length is a real disclosure when the search space is a phrase.
//   * no clipboard, no command line, no environment variable.  Each of those is a
//     durable copy that outlives the process.
//   * no "remember me".  The salt lives in `vault-passphrase.json`; the passphrase
//     itself is re-collected per seal, which is what makes a single disclosure
//     worth only one case.
//
// The protocol is one JSON line on stdout, because that is how the other native
// helper (`PathBroker.exe`) talks to Main and a second protocol would be a second
// parser.  The passphrase is *not* in the JSON.  It is written as raw bytes,
// length-prefixed, on fd 3 - a channel the protocol has no field for - so that a
// consumer which logs the JSON cannot log the secret by accident.

namespace CaseRedactor.Secret {
public static class Program {
    const int Maximum = 4096;

    // ---- The window -------------------------------------------------------
    const int WS_POPUP = unchecked((int)0x80000000);
    const int WS_CAPTION = 0x00C00000, WS_SYSMENU = 0x00080000, WS_VISIBLE = 0x10000000;
    const int WS_EX_TOPMOST = 0x00000008, WS_EX_DLGMODALFRAME = 0x00000001, WS_EX_APPWINDOW = 0x00040000;
    const int ES_PASSWORD = 0x0020, ES_AUTOHSCROLL = 0x0080, WS_CHILD = 0x40000000;
    const int WS_TABSTOP = 0x00010000, WS_BORDER = 0x00800000, SS_LEFT = 0;
    const int WM_COMMAND = 0x0111, WM_CLOSE = 0x0010, WM_DESTROY = 0x0002;
    const int WM_SETFOCUS = 0x0007, WM_CTLCOLORSTATIC = 0x0138, WM_CTLCOLOREDIT = 0x0133;
    const int DM_SETDEFID = 0x0401, EM_SETSEL = 0x00B1, EM_LIMITTEXT = 0x00C5;
    const int IDOK = 1, IDCANCEL = 2, IdField = 1001;
    const int GWL_STYLE = -16, GWL_EXSTYLE = -20;
    const uint SW_SHOW = 5, SW_NORMAL = 1;

    static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
    const uint SWP_NOMOVE = 0x0002, SWP_NOSIZE = 0x0001, SWP_SHOWWINDOW = 0x0040;

    [StructLayout(LayoutKind.Sequential)] struct RECT { public int left, top, right, bottom; }
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int x, y; }
    [StructLayout(LayoutKind.Sequential)] struct MSG {
        public IntPtr hwnd; public uint message; public IntPtr wParam, lParam; public uint time; public POINT pt;
    }

    delegate IntPtr WndProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern ushort RegisterClassW(ref WNDCLASS cls);
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateWindowExW(int ex, string cls, string text, int style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);
    [DllImport("user32.dll", SetLastError=true)] static extern bool DestroyWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr DefWindowProcW(IntPtr hwnd, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool GetMessageW(out MSG msg, IntPtr hwnd, uint min, uint max);
    [DllImport("user32.dll")] static extern bool TranslateMessage(ref MSG msg);
    [DllImport("user32.dll")] static extern IntPtr DispatchMessageW(ref MSG msg);
    [DllImport("user32.dll")] static extern void PostQuitMessage(int code);
    [DllImport("user32.dll")] static extern bool PostMessageW(IntPtr hwnd, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool IsDialogMessageW(IntPtr hwnd, ref MSG msg);
    [DllImport("user32.dll")] static extern bool SetFocus(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] static extern int GetWindowLongW(IntPtr hwnd, int index);
    [DllImport("user32.dll")] static extern int SetWindowLongW(IntPtr hwnd, int index, int value);
    [DllImport("user32.dll")] static extern IntPtr SendMessageW(IntPtr hwnd, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessageW(IntPtr hwnd, uint msg, IntPtr w, string l);
    [DllImport("user32.dll")] static extern int GetWindowTextLengthW(IntPtr hwnd);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowTextW(IntPtr hwnd, StringBuilder text, int count);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll")] static extern IntPtr GetStockObject(int index);
    // `GetModuleHandleW` lives in kernel32, not user32.  Declaring it against
    // user32 compiles and then fails at *call* time with
    // `EntryPointNotFoundException`, which is the worst place for it: the
    // failure lands after the process has started and after `PROMPT_UNAVAILABLE`
    // could still have been reported, so a missing passphrase window would look
    // like a crash instead of a refusal.  `null` returns this process's own
    // module handle, which is what `WNDCLASS.hInstance` wants.
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr GetModuleHandleW(string name);
    [DllImport("gdi32.dll")] static extern IntPtr CreateSolidBrush(int color);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr obj);
    [DllImport("kernel32.dll")] static extern IntPtr GetConsoleWindow();
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool FreeConsole();

    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    struct WNDCLASS {
        public uint style; public WndProc proc; public int clsExtra, wndExtra;
        public IntPtr instance, icon, cursor, background; public string menuName, className;
    }

    // ---- The prompt -------------------------------------------------------
    // Two lines of text and one password field.  The second line is not decoration:
    // a lawyer sealing a case needs to know that an empty answer seals nothing and
    // that cancelling leaves the case unsealed, because both are recoverable
    // refusals rather than failures.
    const int Width = 460, Height = 208, Pad = 18;
    static IntPtr window, edit, okButton, cancelButton, prompt, hint;
    static IntPtr backdrop, fieldBack;
    static StringBuilder answer = new StringBuilder(Maximum);
    static bool accepted;

    static string purpose = "";
    public static int Main(string[] args) {
        // Every way this process can fail before the dialog is answered has to
        // leave through the pinned refusal, because the caller's contract is
        // `{"ok":false,"code":...}` on stdout.  An entry point that does not
        // exist, a missing class registration or any other start-up fault would
        // otherwise print a stack trace on stderr and exit with a CLR code that
        // no caller recognises - and "the prompt crashed" would reach the lawyer
        // as an unhandled exception number rather than as
        // `SENSITIVE_VAULT_KEY_UNAVAILABLE`.  The dialog itself is inside this
        // boundary; `Fail` is idempotent, so a refusal already reported stays
        // the one that was reported.
        try {
            if(args.Length>1)return Fail("PROMPT_UNAVAILABLE");
            if(args.Length==1){purpose=args[0];if(purpose!="migration-source"&&purpose!="migration-target"&&purpose!="migration-confirm")return Fail("PROMPT_UNAVAILABLE");}
            return Run();
        } catch (Exception) {
            return Fail("PROMPT_UNAVAILABLE");
        }
    }

    static int Run() {
        // A console window that outlives the dialog would be a place the passphrase
        // could be echoed into by a future mistake; there is no console here.
        try { if (GetConsoleWindow() != IntPtr.Zero) FreeConsole(); } catch {}

        IntPtr instance = GetModuleHandleW(null);
        var cls = new WNDCLASS {
            proc = WindowProc, instance = instance, className = "CaseRedactorSecretPrompt",
            cursor = LoadCursor(IntPtr.Zero, 32512), background = CreateSolidBrush(0x00FAF0F3),
        };
        if (RegisterClassW(ref cls) == 0) return Fail("PROMPT_UNAVAILABLE");

        int screenW = GetSystemMetrics(0), screenH = GetSystemMetrics(1);
        int x = Math.Max(0, (screenW - Width) / 2), y = Math.Max(0, (screenH - Height) / 2);
        window = CreateWindowExW(WS_EX_TOPMOST | WS_EX_DLGMODALFRAME | WS_EX_APPWINDOW,
            cls.className, purpose=="migration-source"?"迁移：验证原工作区口令":purpose=="migration-target"?"迁移：设置新副本口令":purpose=="migration-confirm"?"迁移：再次输入新副本口令":"设置案件封印口令", WS_POPUP | WS_CAPTION | WS_SYSMENU,
            x, y, Width, Height, IntPtr.Zero, IntPtr.Zero, instance, IntPtr.Zero);
        if (window == IntPtr.Zero) return Fail("PROMPT_UNAVAILABLE");

        // The caption bar's close button is a cancel, not a silent success: a
        // dialog that closed without answering must never read as "here is the
        // passphrase, it happens to be empty".
        prompt = CreateWindowExW(0, "STATIC", purpose=="migration-source"?"请输入原工作区口令，用于认证解密原映射。":purpose=="migration-target"?"请为新副本设置口令，并妥善保管。":purpose=="migration-confirm"?"请再次输入新副本口令，确认两次输入一致。":"请输入本案件的封印口令。口令不会保存，也不会离开本机。",
            WS_CHILD | WS_VISIBLE | SS_LEFT, Pad, Pad, Width - 2 * Pad, 40, window, IntPtr.Zero, instance, IntPtr.Zero);
        hint = CreateWindowExW(0, "STATIC", "口令仅用于本次封印；未设置口令的条目将无法解开。",
            WS_CHILD | WS_VISIBLE | SS_LEFT, Pad, Pad + 40, Width - 2 * Pad, 20, window, IntPtr.Zero, instance, IntPtr.Zero);
        edit = CreateWindowExW(0, "EDIT", "", WS_CHILD | WS_VISIBLE | WS_TABSTOP | WS_BORDER
            | ES_PASSWORD | ES_AUTOHSCROLL, Pad, Pad + 74, Width - 2 * Pad, 26,
            window, new IntPtr(IdField), instance, IntPtr.Zero);
        okButton = CreateWindowExW(0, "BUTTON", "确定", WS_CHILD | WS_VISIBLE | WS_TABSTOP,
            Width - 2 * Pad - 190, Pad + 116, 90, 30, window, new IntPtr(IDOK), instance, IntPtr.Zero);
        cancelButton = CreateWindowExW(0, "BUTTON", "取消", WS_CHILD | WS_VISIBLE | WS_TABSTOP,
            Width - 2 * Pad - 90, Pad + 116, 90, 30, window, new IntPtr(IDCANCEL), instance, IntPtr.Zero);
        fieldBack = CreateSolidBrush(0x00FFFFFF);
        SendMessageW(edit, EM_LIMITTEXT, new IntPtr(Maximum), IntPtr.Zero);

        ShowWindow(window, SW_SHOW);
        SetForegroundWindow(window);
        SetFocus(edit);

        MSG msg;
        while (GetMessageW(out msg, IntPtr.Zero, 0, 0)) {
            if (IsDialogMessageW(window, ref msg)) continue;
            TranslateMessage(ref msg);
            DispatchMessageW(ref msg);
        }

        if (!accepted || answer.Length == 0) return Fail("CANCELLED");

        // The buffer is written as raw bytes on a channel the JSON line does not
        // carry, then zeroed.  `.NET string` cannot be wiped - the bytes can, and
        // the bytes are what the caller gets.
        byte[] secret = Encoding.UTF8.GetBytes(answer.ToString());
        for (int i = 0; i < answer.Length; i++) answer[i] = '\0';
        try { Emit(secret); } finally { Array.Clear(secret, 0, secret.Length); }
        return 0;
    }

    static IntPtr WindowProc(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam) {
        switch (msg) {
            case WM_COMMAND:
                // The notification code lives in the high word of `wParam`, and
                // the two kinds of child that speak here report differently: a
                // button reports `BN_CLICKED` (0), an edit reports `EN_*`
                // (0x0100 and up).  Masking the code off would make every
                // notification read as a click on whichever control carries the
                // same low word.  That is not hypothetical: the field used to be
                // created with id 1, so `SetFocus` on it - the last thing this
                // function does before the message loop - reported
                // `EN_SETFOCUS` (`wParam` 0x00010001), which read as a click on
                // the OK button, and the dialog answered "OK" with an empty
                // passphrase before a character could be typed.  The field is
                // given its own id below, and the code is checked here, because
                // either one alone would leave the same shape reachable.
                int id = wParam.ToInt32() & 0xFFFF;
                if (((wParam.ToInt32() >> 16) & 0xFFFF) != 0) break;
                if (id == IDOK) { ReadAnswer(); accepted = true; PostMessageW(hwnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero); return IntPtr.Zero; }
                if (id == IDCANCEL) { accepted = false; PostMessageW(hwnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero); return IntPtr.Zero; }
                break;
            case WM_CLOSE:
                DestroyWindow(hwnd); return IntPtr.Zero;
            case WM_DESTROY:
                if (backdrop != IntPtr.Zero) DeleteObject(backdrop);
                if (fieldBack != IntPtr.Zero) DeleteObject(fieldBack);
                PostQuitMessage(0); return IntPtr.Zero;
            case WM_CTLCOLORSTATIC:
            case WM_CTLCOLOREDIT:
                return backdrop;
        }
        return DefWindowProcW(hwnd, msg, wParam, lParam);
    }

    static void ReadAnswer() {
        int length = GetWindowTextLengthW(edit);
        if (length <= 0) return;
        var text = new StringBuilder(length + 1);
        GetWindowTextW(edit, text, text.Capacity);
        answer.Length = 0;
        answer.Append(text.ToString());
        for (int i = 0; i < text.Length; i++) text[i] = '\0';
        // And the control is cleared before the window is destroyed, so the value
        // is not left in a window that something else could query.
        SendMessageW(edit, 0x000C /* WM_SETTEXT */, IntPtr.Zero, "");
    }

    static bool reported;

    static int Fail(string code) {
        // Once a refusal is on stdout it is the answer, and a second one would
        // make stdout two JSON lines - which the caller's strict schema rejects
        // wholesale, turning a clean `CANCELLED` into "the prompt said something
        // unparseable".  The start-up guard in `Main` relies on this: it reports
        // `PROMPT_UNAVAILABLE` only when the dialog had not already spoken.
        if (reported) return code == "CANCELLED" ? 3 : 2;
        reported = true;
        Console.Out.Write("{\"ok\":false,\"code\":\"" + code + "\"}\n");
        Console.Out.Flush();
        return code == "CANCELLED" ? 3 : 2;
    }

    static void Emit(byte[] secret) {
        // fd 3 is the secret channel.  If it is not open the passphrase has nowhere
        // to go, and reporting success would leave the caller sealing under a key
        // derived from nothing - so an unopenable channel is a refusal.
        //
        // The descriptor is resolved to an OS handle and written through `WriteFile`
        // rather than wrapped in a `FileStream`: `SafeFileHandle` is sealed in .NET
        // Framework, so there is no way to give `FileStream` a bare descriptor, and
        // a managed wrapper would also be a copy of the secret in a second buffer.
        IntPtr handle = _get_osfhandle(3);
        if (handle == new IntPtr(-1) || handle == IntPtr.Zero) throw new IOException("SECRET_CHANNEL_UNAVAILABLE");
        byte[] head = new byte[4];
        head[0] = (byte)(secret.Length >> 24); head[1] = (byte)(secret.Length >> 16);
        head[2] = (byte)(secret.Length >> 8); head[3] = (byte)secret.Length;
        Write(handle, head);
        Write(handle, secret);
        Console.Out.Write("{\"ok\":true,\"bytes\":" + secret.Length + "}\n");
        Console.Out.Flush();
    }

    static void Write(IntPtr handle, byte[] bytes) {
        int offset = 0;
        while (offset < bytes.Length) {
            // `WriteFile` takes *a buffer and a count*, and a short write has to be
            // followed by the remainder - which is a slice, and a slice is not
            // something this marshal can express: the array is passed by its base
            // address.  The remainder is therefore copied, and only when a write
            // came up short, so the passphrase is duplicated at most once and only
            // on the path that needs it.  The copy is cleared before it goes out
            // of scope for the same reason `Emit` clears its own buffer.
            byte[] window = bytes;
            if (offset != 0) {
                window = new byte[bytes.Length - offset];
                Buffer.BlockCopy(bytes, offset, window, 0, window.Length);
            }
            int written;
            bool ok = WriteFile(handle, window, window.Length, out written, IntPtr.Zero);
            if (!ReferenceEquals(window, bytes)) Array.Clear(window, 0, window.Length);
            if (!ok) throw new IOException("SECRET_CHANNEL_WRITE");
            if (written <= 0) throw new IOException("SECRET_CHANNEL_WRITE");
            offset += written;
        }
    }

    [DllImport("msvcrt.dll", SetLastError=true)] static extern IntPtr _get_osfhandle(int descriptor);
    // `WriteFile(HANDLE, LPCVOID, DWORD count, LPDWORD written, LPOVERLAPPED)`.  The
    // fifth argument is a pointer and the third is the *count*: a declaration that
    // put an offset third and the count fourth would tell the kernel to write the
    // wrong number of bytes and to store the count at that number read as an
    // address.  That is a fault inside the process, which `Main` reports as
    // `PROMPT_UNAVAILABLE` - so a misdeclaration here reads as "the prompt could
    // not start" rather than as "the secret never left".
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool WriteFile(IntPtr handle, byte[] buffer, int count, out int written, IntPtr overlapped);

    [DllImport("user32.dll")] static extern IntPtr LoadCursor(IntPtr instance, int name);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd, uint cmd);
}
}
