param([switch]$DefinitionsOnly, [string]$TestOwnedRoot, [string]$TestProfileName)
$ErrorActionPreference = 'Stop'
$legacyId = '75ed585c6b154765af207a4c275f8a97'
function Assert-LegacyTuple($Intent, [string]$ExpectedRoot, [string]$ExpectedProfile) {
    if ($Intent.schemaVersion -ne 1 -or $Intent.purpose -cne 'WB08Bootstrap' -or
        $Intent.runId -cne '75ed585c6b154765af207a4c275f8a97' -or $Intent.profileName -cne $ExpectedProfile -or
        -not ($Intent.ownedRoot -is [string]) -or -not [IO.Path]::IsPathRooted($Intent.ownedRoot) -or
        -not [StringComparer]::OrdinalIgnoreCase.Equals([IO.Path]::GetFullPath($Intent.ownedRoot), [IO.Path]::GetFullPath($ExpectedRoot))) { throw 'INTENT_IDENTITY' }
}
function Assert-LegacyPlain([string]$Path) {
    $full = [IO.Path]::GetFullPath($Path)
    while ($full) {
        if (Test-Path -LiteralPath $full) {
            if ((Get-Item -LiteralPath $full -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'PATH_REPARSE' }
        }
        $parent = [IO.Path]::GetDirectoryName($full)
        if ($parent -eq $full) { break }; $full = $parent
    }
}
function Get-LegacyCurrentProfileRoot {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent(); $base = $null; $key = $null
    try {
        $sid = $identity.User.Value
        $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine, [Microsoft.Win32.RegistryView]::Registry64)
        $key = $base.OpenSubKey(('SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\' + $sid), $false)
        if ($null -eq $key) { throw 'ACCOUNT_SCOPE_MISMATCH' }
        $profile = $key.GetValue('ProfileImagePath', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
        if (-not ($profile -is [string]) -or [string]::IsNullOrWhiteSpace($profile)) { throw 'ACCOUNT_SCOPE_MISMATCH' }
        $profile = [Environment]::ExpandEnvironmentVariables($profile)
        if ($profile -notmatch '^[A-Za-z]:\\') { throw 'ACCOUNT_SCOPE_MISMATCH' }
        return [IO.Path]::GetFullPath($profile).TrimEnd('\')
    } catch { throw 'ACCOUNT_SCOPE_MISMATCH' }
    finally { if ($key) { $key.Dispose() }; if ($base) { $base.Dispose() }; $identity.Dispose() }
}
function Assert-LegacyAccountScope($RegistryProfile, $EnvironmentLocal, $SystemLocal, [string]$ExpectedRoot) {
    try {
        foreach ($path in @($RegistryProfile, $EnvironmentLocal, $SystemLocal, $ExpectedRoot)) {
            if (-not ($path -is [string]) -or $path -notmatch '^[A-Za-z]:\\') { throw 'ACCOUNT_SCOPE_MISMATCH' }
        }
        $expected = [IO.Path]::GetFullPath($ExpectedRoot).TrimEnd('\')
        $expectedLocal = Join-Path $expected 'AppData\Local'
        if (-not [StringComparer]::OrdinalIgnoreCase.Equals([IO.Path]::GetFullPath($RegistryProfile).TrimEnd('\'), $expected) -or
            -not [StringComparer]::OrdinalIgnoreCase.Equals([IO.Path]::GetFullPath($EnvironmentLocal).TrimEnd('\'), $expectedLocal) -or
            -not [StringComparer]::OrdinalIgnoreCase.Equals([IO.Path]::GetFullPath($SystemLocal).TrimEnd('\'), $expectedLocal)) { throw 'ACCOUNT_SCOPE_MISMATCH' }
    } catch { throw 'ACCOUNT_SCOPE_MISMATCH' }
}
function Assert-LegacyOwnedAccountRoot([string]$OwnedRoot, [string]$ProfileRoot) {
    if (-not [IO.Path]::GetFullPath($OwnedRoot).StartsWith([IO.Path]::GetFullPath($ProfileRoot).TrimEnd('\')+'\', [StringComparison]::OrdinalIgnoreCase)) { throw 'ACCOUNT_SCOPE_MISMATCH' }
}
function Get-LegacyHash([string]$Path) {
    $stream = [IO.File]::OpenRead($Path); $algorithm = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($algorithm.ComputeHash($stream))).Replace('-','').ToLowerInvariant() }
    finally { $algorithm.Dispose(); $stream.Dispose() }
}
function Assert-LegacyFile([string]$Path, [long]$Bytes, [string]$Hash) {
    Assert-LegacyPlain $Path
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { throw 'COPY_MISSING' }
    if ((Get-Item -LiteralPath $Path).Length -ne $Bytes -or (Get-LegacyHash $Path) -cne $Hash) { throw 'HASH_MISMATCH' }
}
function Assert-LegacyTree([string]$Root, [object[]]$Entries) {
    Assert-LegacyPlain $Root
    if (@($Entries).Count -ne 35) { throw 'MANIFEST_INVALID' }
    $expected = @{}
    foreach ($entry in $Entries) {
        if ($entry.path -notmatch '^[A-Za-z0-9_.-]+$' -or $entry.path -in @('.', '..') -or $expected.ContainsKey($entry.path) -or
            $entry.sha256 -cnotmatch '^[a-f0-9]{64}$' -or $entry.bytes -lt 0) { throw 'MANIFEST_INVALID' }
        $expected[$entry.path] = $true
        Assert-LegacyFile (Join-Path $Root ('runtime\python\' + $entry.path)) $entry.bytes $entry.sha256
    }
    Assert-LegacyFile (Join-Path $Root 'phase.py') 3317 'a17cf015ea81eb4b8aff4856942b1fa182e8f9f414c57afb42022513eb50f5ee'
    Assert-LegacyFile (Join-Path $Root 'deny-probe.py') 148 'd0f099c48b57a4baf0c6b916e3b32ce3f155632744d07225ad5149e9a47057f6'
    $sentinel = Join-Path $Root 'outside-sentinel\sentinel.bin'
    Assert-LegacyPlain $sentinel
    if (-not (Test-Path -LiteralPath $sentinel -PathType Leaf) -or (Get-Item -LiteralPath $sentinel).Length -ne 6 -or [BitConverter]::ToString([IO.File]::ReadAllBytes($sentinel)) -cne '01-03-05-07-09-0B') { throw 'SENTINEL_MISMATCH' }
    $queue = New-Object 'Collections.Generic.Queue[string]'; $queue.Enqueue($Root); $count = 0; $files = 0
    while ($queue.Count) {
        foreach ($item in Get-ChildItem -LiteralPath $queue.Dequeue() -Force) {
            $count++; if ($count -gt 256) { throw 'TREE_LIMIT' }
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'PATH_REPARSE' }
            $relative = $item.FullName.Substring($Root.TrimEnd('\').Length + 1)
            if ($item.PSIsContainer) {
                if ($relative -notin @('runtime','runtime\python','outside-sentinel')) { throw 'TREE_UNEXPECTED' }; $queue.Enqueue($item.FullName)
            } else {
                $files++
                if ($relative -in @('phase.py','deny-probe.py','outside-sentinel\sentinel.bin')) { continue }
                if ($relative -notmatch '^runtime\\python\\([^\\]+)$' -or -not $expected.ContainsKey($Matches[1])) { throw 'TREE_UNEXPECTED' }
            }
        }
    }
    if ($files -ne 38) { throw 'COPY_SET_MISMATCH' }
}
function Get-LegacyProcessCount([object[]]$Processes, [string]$ExpectedPython) {
    $count = 0
    foreach ($process in $Processes) {
        if ([string]::IsNullOrWhiteSpace($process.ExecutablePath) -or -not [IO.Path]::IsPathRooted($process.ExecutablePath)) { throw 'PROCESS_UNVERIFIED' }
        try { $path = [IO.Path]::GetFullPath($process.ExecutablePath) } catch { throw 'PROCESS_UNVERIFIED' }
        if ([StringComparer]::OrdinalIgnoreCase.Equals($path, $ExpectedPython)) { $count++ }
    }
    return $count
}
function Assert-LegacyMoniker($Moniker, [string]$Profile) {
    if ($null -ne $Moniker -and (-not ($Moniker -is [string]) -or -not [StringComparer]::OrdinalIgnoreCase.Equals($Moniker, $Profile))) { throw 'PROFILE_IDENTITY' }
}
function Get-LegacyMap([string]$Sid, [string]$Profile) {
    $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey(('Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppContainer\Mappings\' + $Sid), $false)
    try {
        if ($null -eq $key) { return $false }
        $moniker = $key.GetValue('Moniker', $null)
        Assert-LegacyMoniker $moniker $Profile
        return $true
    } finally { if ($null -ne $key) { $key.Dispose() } }
}
if ($DefinitionsOnly) { return }

$helperDirectory = if ($env:WB08_BOOTSTRAP_DIR) { $env:WB08_BOOTSTRAP_DIR } else { $PSScriptRoot }
$helperRoot = [IO.Path]::GetFullPath($helperDirectory)
$local = [bool]$TestOwnedRoot
$ownedRoot = 'C:\Users\T\Desktop\测试 v3\owned-run-75ed585c6b154765af207a4c275f8a97'
$profile = 'T011-75ed585c6b154765af207a4c275f8a97'
$output = Join-Path $helperRoot ('WB08-bootstrap-cleanup-' + $legacyId + '.json')
$report = [ordered]@{schemaVersion=1;purpose='WB08BootstrapCleanup';runId=$legacyId;localSynthetic=$local;status='incomplete';failureCode=$null;
    cleanupComplete=$false;accountScopeVerified=$false;profileResult='unverified';profileDirectoryResult='unverified';ownedRootResult='retained';deriveHResult=$null;folderHResult=$null;deleteHResult=$null;ownedProcessCount=$null;
    originalRuntimeTouched=$false;otherProcessesKilled=$false;aclRestorationAsserted=$false;caseAccessed=$false}
$exitCode = 1
try {
    if ($local) {
        if (-not $TestProfileName -or $TestProfileName -cnotmatch '^T011-[a-f0-9]{32}$') { throw 'TEST_SCOPE' }
        $ownedRoot = [IO.Path]::GetFullPath($TestOwnedRoot); $profile = $TestProfileName
        if (-not $ownedRoot.StartsWith($helperRoot.TrimEnd('\')+'\', [StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetFileName($ownedRoot) -cne ('owned-run-'+$legacyId)) { throw 'TEST_SCOPE' }
    } elseif ($TestProfileName) { throw 'TEST_SCOPE' }
    $currentProfile = Get-LegacyCurrentProfileRoot
    $expectedProfile = if ($local) { $currentProfile } else { 'C:\Users\T' }
    Assert-LegacyAccountScope $currentProfile $env:LOCALAPPDATA ([Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)) $expectedProfile
    Assert-LegacyOwnedAccountRoot $ownedRoot $expectedProfile
    if ($local) { Assert-LegacyOwnedAccountRoot $helperRoot $expectedProfile }
    Assert-LegacyPlain $expectedProfile; Assert-LegacyPlain $env:LOCALAPPDATA
    $report.accountScopeVerified = $true
    $legacyFolder = [IO.Path]::GetDirectoryName($ownedRoot)
    Assert-LegacyPlain $legacyFolder; Assert-LegacyPlain $ownedRoot
    if ($ownedRoot.IndexOf('\.runtime\', [StringComparison]::OrdinalIgnoreCase) -ge 0) { throw 'ORIGINAL_RUNTIME_TARGET' }
    $manifestPath = Join-Path $legacyFolder 'runtime-manifest.json'
    Assert-LegacyFile $manifestPath 8626 'ed947b54a7fe77313b133ab0ece66b85994f3ee48a3485441573545e210891a4'
    $manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $intentPath = Join-Path $legacyFolder ('WB08-bootstrap-intent-'+$legacyId+'.json')
    $oldReportPath = Join-Path $legacyFolder ('WB08-bootstrap-'+$legacyId+'.json')
    Assert-LegacyPlain $intentPath; Assert-LegacyPlain $oldReportPath
    $intent = Get-Content -LiteralPath $intentPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $oldReport = Get-Content -LiteralPath $oldReportPath -Raw -Encoding UTF8 | ConvertFrom-Json
    Assert-LegacyTuple $intent $ownedRoot $profile; Assert-LegacyTuple $oldReport $ownedRoot $profile
    if (@($oldReport.copiedFiles).Count -ne 35) { throw 'COPY_REPORT_MISMATCH' }
    foreach ($entry in $manifest.entries) {
        $rows = @($oldReport.copiedFiles | Where-Object path -ceq $entry.path)
        if ($rows.Count -ne 1 -or $rows[0].bytes -ne $entry.bytes -or $rows[0].sha256 -cne $entry.sha256) { throw 'COPY_REPORT_MISMATCH' }
    }
    $assetPath = Join-Path $legacyFolder 'asset-contract.json'; Assert-LegacyPlain $assetPath
    $assets = Get-Content -LiteralPath $assetPath -Raw -Encoding UTF8 | ConvertFrom-Json
    foreach ($pin in @(@('phase.py',3317,'a17cf015ea81eb4b8aff4856942b1fa182e8f9f414c57afb42022513eb50f5ee'), @('deny-probe.py',148,'d0f099c48b57a4baf0c6b916e3b32ce3f155632744d07225ad5149e9a47057f6'))) {
        $rows=@($assets.assets | Where-Object path -ceq $pin[0]); if ($rows.Count -ne 1 -or $rows[0].bytes -ne $pin[1] -or $rows[0].sha256 -cne $pin[2]) { throw 'ASSET_IDENTITY' }
    }
    $rootExists = Test-Path -LiteralPath $ownedRoot -PathType Container
    if ($rootExists) { Assert-LegacyTree $ownedRoot @($manifest.entries) }
    $expectedPython = Join-Path $ownedRoot 'runtime\python\python.exe'
    $report.ownedProcessCount = Get-LegacyProcessCount @(Get-CimInstance Win32_Process -Filter "Name = 'python.exe'") $expectedPython
    if ($report.ownedProcessCount) { throw 'OWNED_PROCESS_LIVE' }
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class Wb08LegacyProfileCleanup {
 [DllImport("userenv.dll",CharSet=CharSet.Unicode)] public static extern int DeriveAppContainerSidFromAppContainerName(string name,out IntPtr sid);
 [DllImport("userenv.dll",CharSet=CharSet.Unicode)] public static extern int DeleteAppContainerProfile(string name);
 [DllImport("userenv.dll",CharSet=CharSet.Unicode)] public static extern int GetAppContainerFolderPath(string sid,out IntPtr path);
 [DllImport("advapi32.dll")] public static extern IntPtr FreeSid(IntPtr sid);
}
'@ -ErrorAction Stop 2>$null
    $sidPointer=[IntPtr]::Zero; $folderPointer=[IntPtr]::Zero
    try {
        $report.deriveHResult=[Wb08LegacyProfileCleanup]::DeriveAppContainerSidFromAppContainerName($profile,[ref]$sidPointer)
        if ($report.deriveHResult -lt 0 -or $sidPointer -eq [IntPtr]::Zero) { throw 'PROFILE_DERIVE' }
        $sid=(New-Object Security.Principal.SecurityIdentifier($sidPointer)).Value
        $wasPresent=Get-LegacyMap $sid $profile
        $packageRoot=[IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'Packages'))
        $allowed=@((Join-Path $packageRoot $profile),(Join-Path $packageRoot $sid))
        $storagePaths=@($allowed)
        if ($wasPresent) {
            $report.folderHResult=[Wb08LegacyProfileCleanup]::GetAppContainerFolderPath($sid,[ref]$folderPointer)
            if ($report.folderHResult -lt 0 -or $folderPointer -eq [IntPtr]::Zero) { throw 'PROFILE_STORAGE_UNKNOWN' }
            $profileFolder=[IO.Path]::GetFullPath([Runtime.InteropServices.Marshal]::PtrToStringUni($folderPointer))
            if (-not @($allowed | Where-Object { $profileFolder.Equals($_,[StringComparison]::OrdinalIgnoreCase) -or $profileFolder.StartsWith($_+'\',[StringComparison]::OrdinalIgnoreCase) }).Count) { throw 'PROFILE_STORAGE_SCOPE' }
            $storagePaths+= $profileFolder
        }
        foreach ($path in $storagePaths) { Assert-LegacyPlain $path }
        $report.deleteHResult=[Wb08LegacyProfileCleanup]::DeleteAppContainerProfile($profile)
        if ($report.deleteHResult -lt 0) { throw 'PROFILE_DELETE' }
        if (Get-LegacyMap $sid $profile) { throw 'PROFILE_MAP_REMAINS' }
        $report.profileResult=if($wasPresent){'removed'}else{'already-absent'}
        foreach ($path in $storagePaths) { if (Test-Path -LiteralPath $path) { throw 'PROFILE_STORAGE_REMAINS' } }
        $report.profileDirectoryResult='confirmed-absent'
    } finally {
        if($folderPointer-ne[IntPtr]::Zero){[Runtime.InteropServices.Marshal]::FreeCoTaskMem($folderPointer)}
        if($sidPointer-ne[IntPtr]::Zero){$null=[Wb08LegacyProfileCleanup]::FreeSid($sidPointer)}
    }
    if ($rootExists) {
        Assert-LegacyTree $ownedRoot @($manifest.entries)
        $resolved=(Resolve-Path -LiteralPath $ownedRoot).Path
        if (-not [StringComparer]::OrdinalIgnoreCase.Equals($resolved,$ownedRoot)) { throw 'CLEANUP_BOUNDARY' }
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
    if (Test-Path -LiteralPath $ownedRoot) { throw 'OWNED_ROOT_REMAINS' }
    $report.ownedRootResult=if($rootExists){'removed'}else{'already-absent'}
    $report.cleanupComplete=$true; $report.status='cleanup-complete'; $exitCode=0
} catch {
    $known=@('ACCOUNT_SCOPE_MISMATCH','INTENT_IDENTITY','PATH_REPARSE','COPY_MISSING','HASH_MISMATCH','MANIFEST_INVALID','SENTINEL_MISMATCH','TREE_LIMIT','TREE_UNEXPECTED','COPY_SET_MISMATCH','PROCESS_UNVERIFIED','PROFILE_IDENTITY','TEST_SCOPE','ORIGINAL_RUNTIME_TARGET','COPY_REPORT_MISMATCH','ASSET_IDENTITY','OWNED_PROCESS_LIVE','PROFILE_DERIVE','PROFILE_STORAGE_UNKNOWN','PROFILE_STORAGE_SCOPE','PROFILE_DELETE','PROFILE_MAP_REMAINS','PROFILE_STORAGE_REMAINS','CLEANUP_BOUNDARY','OWNED_ROOT_REMAINS')
    $report.failureCode=if($known-ccontains$_.Exception.Message){$_.Exception.Message}else{'CLEANUP_UNVERIFIED'}
    $report['exceptionHResult']=[int]$_.Exception.HResult
}
[IO.File]::WriteAllText($output,($report|ConvertTo-Json -Depth 5),[Text.UTF8Encoding]::new($false))
Write-Output ('本轮临时资源清理：'+$report.status+'；结果文件：'+[IO.Path]::GetFileName($output))
exit $exitCode
