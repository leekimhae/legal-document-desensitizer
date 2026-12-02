// True Unicode (.lnk) shortcut reader/writer via IShellLinkW + IPersistFile.
// Legacy WScript.Shell converts .lnk paths through the Windows ANSI code page
// (CP_ACP), which corrupts Chinese shortcut filenames on English-locale Windows
// runners (CP1252). Using IShellLinkW directly works identically on all locales.
export const PS_SHORTCUT_HELPER = `
if (-not ([System.Management.Automation.PSTypeName]'UnicodeShortcut').Type) {
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class UnicodeShortcut {
  [ComImport, Guid("00021401-0000-0000-C000-000000000046")]
  private class ShellLink { }

  [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
  private interface IShellLinkW {
    void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszFile, int cchMaxPath, IntPtr pfd, uint fFlags);
    void GetIDList(out IntPtr ppidl);
    void SetIDList(IntPtr pidl);
    void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszName, int cchMaxName);
    void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string pszName);
    void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszDir, int cchMaxPath);
    void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string pszDir);
    void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszArgs, int cchMaxPath);
    void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string pszArgs);
    void GetHotkey(out short pwHotkey);
    void SetHotkey(short wHotkey);
    void GetShowCmd(out int piShowCmd);
    void SetShowCmd(int iShowCmd);
    void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszIconPath, int cchIconPath, out int piIcon);
    void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string pszIconPath, int iIcon);
    void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string pszPathRel, uint dwReserved);
    void Resolve(IntPtr hwnd, uint fFlags);
    void SetPath([MarshalAs(UnmanagedType.LPWStr)] string pszFile);
  }

  [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("0000010b-0000-0000-C000-000000000046")]
  private interface IPersistFile {
    void GetClassID(out Guid pClassID);
    [PreserveSig] int IsDirty();
    void Load([MarshalAs(UnmanagedType.LPWStr)] string pszFileName, uint dwMode);
    void Save([MarshalAs(UnmanagedType.LPWStr)] string pszFileName, [MarshalAs(UnmanagedType.Bool)] bool fRemember);
    void SaveCompleted([MarshalAs(UnmanagedType.LPWStr)] string pszFileName);
    void GetCurFile([MarshalAs(UnmanagedType.LPWStr)] out string ppszFileName);
  }

  public static string[] Read(string path) {
    IShellLinkW link = (IShellLinkW)new ShellLink();
    try {
      ((IPersistFile)link).Load(path, 0);
      var target = new StringBuilder(1024);
      var workdir = new StringBuilder(1024);
      var iconPath = new StringBuilder(1024);
      int iconIndex;
      link.GetPath(target, target.Capacity, IntPtr.Zero, 0);
      link.GetWorkingDirectory(workdir, workdir.Capacity);
      link.GetIconLocation(iconPath, iconPath.Capacity, out iconIndex);
      return new string[] { target.ToString(), workdir.ToString(), iconPath.ToString() + "," + iconIndex };
    } finally {
      Marshal.ReleaseComObject(link);
    }
  }

  public static void Write(string path, string target) {
    IShellLinkW link = (IShellLinkW)new ShellLink();
    try {
      link.SetPath(target);
      ((IPersistFile)link).Save(path, false);
    } finally {
      Marshal.ReleaseComObject(link);
    }
  }
}
"@
}
`;
