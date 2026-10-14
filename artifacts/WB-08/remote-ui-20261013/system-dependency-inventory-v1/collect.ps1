param([switch]$DefinitionsOnly)
$ErrorActionPreference='Stop'
function Assert-InventoryPlain([string]$Path){
 $p=[IO.Path]::GetFullPath($Path);for($i=0;$p-and$i-lt128;$i++){if(Test-Path -LiteralPath $p){$item=Get-Item -LiteralPath $p -Force;if($item.Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'PATH_REPARSE'}};$parent=[IO.Path]::GetDirectoryName($p);if($parent-eq$p){return};$p=$parent};if($p){throw 'PATH_SCOPE'}
}
function Get-StaticPe([byte[]]$Bytes){
 if($Bytes.Length-lt64-or[BitConverter]::ToUInt16($Bytes,0)-ne0x5a4d){throw 'PE_INVALID'};$offset=[BitConverter]::ToUInt32($Bytes,60)
 if($offset-gt($Bytes.Length-26)-or[BitConverter]::ToUInt32($Bytes,[int]$offset)-ne0x4550){throw 'PE_INVALID'};$optional=[int]$offset+24;$size=[BitConverter]::ToUInt16($Bytes,[int]$offset+20)
 if($size-lt96-or$optional+$size-gt$Bytes.Length){throw 'PE_INVALID'};$magic=[BitConverter]::ToUInt16($Bytes,$optional);if($magic-ne0x10b-and$magic-ne0x20b){throw 'PE_INVALID'};if($magic-eq0x20b-and$size-lt112){throw 'PE_INVALID'}
 $machine=[BitConverter]::ToUInt16($Bytes,[int]$offset+4);$name=switch($machine){0x8664{'AMD64'};0x14c{'I386'};0xaa64{'ARM64'};default{'other'}}
 return [ordered]@{machine=$name;machineCode=('0x{0:x4}'-f$machine);peKind=if($magic-eq0x20b){'PE32+'}else{'PE32'};linkerVersion=('{0}.{1}'-f$Bytes[$optional+2],$Bytes[$optional+3])}
}
function Get-InventoryFile([string]$Path,[string]$Location,[string]$Leaf,[long]$MaxBytes=67108864){
 $row=[ordered]@{location=$Location;leaf=$Leaf;state='read-unavailable';bytes=$null;sha256=$null;fileVersion=$null;pe=$null};$stream=$null;$hash=$null
 try{Assert-InventoryPlain $Path;if(-not(Test-Path -LiteralPath $Path)){$row.state='missing';return $row};$item=Get-Item -LiteralPath $Path -Force
  if($item.PSIsContainer){$row.state='not-file';return $row};$row.bytes=[long]$item.Length;if($MaxBytes-lt1-or$MaxBytes-gt67108864){throw 'FILE_BOUND'};if($row.bytes-gt$MaxBytes){$row.state='too-large';return $row}
  $stream=[IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read);if($stream.Length-ne$row.bytes){throw 'FILE_CHANGED'}
  $hash=[Security.Cryptography.SHA256]::Create();$row.sha256=([BitConverter]::ToString($hash.ComputeHash($stream))).Replace('-','').ToLowerInvariant();$stream.Position=0
  # PE metadata is read as data; the DLL is never loaded. Header reads are bounded.
  $header=New-Object byte[] ([int][Math]::Min($stream.Length,1048576));$read=0;while($read-lt$header.Length){$n=$stream.Read($header,$read,$header.Length-$read);if($n-eq0){throw 'FILE_CHANGED'};$read+=$n}
  try{$row.pe=Get-StaticPe $header}catch{$row.state='invalid-pe';return $row}
  $version=[Diagnostics.FileVersionInfo]::GetVersionInfo($Path);if(-not[string]::IsNullOrWhiteSpace($version.FileVersion)){$row.fileVersion=('{0}.{1}.{2}.{3}'-f$version.FileMajorPart,$version.FileMinorPart,$version.FileBuildPart,$version.FilePrivatePart)};$row.state='present'
 }catch{if($_.Exception.Message-ceq'PATH_REPARSE'){$row.state='path-reparse'}}finally{if($hash){$hash.Dispose()};if($stream){$stream.Dispose()}}
 return $row
}
function Get-InventoryRows([string]$InstallRoot,[string]$WindowsRoot){
 $rows=@();foreach($leaf in @('msvcp140.dll','vcruntime140.dll','vcruntime140_1.dll','ucrtbase.dll','kernel32.dll','kernelbase.dll','advapi32.dll','dbghelp.dll')){$rows+=[ordered]@{location='system32';leaf=$leaf;path=Join-Path (Join-Path $WindowsRoot 'System32') $leaf}}
 foreach($scope in @(@{location='portable-python';relative='.runtime/python'},@{location='mineru-python';relative='.runtime/mineru-3.4.5-cpu/python'},@{location='torch-lib';relative='.runtime/mineru-3.4.5-cpu/packages/torch/lib'})){
  foreach($leaf in @('msvcp140.dll','vcruntime140.dll','vcruntime140_1.dll')){$rows+=[ordered]@{location=$scope.location;leaf=$leaf;path=Join-Path (Join-Path $InstallRoot $scope.relative) $leaf}}
 };$rows+=[ordered]@{location='torch-lib';leaf='c10.dll';path=Join-Path (Join-Path $InstallRoot '.runtime/mineru-3.4.5-cpu/packages/torch/lib') 'c10.dll'};return $rows
}
function Get-RegistryInventory([ValidateSet('os','vc-x64')][string]$Kind,[scriptblock]$Reader){
 $key=if($Kind-eq'os'){'SOFTWARE\Microsoft\Windows NT\CurrentVersion'}else{'SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64'}
 $fields=if($Kind-eq'os'){@('CurrentMajorVersionNumber','CurrentMinorVersionNumber','CurrentBuildNumber','UBR','DisplayVersion','ReleaseId')}else{@('Installed','Version','Major','Minor','Bld','Rbld')}
 $row=[ordered]@{state='read-unavailable';values=[ordered]@{}};if(-not$Reader){$Reader={param($Subkey,$Fields)
  $base=$null;$registry=$null;try{$base=[Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine,[Microsoft.Win32.RegistryView]::Registry64);$registry=$base.OpenSubKey($Subkey,$false);if(-not$registry){return $null};$v=@{};foreach($field in $Fields){$v[$field]=$registry.GetValue($field,$null,[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)};return $v}finally{if($registry){$registry.Dispose()};if($base){$base.Dispose()}}
 }}
 try{$raw=&$Reader $key $fields;if($null-eq$raw){$row.state='missing';return $row};foreach($field in $fields){$value=$raw[$field];$safe=$null
  if($field-eq'CurrentBuildNumber'){if($value-is[string]-and$value.Length-le64-and$value-match'^\d{1,6}$'){$safe=$value}}
  elseif($field-eq'Version'){if($value-is[string]-and$value.Length-le64-and$value-match'^v?\d+(\.\d+){1,4}$'){$safe=$value}}
  elseif($field-eq'DisplayVersion'-or$field-eq'ReleaseId'){if($value-is[string]-and$value.Length-le64-and$value-match'^(\d{2}H[12]|\d{4})$'){$safe=$value}}
  elseif(($value-is[int]-or$value-is[long]-or$value-is[uint32])-and$value-ge0-and$value-le2147483647){$safe=[long]$value}
  $row.values[$field]=$safe
 };$row.state='present'}catch{$row.state='read-unavailable';$row.values=[ordered]@{}};return $row
}
function Get-C10Binding($FileRow,$Binding){
 $same=$FileRow.state-ceq'present'-and$FileRow.bytes-eq$Binding.bytes-and$FileRow.sha256-ceq$Binding.sha256
 return [ordered]@{identityMatched=[bool]$same;importsFromContract=[bool]$same;directImports=@(if($same){$Binding.directImports});delayImports=@(if($same){$Binding.delayImports});limitation='Known static imports are reported only for the exact fixed c10 bytes; this is not loader resolution or initialization.'}
}
function Assert-InventoryOutputScope([string]$Helper,[string]$InstallRoot,[string]$WindowsRoot){
 $h=[IO.Path]::GetFullPath($Helper).TrimEnd('\');foreach($root in @($InstallRoot,$WindowsRoot)){$p=[IO.Path]::GetFullPath($root).TrimEnd('\');if([StringComparer]::OrdinalIgnoreCase.Equals($h,$p)-or$h.StartsWith($p+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'OUTPUT_SCOPE'}}
}
function Write-InventoryReport([string]$Helper,[string]$RunId,$Value){
 Assert-InventoryOutputScope $Helper 'C:\Users\T\Desktop\WB08验收\法律文书脱敏助手-便携版' ([Environment]::GetFolderPath([Environment+SpecialFolder]::Windows))
 if($RunId-cnotmatch'^[a-f0-9]{32}$'){throw 'REPORT_SCOPE'};Assert-InventoryPlain $Helper;if(-not(Test-Path -LiteralPath $Helper -PathType Container)){throw 'REPORT_SCOPE'}
 $leaf='WB08-system-dependency-inventory-'+$RunId+'.json';$path=Join-Path $Helper $leaf;Assert-InventoryPlain $path;$stream=$null
 try{$bytes=[Text.UTF8Encoding]::new($false).GetBytes(($Value|ConvertTo-Json -Depth 12));if($bytes.Length-gt131072){throw 'REPORT_BOUND'};$stream=[IO.File]::Open($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);$stream.Write($bytes,0,$bytes.Length);$stream.Flush()}finally{if($stream){$stream.Dispose()}};return $leaf
}
if($DefinitionsOnly){return}
Write-Host 'Phase: static inventory preflight'
$helper=if($env:WB08_SYSTEM_INVENTORY_DIR){[IO.Path]::GetFullPath($env:WB08_SYSTEM_INVENTORY_DIR).TrimEnd('\')}else{[IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\')}
$report=[ordered]@{schemaVersion=1;purpose='WB08SystemDependencyInventory';toolVersion='v1';atUtc=[DateTime]::UtcNow.ToString('o');status='not-collected';failureCode=$null;is64BitPowerShell=[Environment]::Is64BitProcess;is64BitOperatingSystem=[Environment]::Is64BitOperatingSystem;contractSha256=$null;os=$null;vcX64=$null;files=@();c10=$null;productExecuted=$false;dllLoaded=$false;pythonExecuted=$false;nativeProfileExecuted=$false;modelExecuted=$false;productModified=$false;loaderResolutionVerified=$false;functionalAcceptance=$false;distributionAllowed=$false;productionReady=$false}
$exit=1
try{
 Assert-InventoryPlain $helper;if(-not$report.is64BitPowerShell-or-not$report.is64BitOperatingSystem){throw 'X64_REQUIRED'}
 $contractPath=Join-Path $helper 'contract.json';Assert-InventoryPlain $contractPath;if((Get-Item -LiteralPath $contractPath).Length-gt16384){throw 'CONTRACT_INVALID'};$contract=Get-Content -LiteralPath $contractPath -Raw -Encoding UTF8|ConvertFrom-Json
 if($contract.purpose-cne'WB08SystemDependencyInventory'-or$contract.toolVersion-cne'v1'-or$contract.c10.bytes-ne1081344-or$contract.c10.sha256-cne'7871e7c40fb907c75ab8a26e8fd243d58c2664965b9a768adad348dc5b090f86'-or$contract.maxFileBytes-ne67108864){throw 'CONTRACT_INVALID'}
 $knownImports=@('ADVAPI32.dll','KERNEL32.dll','MSVCP140.dll','dbghelp.dll','VCRUNTIME140.dll','VCRUNTIME140_1.dll');foreach($kind in @('runtime','convert','string','math','heap','stdio','time','environment','locale')){$knownImports+='api-ms-win-crt-'+$kind+'-l1-1-0.dll'}
 if([string]::Join('|',@($contract.c10.directImports))-cne[string]::Join('|',$knownImports)-or@($contract.c10.delayImports).Count-ne0){throw 'CONTRACT_INVALID'}
 $algorithm=[Security.Cryptography.SHA256]::Create();try{$report.contractSha256=([BitConverter]::ToString($algorithm.ComputeHash([IO.File]::ReadAllBytes($contractPath)))).Replace('-','').ToLowerInvariant()}finally{$algorithm.Dispose()}
 $install='C:\Users\T\Desktop\WB08验收\法律文书脱敏助手-便携版';$windows=[Environment]::GetFolderPath([Environment+SpecialFolder]::Windows);if($windows-notmatch'^[A-Za-z]:\\'){throw 'SYSTEM_ROOT_UNVERIFIED'};Assert-InventoryPlain $install;Assert-InventoryPlain $windows
 Write-Host 'Phase: fixed OS and VC registry metadata';$report.os=Get-RegistryInventory 'os';$report.vcX64=Get-RegistryInventory 'vc-x64'
 Write-Host 'Phase: fixed DLL metadata (no DLL execution)';foreach($row in (Get-InventoryRows $install $windows)){$report.files+=Get-InventoryFile $row.path $row.location $row.leaf}
 $c10=@($report.files|Where-Object {$_.location-ceq'torch-lib'-and$_.leaf-ceq'c10.dll'});if($c10.Count-ne1){throw 'COLLECTION_SCOPE'};$report.c10=Get-C10Binding $c10[0] $contract.c10;$report.status='collected';$exit=0
}catch{$report.status='stopped';$allowed=@('X64_REQUIRED','PATH_REPARSE','PATH_SCOPE','CONTRACT_INVALID','SYSTEM_ROOT_UNVERIFIED','COLLECTION_SCOPE');$report.failureCode=if($allowed-ccontains$_.Exception.Message){$_.Exception.Message}else{'COLLECTION_UNAVAILABLE'}}
try{$leaf=Write-InventoryReport $helper ([Guid]::NewGuid().ToString('N')) $report;Write-Host ('Report: '+$leaf);Write-Host 'Inventory only; no functional acceptance or loader resolution was tested.'}catch{if($_.Exception.Message-ceq'OUTPUT_SCOPE'){Write-Host 'Stopped: OUTPUT_SCOPE; report was not written.'}else{Write-Host 'Stopped: report write unavailable'};$exit=1}
exit $exit
