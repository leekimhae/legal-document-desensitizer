param([Parameter(Mandatory=$true)][string]$Launcher)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class DialogProbe {
 public delegate bool EnumProc(IntPtr hwnd, IntPtr unused);
 [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc callback, IntPtr unused);
 [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr hwnd, EnumProc callback, IntPtr unused);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr hwnd, StringBuilder text, int count);
 [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr hwnd, uint message, IntPtr w, IntPtr l);
 public static string Read(IntPtr hwnd) {var text=new StringBuilder(2048); GetWindowTextW(hwnd,text,text.Capacity);return text.ToString();}
 public static string Capture(uint pid) {
  string found=null;
  EnumWindows((hwnd,unused)=> {uint owner; GetWindowThreadProcessId(hwnd,out owner);if(owner!=pid||Read(hwnd)!="法律文书脱敏助手")return true;
   var text=new StringBuilder();EnumChildWindows(hwnd,(child,x)=>{text.AppendLine(Read(child));return true;},IntPtr.Zero);
   found=text.ToString();PostMessageW(hwnd,0x0010,IntPtr.Zero,IntPtr.Zero);return false;
  },IntPtr.Zero);return found;
 }
}
'@
$process=Start-Process -FilePath $Launcher -PassThru
$result=$null
for($attempt=0;$attempt -lt 200;$attempt++){
 $result=[DialogProbe]::Capture([uint32]$process.Id)
 if($null -ne $result){break}
 if($process.HasExited){throw 'Launcher exited without an error dialog'}
 Start-Sleep -Milliseconds 50
}
if($null -eq $result){throw 'Owned launcher error dialog not observed'}
if(-not $process.WaitForExit(10000)){throw 'Launcher did not exit after its own dialog was closed'}
@{text=$result;exitCode=$process.ExitCode}|ConvertTo-Json -Compress
