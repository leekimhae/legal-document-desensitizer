using System;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

[ComImport, Guid("d57c7288-d4ad-4768-be02-9d969532d960"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IFileOpenDialogProbe
{
    [PreserveSig] int Show(IntPtr owner);
    void SetFileTypes(uint count, IntPtr types);
    void SetFileTypeIndex(uint index);
    void GetFileTypeIndex(out uint index);
    void Advise(IFileDialogEventsProbe events, out uint cookie);
    void Unadvise(uint cookie);
    void SetOptions(uint options);
    void GetOptions(out uint options);
    void SetDefaultFolder(IntPtr item);
    void SetFolder(IShellItemProbe item);
    void GetFolder(out IntPtr item);
    void GetCurrentSelection(out IntPtr item);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
    void GetFileName(out IntPtr name);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
    void GetResult(out IntPtr item);
    void AddPlace(IntPtr item, uint location);
    void SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string extension);
    void Close(int error);
    void SetClientGuid(ref Guid guid);
    void ClearClientData();
    void SetFilter(IntPtr filter);
    void GetResults(out IShellItemArrayProbe items);
}

[ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IShellItemProbe
{
    void BindToHandler(IntPtr context, ref Guid handler, ref Guid iid, out IntPtr result);
    void GetParent(out IntPtr item);
    void GetDisplayName(uint format, out IntPtr name);
}

[ComImport, Guid("b63ea76d-1f85-456f-a19c-48159efa858b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IShellItemArrayProbe
{
    void BindToHandler(IntPtr context, ref Guid handler, ref Guid iid, out IntPtr result);
    void GetPropertyStore(uint flags, ref Guid iid, out IntPtr result);
    void GetPropertyDescriptionList(IntPtr key, ref Guid iid, out IntPtr result);
    void GetAttributes(uint flags, uint mask, out uint attributes);
    void GetCount(out uint count);
    void GetItemAt(uint index, out IShellItemProbe item);
}

[ComVisible(true), Guid("973510db-7d7f-452b-8975-74a85828d354"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IFileDialogEventsProbe
{
    [PreserveSig] int OnFileOk(IntPtr dialog);
    [PreserveSig] int OnFolderChanging(IntPtr dialog, IntPtr folder);
    [PreserveSig] int OnFolderChange(IntPtr dialog);
    [PreserveSig] int OnSelectionChange(IntPtr dialog);
    [PreserveSig] int OnShareViolation(IntPtr dialog, IntPtr file, out uint response);
    [PreserveSig] int OnTypeChange(IntPtr dialog);
    [PreserveSig] int OnOverwrite(IntPtr dialog, IntPtr file, out uint response);
}

[ComVisible(true), ClassInterface(ClassInterfaceType.None)]
public sealed class ConfirmationProbe : IFileDialogEventsProbe
{
    private readonly string intent;
    public int Count { get; private set; }
    public bool IntentPresent { get; private set; }
    public ConfirmationProbe(string intent) { this.intent = intent; }
    public int OnFileOk(IntPtr dialog) { Count++; IntentPresent = File.Exists(intent); return 0; }
    public int OnFolderChanging(IntPtr dialog, IntPtr folder) { return 0; }
    public int OnFolderChange(IntPtr dialog) { return 0; }
    public int OnSelectionChange(IntPtr dialog) { return 0; }
    public int OnShareViolation(IntPtr dialog, IntPtr file, out uint response) { response = 0; return 0; }
    public int OnTypeChange(IntPtr dialog) { return 0; }
    public int OnOverwrite(IntPtr dialog, IntPtr file, out uint response) { response = 0; return 0; }
}

public static class Wb08NativeMultiPickerProbe
{
    private const uint AllowMultiSelect = 0x200;
    private const uint DontAddToRecent = 0x02000000;
    private const uint FileSystemPath = 0x80058000;

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    private static extern void SHCreateItemFromParsingName(string path, IntPtr context, ref Guid iid,
        [MarshalAs(UnmanagedType.Interface)] out IShellItemProbe item);

    [STAThread]
    public static int Main(string[] args)
    {
        string root = args[0];
        var dialog = (IFileOpenDialogProbe)Activator.CreateInstance(
            Type.GetTypeFromCLSID(new Guid("dc1c5a9c-e88a-4dde-a5a1-60f82a20aef7")));
        using (var owner = new Form { Text = "WB08 local picker probe", ShowInTaskbar = false, Width = 260, Height = 120 })
        using (var timer = new Timer { Interval = 20000 })
        {
            try
            {
                uint options;
                dialog.GetOptions(out options);
                dialog.SetOptions(options | AllowMultiSelect | DontAddToRecent);
                dialog.SetTitle(args[1]);
                dialog.SetOkButtonLabel("安全导入");
                IShellItemProbe folder;
                Guid iid = typeof(IShellItemProbe).GUID;
                SHCreateItemFromParsingName(Path.Combine(root, "decoy"), IntPtr.Zero, ref iid, out folder);
                try { dialog.SetFolder(folder); }
                finally { Marshal.FinalReleaseComObject(folder); }
                timer.Tick += delegate { timer.Stop(); dialog.Close(unchecked((int)0x800704C7)); };
                owner.Show();
                File.WriteAllText(Path.Combine(root, "owner.txt"), owner.Handle.ToInt64().ToString(CultureInfo.InvariantCulture));
                var events = new ConfirmationProbe(Path.Combine(root, "intent.txt"));
                uint cookie;
                dialog.Advise(events, out cookie);
                int result;
                try
                {
                    timer.Start();
                    result = dialog.Show(owner.Handle);
                }
                finally { timer.Stop(); dialog.Unadvise(cookie); }
                if (result != 0 || events.Count != 1 || !events.IntentPresent)
                    return 2;
                IShellItemArrayProbe items;
                dialog.GetResults(out items);
                try
                {
                    uint count;
                    items.GetCount(out count);
                    using (var output = new StreamWriter(Path.Combine(root, "selected.txt")))
                    {
                        for (uint index = 0; index < count; index++)
                        {
                            IShellItemProbe item;
                            items.GetItemAt(index, out item);
                            try
                            {
                                IntPtr name;
                                item.GetDisplayName(FileSystemPath, out name);
                                try { output.WriteLine(Marshal.PtrToStringUni(name)); }
                                finally { Marshal.FreeCoTaskMem(name); }
                            }
                            finally { Marshal.FinalReleaseComObject(item); }
                        }
                    }
                }
                finally { Marshal.FinalReleaseComObject(items); }
                if (args.Length == 3 && args[2] == "wait-for-close-observation")
                {
                    // Keep the owner live until the harness has independently observed picker destruction.
                    var watch = System.Diagnostics.Stopwatch.StartNew();
                    while (!File.Exists(Path.Combine(root, "observed.txt")))
                    {
                        if (watch.ElapsedMilliseconds >= 8000) return 3;
                        Application.DoEvents();
                        System.Threading.Thread.Sleep(20);
                    }
                }
                return 0;
            }
            finally { Marshal.FinalReleaseComObject(dialog); }
        }
    }
}
