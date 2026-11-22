if(-not ('R18DirectoryId' -as [type])){
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class R18DirectoryId {
 [StructLayout(LayoutKind.Sequential)] struct Info { public uint Attributes; public System.Runtime.InteropServices.ComTypes.FILETIME Creation,Access,Write; public uint Volume,SizeHigh,SizeLow,Links,IndexHigh,IndexLow; }
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern SafeFileHandle CreateFile(string path,uint access,uint share,IntPtr security,uint creation,uint flags,IntPtr template);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetFileInformationByHandle(SafeFileHandle handle,out Info info);
 public static string Read(string path) { using(var handle=CreateFile(path,0,7,IntPtr.Zero,3,0x02000000,IntPtr.Zero)){if(handle.IsInvalid)throw new System.ComponentModel.Win32Exception();Info info;if(!GetFileInformationByHandle(handle,out info))throw new System.ComponentModel.Win32Exception();return info.Volume.ToString("x8")+":"+info.IndexHigh.ToString("x8")+info.IndexLow.ToString("x8");} }
}
'@
}
function Get-R18EnumeratedDirectories {
 $desktop=[Environment]::GetFolderPath('DesktopDirectory')
 $parents=@(Get-ChildItem -LiteralPath $desktop -Directory|Where-Object {$_.Name -like 'WB08虚拟机输出-R4-20261113*' -and $_.Name -ne 'WB08-R4-Round18-20261122-14'})
 $caseParent=Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces'
 if(Test-Path -LiteralPath $caseParent){
  foreach($case in (Get-ChildItem -LiteralPath $caseParent -Directory|Where-Object {$_.Name -match '^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'})){
   [ordered]@{kind='case';path=$case.FullName;id=[R18DirectoryId]::Read($case.FullName);sddl=(Get-Acl -LiteralPath $case.FullName).Sddl}
  }
 }
 foreach($parent in $parents){
  $paths=@($parent.FullName)
  foreach($name in @('正例','负例')){$sub=Join-Path $parent.FullName $name;if(Test-Path -LiteralPath $sub){$paths+=@($sub);$pub=Join-Path $sub '02_Agent脱敏材料';if(Test-Path -LiteralPath $pub){$paths+=@($pub)}}}
  foreach($path in $paths){[ordered]@{path=$path;id=[R18DirectoryId]::Read($path);sddl=(Get-Acl -LiteralPath $path).Sddl}}
 }
}
function Get-R18FrozenDirectories {
 $preflightPath=Join-Path $RunDir 'preflight-binding.json'
 if(![IO.File]::Exists($preflightPath)){throw 'R18_PREFLIGHT_FREEZE_REQUIRED'}
 $preflight=[IO.File]::ReadAllText($preflightPath)|ConvertFrom-Json
 if($preflight.run -cne 'r4-round18-20261122-14' -or $preflight.round -ne 18 -or $preflight.status -cne 'PREFLIGHT_PASS_NO_PRODUCT_START' -or $preflight.install -cne $Install -or !$preflight.frozenDirectories.Count){throw 'R18_PREFLIGHT_FREEZE_BINDING_DIFFERS'}
 $rows=@{};foreach($row in @(Get-R18EnumeratedDirectories)){$rows[$row.path]=$row}
 foreach($previous in $preflight.frozenDirectories){
  if($previous.path -isnot [string] -or ![IO.Path]::IsPathRooted($previous.path)){throw 'R18_PREFLIGHT_FREEZE_PATH'}
  $item=Get-Item -LiteralPath $previous.path -Force -ErrorAction Stop
  if(!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'R18_PREFLIGHT_FROZEN_DIRECTORY_UNAVAILABLE'}
  $rows[$item.FullName]=[ordered]@{path=$item.FullName;id=[R18DirectoryId]::Read($item.FullName);sddl=(Get-Acl -LiteralPath $item.FullName).Sddl;inheritedFromPreflight=$true;preflightIdObservation=$previous.id}
 }
 foreach($key in @($rows.Keys|Sort-Object)){$rows[$key]}
}
