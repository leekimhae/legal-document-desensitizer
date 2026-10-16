# Fixed-target normal cancellation. No passphrase collection or case writes.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
$TargetRoot = 'C:\Users\T\Desktop\WB08验收\法律文书脱敏助手-便携版'
$ExpectedParentExe = Join-Path $TargetRoot 'runtime\electron\electron.exe'
$ExpectedParentArguments = @($ExpectedParentExe, $TargetRoot)
$ExpectedHash = '6816ba24db9aaafc1ee2e6a0206ff021a3a44bf65650661442057525c39095fb'
$TargetExe = Join-Path $TargetRoot 'out\native\SecretPrompt.exe'
$ownedProcess = $null
function Refuse([string]$Code) { throw $Code }
function HashFile([string]$Path) {
  $stream = [IO.File]::OpenRead($Path)
  $hash = [Security.Cryptography.SHA256]::Create()
  try { return [BitConverter]::ToString($hash.ComputeHash($stream)).Replace('-','').ToLowerInvariant() }
  finally { $hash.Dispose(); $stream.Dispose() }
}
function CheckedPath([string]$Path) {
  if (-not [IO.Path]::IsPathRooted($Path)) { Refuse 'REFUSED_PATH' }
  $full = [IO.Path]::GetFullPath($Path)
  $walk = [IO.Path]::GetPathRoot($full)
  foreach ($part in $full.Substring($walk.Length).Split('\',[StringSplitOptions]::RemoveEmptyEntries)) {
    $walk = Join-Path $walk $part
    $item = Get-Item -LiteralPath $walk -Force
    if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { Refuse 'REFUSED_REPARSE' }
  }
  return $full.TrimEnd('\')
}
function SamePath([string]$Actual,[string]$Expected) {
  if ([string]::IsNullOrWhiteSpace($Actual)) { return $false }
  return [string]::Equals([IO.Path]::GetFullPath($Actual).TrimEnd('\'),$Expected,[StringComparison]::OrdinalIgnoreCase)
}
function CheckParent($Child) {
  $parent = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + [uint32]$Child.ParentProcessId)
  if (-not $parent -or -not (SamePath $parent.ExecutablePath $ExpectedParentExe)) { Refuse 'REFUSED_PARENT' }
  $parsed = [BoundedPromptWindow]::Arguments($parent.CommandLine)
  if ($parsed.Length -ne $ExpectedParentArguments.Length) { Refuse 'REFUSED_PARENT_ARGUMENTS' }
  for ($i=0; $i -lt $parsed.Length; $i++) {
    if (-not [string]::Equals($parsed[$i],$ExpectedParentArguments[$i],[StringComparison]::OrdinalIgnoreCase)) { Refuse 'REFUSED_PARENT_ARGUMENTS' }
  }
  return $parent
}
try {
  if ($args.Count -ne 0) { Refuse 'REFUSED_ARGUMENTS' }
  Import-Module (Join-Path $PSHOME 'Modules\CimCmdlets\CimCmdlets.psd1') -ErrorAction Stop
  $TargetExe = CheckedPath $TargetExe
  $ExpectedParentExe = CheckedPath $ExpectedParentExe
  if ((HashFile $TargetExe) -ne $ExpectedHash) { Refuse 'REFUSED_HASH' }
  Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class BoundedPromptWindow {
  delegate bool WindowVisitor(IntPtr h,IntPtr unused);
  [DllImport("user32.dll")] static extern bool EnumWindows(WindowVisitor visit,IntPtr unused);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassNameW(IntPtr h,StringBuilder name,int size);
  [DllImport("user32.dll",SetLastError=true)] static extern bool PostMessageW(IntPtr h,uint message,IntPtr w,IntPtr l);
  [DllImport("shell32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CommandLineToArgvW(string command,out int count);
  [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr pointer);
  public static string[] Arguments(string command) {
    if(String.IsNullOrWhiteSpace(command))throw new Exception("REFUSED_PARENT_ARGUMENTS");
    int count;IntPtr p=CommandLineToArgvW(command,out count);
    if(p==IntPtr.Zero)throw new Exception("REFUSED_PARENT_ARGUMENTS");
    try{var result=new string[count];for(int i=0;i<count;i++)result[i]=Marshal.PtrToStringUni(Marshal.ReadIntPtr(p,i*IntPtr.Size));return result;}
    finally{LocalFree(p);}
  }
  static bool Matches(IntPtr h,uint expected) {
    uint pid;GetWindowThreadProcessId(h,out pid);var name=new StringBuilder(256);
    return pid==expected && GetClassNameW(h,name,name.Capacity)>0 && name.ToString()=="CaseRedactorSecretPrompt";
  }
  public static IntPtr[] Windows(uint expected) {
    var found=new List<IntPtr>();if(!EnumWindows(delegate(IntPtr h,IntPtr unused){if(Matches(h,expected))found.Add(h);return true;},IntPtr.Zero))throw new Exception("REFUSED_ENUMERATION");return found.ToArray();
  }
  public static bool NormalClose(IntPtr h,uint expected) {return Matches(h,expected)&&PostMessageW(h,0x0010,IntPtr.Zero,IntPtr.Zero);}
}
'@
  $candidates = @(Get-CimInstance Win32_Process -Filter "Name = 'SecretPrompt.exe'" | Where-Object { SamePath $_.ExecutablePath $TargetExe })
  if ($candidates.Count -ne 1) { Refuse 'REFUSED_CANDIDATE_COUNT' }
  $candidate = $candidates[0]
  $parentBefore = CheckParent $candidate
  $ownedProcess = Get-Process -Id $candidate.ProcessId
  $null = $ownedProcess.Handle # Pin this process identity until finally.
  if (-not (SamePath $ownedProcess.Path $TargetExe) -or $ownedProcess.HasExited) { Refuse 'REFUSED_PROCESS_IDENTITY' }
  $windows = [BoundedPromptWindow]::Windows([uint32]$candidate.ProcessId)
  if ($windows.Length -ne 1) { Refuse 'REFUSED_WINDOW_COUNT' }
  # Recheck live ownership immediately before the single normal-close message.
  $fresh = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + [uint32]$candidate.ProcessId)
  if (-not $fresh -or $fresh.CreationDate -ne $candidate.CreationDate -or $fresh.ParentProcessId -ne $candidate.ParentProcessId -or -not (SamePath $fresh.ExecutablePath $TargetExe)) { Refuse 'REFUSED_PROCESS_CHANGED' }
  $parentAfter = CheckParent $fresh
  if ($parentAfter.CreationDate -ne $parentBefore.CreationDate) { Refuse 'REFUSED_PARENT_CHANGED' }
  $null = CheckedPath $TargetExe
  if ((HashFile $TargetExe) -ne $ExpectedHash) { Refuse 'REFUSED_HASH_CHANGED' }
  if ($ownedProcess.HasExited -or -not [BoundedPromptWindow]::NormalClose($windows[0],[uint32]$candidate.ProcessId)) { Refuse 'REFUSED_CLOSE' }
  if (-not $ownedProcess.WaitForExit(5000)) { Refuse 'REFUSED_EXIT_TIMEOUT' }
  if ($ownedProcess.ExitCode -ne 3) { Refuse 'REFUSED_UNEXPECTED_EXIT' }
  Write-Output 'CANCELLED_OWNED_PROMPT: 已正常取消本次口令等待。请返回工作台查看结果，再正常关闭工作台。'
  exit 0
} catch {
  $code = 'REFUSED_CHECK_FAILED'
  if ($_.Exception.Message -match 'REFUSED_[A-Z_]+') { $code = $Matches[0] }
  Write-Output ($code + ': 未确认正常取消，请保留窗口并反馈此结果；不要重复运行或结束其他进程。')
  exit 2
} finally { if ($null -ne $ownedProcess) { $ownedProcess.Dispose() } }
