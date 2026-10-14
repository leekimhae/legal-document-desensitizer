param([string]$Collector,[string]$FixtureRoot)
$ErrorActionPreference='Stop'
# Match the delivered launcher's explicit UTF8 ScriptBlock loading, but define
# helpers only. Windows PowerShell 5.1 must not guess this UTF8 source as ANSI.
. ([scriptblock]::Create((Get-Content -LiteralPath $Collector -Raw -Encoding UTF8))) -DefinitionsOnly
$valid=New-Object byte[] 512
$valid[0]=0x4d;$valid[1]=0x5a
[BitConverter]::GetBytes([uint32]128).CopyTo($valid,60)
[BitConverter]::GetBytes([uint32]0x4550).CopyTo($valid,128)
[BitConverter]::GetBytes([uint16]0x8664).CopyTo($valid,132)
[BitConverter]::GetBytes([uint16]240).CopyTo($valid,148)
[BitConverter]::GetBytes([uint16]0x20b).CopyTo($valid,152)
$valid[154]=14;$valid[155]=42
$pe=Get-StaticPe $valid
$invalids=@([byte[]]@(0,1),[byte[]]$valid.Clone(),[byte[]]$valid.Clone())
$invalids[1][0]=0
[BitConverter]::GetBytes([uint32]::MaxValue).CopyTo($invalids[2],60)
$invalidRejected=@();foreach($invalid in $invalids){try{Get-StaticPe $invalid|Out-Null;$invalidRejected+=$false}catch{$invalidRejected+=($_.Exception.Message-ceq'PE_INVALID')}}
$file=Join-Path $FixtureRoot 'c10.dll';[IO.File]::WriteAllBytes($file,$valid)
$present=Get-InventoryFile $file 'torch-lib' 'c10.dll'
$large=Get-InventoryFile $file 'torch-lib' 'c10.dll' 64
$missing=Get-InventoryFile (Join-Path $FixtureRoot 'missing.dll') 'torch-lib' 'c10.dll'
$directory=Get-InventoryFile $FixtureRoot 'torch-lib' 'c10.dll'
$bad=Join-Path $FixtureRoot 'bad.dll';[IO.File]::WriteAllBytes($bad,[byte[]]@(0,1,2))
$invalidFile=Get-InventoryFile $bad 'torch-lib' 'c10.dll'
$holder=[IO.File]::Open($file,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::None)
try{$unavailable=Get-InventoryFile $file 'torch-lib' 'c10.dll'}finally{$holder.Dispose()}
$linkTarget=Join-Path $FixtureRoot 'reparse-target';[IO.Directory]::CreateDirectory($linkTarget)|Out-Null
[IO.File]::WriteAllBytes((Join-Path $linkTarget 'c10.dll'),$valid)
$junction=Join-Path $FixtureRoot 'junction';New-Item -ItemType Junction -Path $junction -Target $linkTarget|Out-Null
$reparse=Get-InventoryFile (Join-Path $junction 'c10.dll') 'torch-lib' 'c10.dll'
$hardlink=Join-Path $FixtureRoot 'hard-c10.dll';New-Item -ItemType HardLink -Path $hardlink -Target $file|Out-Null
$hardlinkFile=Get-InventoryFile $hardlink 'torch-lib' 'c10.dll'
$rows=@(Get-InventoryRows (Join-Path $FixtureRoot 'fake-install') (Join-Path $FixtureRoot 'fake-windows'))
$script:registryCalls=@()
$reader={param($Subkey,$Fields)
 $script:registryCalls+=@{subkey=$Subkey;fields=@($Fields)}
 return @{CurrentMajorVersionNumber=10;CurrentMinorVersionNumber=0;CurrentBuildNumber='18362';UBR=418;
  DisplayVersion='22H2';ReleaseId='1903';Installed=1;Version='v14.42.34433.0';Major=14;Minor=42;Bld=34433;Rbld=0;ComputerName='PRIVATE HOST';Private='PRIVATE PATH'}
}
$os=Get-RegistryInventory 'os' $reader;$vc=Get-RegistryInventory 'vc-x64' $reader
$registryFailed=Get-RegistryInventory 'os' {param($Subkey,$Fields)throw 'PRIVATE EXCEPTION PATH'}
$registryMissing=Get-RegistryInventory 'vc-x64' {param($Subkey,$Fields)return $null}
$registryBadValues=Get-RegistryInventory 'os' {param($Subkey,$Fields)return @{CurrentMajorVersionNumber=-1;CurrentBuildNumber='PRIVATE';UBR='PRIVATE';DisplayVersion='PRIVATE';ComputerName='PRIVATE'}}
$registryLongVersion=Get-RegistryInventory 'vc-x64' {param($Subkey,$Fields)return @{Installed=1;Version=('v'+('1'*65)+'.0')}}
$binding=@{bytes=$present.bytes;sha256=$present.sha256;directImports=@('KERNEL32.dll','VCRUNTIME140.dll');delayImports=@()}
$matched=Get-C10Binding $present $binding
$wrongBinding=@{bytes=$present.bytes;sha256=('0'*64);directImports=@('PRIVATE');delayImports=@('PRIVATE')}
$mismatched=Get-C10Binding $present $wrongBinding
$notPresent=Get-C10Binding $missing $binding
$reportValue=@{schemaVersion=1;scope='fixture'};$runId='0123456789abcdef0123456789abcdef'
$reportLeaf=Write-InventoryReport $FixtureRoot $runId $reportValue
$report=Get-Content -LiteralPath (Join-Path $FixtureRoot $reportLeaf) -Raw -Encoding UTF8|ConvertFrom-Json
$overwriteRejected=$false;try{Write-InventoryReport $FixtureRoot $runId $reportValue|Out-Null}catch{$overwriteRejected=$true}
$scopeRejected=$false;try{Write-InventoryReport $FixtureRoot '../escape' $reportValue|Out-Null}catch{$scopeRejected=($_.Exception.Message-ceq'REPORT_SCOPE')}
$reportReparseRejected=$false;try{Write-InventoryReport $junction ('1'*32) $reportValue|Out-Null}catch{$reportReparseRejected=$true}
$boundRejected=$false;try{Write-InventoryReport $FixtureRoot ('2'*32) @{blob=('x'*131073)}|Out-Null}catch{$boundRejected=($_.Exception.Message-ceq'REPORT_BOUND')}
$fakeInstall=Join-Path $FixtureRoot 'fake-install';$fakeWindows=Join-Path $FixtureRoot 'fake-windows';$outputScopeRejected=@()
foreach($candidate in @($fakeInstall,$fakeWindows,(Join-Path $fakeInstall 'nested'),(Join-Path $fakeWindows 'nested'),$fakeInstall.ToUpperInvariant(),(Join-Path $fakeWindows.ToUpperInvariant() 'nested'))){
 try{Assert-InventoryOutputScope $candidate $fakeInstall $fakeWindows;$outputScopeRejected+=$false}catch{$outputScopeRejected+=($_.Exception.Message-ceq'OUTPUT_SCOPE')}
}
$outputSimilarPrefixesAllowed=$true;foreach($candidate in @(($fakeInstall+'-other'),($fakeWindows+'-other'))){
 try{Assert-InventoryOutputScope $candidate $fakeInstall $fakeWindows}catch{$outputSimilarPrefixesAllowed=$false}
}
[ordered]@{pe=$pe;invalidRejected=$invalidRejected;present=$present;large=$large;missing=$missing;
 directory=$directory;invalidFile=$invalidFile;unavailable=$unavailable;reparse=$reparse;hardlink=$hardlinkFile;
 rows=$rows;registryCalls=$script:registryCalls;os=$os;vc=$vc;registryFailed=$registryFailed;registryMissing=$registryMissing;
 registryBadValues=$registryBadValues;registryLongVersion=$registryLongVersion;matched=$matched;mismatched=$mismatched;notPresent=$notPresent;
 reportLeaf=$reportLeaf;report=$report;overwriteRejected=$overwriteRejected;scopeRejected=$scopeRejected;
 reportReparseRejected=$reportReparseRejected;boundRejected=$boundRejected;outputScopeRejected=$outputScopeRejected;
 outputSimilarPrefixesAllowed=$outputSimilarPrefixesAllowed}|ConvertTo-Json -Depth 12 -Compress
