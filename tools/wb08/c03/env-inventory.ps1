[CmdletBinding()]
param([string]$InstallRoot, [string]$RunRoot, [string]$CaseRoot)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../set-target-app-network.ps1') # Load existing path functions. The legacy entry does not run when dot-sourced.

function Get-C03Path([string]$Path) {
    if ($Path -notmatch '^[A-Za-z]:\\[^:]+$' -or $Path -match '[*?%<>|"]|(^|\\)\.{1,2}(\\|$)') {
        throw 'C03_ABSOLUTE_LOCAL_PATH_REQUIRED'
    }
    $full = [IO.Path]::GetFullPath($Path).TrimEnd('\')
    if ([IO.DriveInfo]::new($full.Substring(0, 3)).DriveType -ne [IO.DriveType]::Fixed) { throw 'C03_FIXED_VOLUME_REQUIRED' }
    $physical = Get-WB08PhysicalPathIdentity $full
    # The volume GUID omits the DOS drive letter. The long suffix must still
    # match to rule out substituted subdirectory drives and DOS short aliases.
    if (-not $physical.EndsWith($full.Substring(2), [StringComparison]::OrdinalIgnoreCase)) { throw 'C03_PATH_ALIAS' }
    return [pscustomobject]@{ path=$full; physical=$physical }
}

function Test-C03Overlap($First, $Second) {
    (Test-WB08Within $First.physical $Second.physical) -or (Test-WB08Within $Second.physical $First.physical)
}

function Get-C03InstallPath([string]$Path) {
    $install = Get-C03Path $Path
    if ($install.path -match '[^\x20-\x7E]' -or -not [IO.Directory]::Exists($install.path)) { throw 'C03_ASCII_INSTALL_REQUIRED' }
    return $install
}

function Get-C03EnvironmentPaths([string]$Install, [string]$Run, [string]$Case, [hashtable]$Old) {
    $installPath = Get-C03InstallPath $Install
    $runPath = Get-C03Path $Run
    $casePath = Get-C03Path $Case
    if (-not [IO.Directory]::Exists((Split-Path -Parent $runPath.path))) { throw 'C03_RUN_PARENT_MISSING' }
    if ($casePath.path -ne (Join-Path $runPath.path 'case')) { throw 'C03_CASE_ROOT_NOT_BOUND_TO_RUN' }
    if ($casePath.path -notmatch '[\p{IsCJKUnifiedIdeographs}\p{IsCJKUnifiedIdeographsExtensionA}]') { throw 'C03_CHINESE_CASE_PATH_REQUIRED' }
    if (Test-C03Overlap $installPath $runPath) { throw 'C03_INSTALL_RUN_OVERLAP' }
    $external = [ordered]@{}
    foreach ($kind in $Old.Keys | Sort-Object) {
        $oldPath = Get-C03Path $Old[$kind]
        if (Test-C03Overlap $oldPath $runPath) { throw 'C03_OLD_PATH_OVERLAP' }
        $external[$kind] = $oldPath.path
    }
    $isolated = [ordered]@{}
    foreach ($kind in 'local','roaming','temp','profile') {
        $isolated[$kind] = (Get-C03Path (Join-Path $runPath.path $kind)).path
    }
    return [ordered]@{ installRoot=$installPath.path; runRoot=$runPath.path; caseRoot=$casePath.path
        fresh=(-not [IO.Directory]::Exists($runPath.path) -and -not [IO.File]::Exists($runPath.path))
        local=$isolated.local; roaming=$isolated.roaming; temp=$isolated.temp; profile=$isolated.profile
        external=$external; isolation='PATHS_CHECKED_LAUNCH_UNOBSERVED' }
}

function Test-C03ReportablePath([string]$Path) {
    $Path -match '^[A-Za-z]:[\\/][^:=@?&%|;<>*"\x00-\x1f]*$'
}

function Get-C03DevelopmentInventory($PathEntries, $RegistryRows, [scriptblock]$Resolve, [switch]$RegistryIncomplete) {
    $checked = @('node.exe','npm.cmd','pnpm.cmd','python.exe','python3.exe','py.exe','pip.exe','electron.exe','electron.cmd',
        'git.exe','csc.exe','cl.exe','msbuild.exe','dotnet.exe','gcc.exe','clang.exe','cmake.exe','make.exe','javac.exe','vswhere.exe')
    $paths = @($PathEntries | ForEach-Object {
        $entry = ([string]$_).Trim().Trim('"')
        if (Test-C03ReportablePath $entry) { $entry } else { '[redacted nonstandard PATH entry]' }
    })
    $commands = @(foreach ($name in $checked) {
        foreach ($path in @(& $Resolve $name)) {
            if (-not $path) { continue }
            $kind = if ($path -match '(?i)[\\/]Microsoft[\\/]WindowsApps[\\/]') { 'APP_EXECUTION_ALIAS' }
                elseif ($name -eq 'dotnet.exe') { 'DOTNET_HOST_SDK_UNVERIFIED' } else { 'EXECUTABLE_OBSERVED' }
            $display = if (Test-C03ReportablePath $path) { $path } else { '[redacted nonstandard executable path]' }
            [ordered]@{ name=$name; path=$display; kind=$kind }
        }
    })
    $support = '^(Microsoft Visual C\+\+.*(Redistributable|Runtime)|Microsoft (\.NET|Windows Desktop) Runtime)'
    $developers = '^(Node\.js\b|Python (3|2)\.|Git( version|$)|Electron\b|Microsoft Visual Studio\b|Visual Studio\b|Build Tools for Visual Studio\b|Windows (Software Development Kit|SDK)|Microsoft \.NET SDK|LLVM\b|CMake\b)'
    $runtimes = @($RegistryRows | Where-Object { $_.name -match $support })
    $installed = @($RegistryRows | Where-Object { $_.name -match $developers -and $_.name -notmatch $support })
    $visible = @($commands | Where-Object { $_.kind -eq 'EXECUTABLE_OBSERVED' }).Count -gt 0 -or $installed.Count -gt 0
    $status = if ($visible) { 'DEVELOPMENT_DEPENDENCIES_OBSERVED' }
        elseif ($RegistryIncomplete) { 'INVENTORY_INCOMPLETE' } else { 'NONE_OBSERVED_IN_SCOPE' }
    return [ordered]@{ status=$status; path=$paths; checkedCommands=$checked; commands=$commands; installed=$installed
        systemRuntimes=$runtimes; registryComplete=(-not $RegistryIncomplete); scope='COMMAND_LOOKUP_AND_UNINSTALL_REGISTRY' }
}

function Get-C03EnvironmentReport([string]$Install, [string]$Run, [string]$Case) {
    $external = @{ local=$env:LOCALAPPDATA; roaming=$env:APPDATA; temp=$env:TEMP
        knownLocal=[Environment]::GetFolderPath('LocalApplicationData'); knownRoaming=[Environment]::GetFolderPath('ApplicationData')
        effectiveTemp=[IO.Path]::GetTempPath() }
    if ($env:TMP) { $external.tmp = $env:TMP }
    $paths = Get-C03EnvironmentPaths $Install $Run $Case $external
    $os = Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
    $identity = Get-WB08NetworkSetupIdentity
    $groups = & (Join-Path $env:SystemRoot 'System32/whoami.exe') /groups /fo csv /nh
    if ($LASTEXITCODE -ne 0) { throw 'C03_ACCOUNT_GROUP_READ_FAILED' }
    $labels = @([regex]::Matches(($groups -join "`n"), 'S-1-16-(\d+)') | ForEach-Object { [int]$_.Groups[1].Value } | Select-Object -Unique)
    if ($labels.Count -ne 1) { throw 'C03_TOKEN_INTEGRITY_UNVERIFIED' }
    $registryIncomplete = $false
    $registry = @(foreach ($key in 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall',
        'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall',
        'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall') {
        try {
            if (-not (Test-Path -LiteralPath $key)) { continue }
            foreach ($item in Get-ChildItem -LiteralPath $key) {
                $name = $item.GetValue('DisplayName')
                $version = $item.GetValue('DisplayVersion')
                if ($name -and $name -match '^[\w .()+-]{1,120}$') {
                    [pscustomobject]@{ name=$name; version=$(if ($version -match '^[\w.+ -]{1,40}$') { $version }) }
                }
            }
        } catch { $registryIncomplete = $true }
    })
    return [ordered]@{ schemaVersion=1; observedAtUtc=[DateTime]::UtcNow.ToString('o'); machine=$identity.machine
        os=[ordered]@{ edition=$os.EditionID; release=$os.DisplayVersion; build="$($os.CurrentBuild).$($os.UBR)"
            architecture=$(if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }) }
        execution=[ordered]@{ account=$identity.name; integrityRid=$labels[0]; elevated=$identity.isAdministrator
            ordinarySession=($labels[0] -eq 8192 -and -not $identity.isAdministrator)
            builtInAdministratorsSidPresent=(($groups -join ' ') -match 'S-1-5-32-544'); productToken='UNOBSERVED' }
        paths=$paths
        development=(Get-C03DevelopmentInventory @($env:Path -split ';') $registry {
            param($name) Get-Command -Name $name -CommandType Application -All -ErrorAction SilentlyContinue | ForEach-Object Source
        } -RegistryIncomplete:$registryIncomplete) }
}

if ($MyInvocation.InvocationName -ne '.') {
    [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    Get-C03EnvironmentReport $InstallRoot $RunRoot $CaseRoot | ConvertTo-Json -Depth 8
}
