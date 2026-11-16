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

$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$probeRoot='C:\Users\Public\Documents\WB08-Acceptance\tool-checks\r17-protection-20261116-01'
function Write-NewJson($path,$value){
 $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($value|ConvertTo-Json -Depth 30))
 $stream=[IO.File]::Open($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
}
function Assert-Plain($path){
 $item=Get-Item -LiteralPath $path -Force
 while($item){if($item.Attributes-band[IO.FileAttributes]::ReparsePoint){throw ('REPARSE '+$path)};$item=$item.Parent}
}
function File-Pin($path){
 Assert-Plain $path
 $a=Get-Item -LiteralPath $path -Force
 if($a.PSIsContainer){throw ('FILE_REQUIRED '+$path)}
 $hash=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
 $b=Get-Item -LiteralPath $path -Force
 if($a.Length-ne$b.Length-or$a.LastWriteTimeUtc.Ticks-ne$b.LastWriteTimeUtc.Ticks){throw ('FILE_CHANGED '+$path)}
 [ordered]@{path=$path;bytes=$b.Length;sha256=$hash}
}
function Dir-Pin($path){
 Assert-Plain $path
 if(-not [IO.Directory]::Exists($path)){throw ('DIRECTORY_REQUIRED '+$path)}
 [ordered]@{path=$path;id=[R16CloseoutDirectoryId]::Read($path);sddl=(Get-Acl -LiteralPath $path).Sddl}
}
$result=[ordered]@{run='full17-20261116-01';round=17;status='PREFLIGHT_FAILED_NO_PRODUCT_START';startedUtc=[DateTime]::UtcNow.ToString('o');productStarted=$false;businessCalls=0}
try{
 $inputPath=Join-Path $probeRoot 'input.json'
 if((Get-FileHash -LiteralPath $inputPath -Algorithm SHA256).Hash.ToLowerInvariant()-cne'1b6d38e9efdb8f3904bf5d34dceda9f2f54004d686efbf6e0873f27ec04cce2d'){throw 'INPUT_SHA256'}
 $config=[IO.File]::ReadAllText($inputPath)|ConvertFrom-Json
 if($config.run-cne'full17-20261116-01'-or$config.round-ne17-or$config.probeRoot-cne$probeRoot){throw 'ROUND_BINDING'}
 $prestart=& {
$network=@(Get-NetAdapter|Select-Object Name,Status)
if($env:COMPUTERNAME-cne'DESKTOP-NTBK127'){throw 'MACHINE'}
if($network.Count-eq0-or@($network|Where-Object Status -ne 'Disconnected').Count){throw 'PHYSICAL_OFFLINE_REQUIRED'}
$processes=@(Get-CimInstance Win32_Process|Where-Object{$_.ExecutablePath-like'C:\PaddleCandidate-05\*'-or$_.Name-in@('electron.exe','法律文书脱敏助手.exe','MineruHost.exe','SidecarHost.exe','PathBroker.exe')})
if($processes.Count){throw 'PRODUCT_ALREADY_RUNNING'}
$output=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'WB08虚拟机输出-R4-20261113-第17次'
if(Test-Path -LiteralPath $output){throw 'NEW_OUTPUT_ALREADY_EXISTS'}
if([Security.Principal.WindowsIdentity]::GetCurrent().Name-cne'DESKTOP-NTBK127\小李'-or(Get-Process -Id $PID).SessionId-ne1-or([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'ORDINARY_CONTEXT_REQUIRED'}
if($PSVersionTable.PSVersion.Major-ne5-or$PSVersionTable.PSVersion.Minor-ne1-or[Threading.Thread]::CurrentThread.ApartmentState.ToString()-cne'STA'){throw 'PS51_STA_REQUIRED'}
$policy=Get-ExecutionPolicy;$policies=@(Get-ExecutionPolicy -List|ForEach-Object{[ordered]@{scope=$_.Scope.ToString();policy=$_.ExecutionPolicy.ToString()}})
if($policy.ToString()-cne'Restricted'-or$env:PSExecutionPolicyPreference-or@($policies|Where-Object policy -ne 'Undefined').Count){throw 'POLICY_CONTEXT_CHANGED'}
[ordered]@{status='PRESTART_PASS';run='full17-20261116-01';utc=[DateTime]::UtcNow.ToString('o');network=$network;processes=$processes;output=$output;outputExists=$false;identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;session=(Get-Process -Id $PID).SessionId;policy=$policy.ToString();policies=$policies;processPolicy=$env:PSExecutionPolicyPreference;productStarted=$false;businessCalls=0}

 }
 Initialize-CloseoutDirectoryId
 $directories=@{};$files=@{}
 foreach($d in $config.directories){
  $actual=Dir-Pin $d.path
  if((Normalize-DirectoryId $actual.id)-cne(Normalize-DirectoryId $d.id)-or$actual.sddl-cne$d.sddl){throw ('OLD_DIRECTORY_CHANGED '+$d.path)}
  $directories[$d.path.ToLowerInvariant()]=$actual
 }
 foreach($f in $config.expectedFiles){
  $actual=File-Pin $f.path
  if($actual.bytes-ne$f.bytes-or$actual.sha256-cne$f.sha256){throw ('OLD_FILE_CHANGED '+$f.path)}
  $files[$f.path.ToLowerInvariant()]=$actual
 }
 foreach($root in $config.additionalRoots){
  Assert-Plain $root
  $queue=New-Object 'Collections.Generic.Queue[string]';$queue.Enqueue($root)
  while($queue.Count){
   $dir=$queue.Dequeue();$directories[$dir.ToLowerInvariant()]=Dir-Pin $dir
   foreach($item in @(Get-ChildItem -LiteralPath $dir -Force)){
    if($item.Attributes-band[IO.FileAttributes]::ReparsePoint){throw ('ADDITIONAL_REPARSE '+$item.FullName)}
    if($item.PSIsContainer){$queue.Enqueue($item.FullName)}else{$files[$item.FullName.ToLowerInvariant()]=File-Pin $item.FullName}
   }
  }
 }
 foreach($d in $directories.Values){
  $again=Dir-Pin $d.path
  if((Normalize-DirectoryId $again.id)-cne(Normalize-DirectoryId $d.id)-or$again.sddl-cne$d.sddl){throw ('DIRECTORY_CHANGED_DURING_FREEZE '+$d.path)}
 }
 foreach($f in $files.Values){$again=File-Pin $f.path;if($again.bytes-ne$f.bytes-or$again.sha256-cne$f.sha256){throw ('FILE_CHANGED_DURING_FREEZE '+$f.path)}}
 if(Test-Path -LiteralPath $config.output){throw 'OUTPUT_CREATED_DURING_FREEZE'}
 $result.status='PREFLIGHT_PASS_NO_PRODUCT_START'
 $result.install=$config.install;$result.output=$config.output;$result.outputWasAbsent=$true
 $result.frozenDirectories=@($directories.Values|Sort-Object path)
 $result.protectedFiles=$config.protectedFiles;$result.installPins=$config.installPins;$result.preservedCases=$config.preservedCases
 $result.additionalFrozenFiles=@($files.Values|Sort-Object path)
 $result.additionalRoots=$config.additionalRoots;$result.context=$prestart
 $result.inputSha256='1b6d38e9efdb8f3904bf5d34dceda9f2f54004d686efbf6e0873f27ec04cce2d'
}catch{$result.error=$_.Exception.Message;$result.position=$_.InvocationInfo.PositionMessage;$result.stack=$_.ScriptStackTrace}
$result.finishedUtc=[DateTime]::UtcNow.ToString('o')
Write-NewJson (Join-Path $probeRoot 'result.json') $result
[ordered]@{status=$result.status;error=$result.error;directories=@($result.frozenDirectories).Count;files=@($result.additionalFrozenFiles).Count;productStarted=$false;businessCalls=0}
