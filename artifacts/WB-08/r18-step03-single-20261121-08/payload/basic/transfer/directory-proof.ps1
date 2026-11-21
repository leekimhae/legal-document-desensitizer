function Initialize-CloseoutDirectoryId {
 if('R16CloseoutDirectoryId'-as[type]){return}
 Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class R16CloseoutDirectoryId {
 [StructLayout(LayoutKind.Sequential)] struct IdInfo { public ulong Volume; [MarshalAs(UnmanagedType.ByValArray, SizeConst=16)] public byte[] Id; }
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern SafeFileHandle CreateFile(string path,uint access,uint share,IntPtr security,uint creation,uint flags,IntPtr template);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetFileInformationByHandleEx(SafeFileHandle h,int c,out IdInfo info,uint size);
 public static string Read(string path) { using(var h=CreateFile(path,0,7,IntPtr.Zero,3,0x02000000,IntPtr.Zero)){if(h.IsInvalid)throw new System.ComponentModel.Win32Exception();IdInfo i;if(!GetFileInformationByHandleEx(h,18,out i,24))throw new System.ComponentModel.Win32Exception();Array.Reverse(i.Id);return "0x"+BitConverter.ToString(i.Id).Replace("-","").ToLowerInvariant();} }
}
'@
}
function Normalize-DirectoryId([string]$Id){
 if($Id-match'0x([0-9a-fA-F]{32})'){return $Matches[1].ToLowerInvariant()}
 if($Id-match'^[0-9a-fA-F]{8}:([0-9a-fA-F]{16})$'){return ('0'*16)+$Matches[1].ToLowerInvariant()}
 throw ('CLOSEOUT_DIRECTORY_ID_FORMAT '+$Id)
}
