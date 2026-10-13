param(
    [string]$InstallRoot = 'C:\Users\T\Desktop\WB08验收\法律文书脱敏助手-便携版',
    [string]$WorkspaceRoot = (Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces'),
    [string]$OutputDirectory = [Environment]::GetFolderPath('Desktop')
)

# Read-only product inspection. The only write is a new diagnostic report.
# No product process is launched, stopped, recovered or retried.
$ErrorActionPreference = 'Stop'
$wb08Issues = New-Object 'System.Collections.Generic.List[object]'
function Read-Wb08Section($Name, [scriptblock]$Read) {
    try { & $Read } catch {
        $wb08Issues.Add([ordered]@{ section = $Name; error = $_.Exception.Message; id = $_.FullyQualifiedErrorId })
        return $null
    }
}
function Read-Wb08File($Relative) {
    $file = Join-Path $InstallRoot $Relative
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) {
        return [ordered]@{ relative = $Relative; state = 'missing' }
    }
    $item = Get-Item -LiteralPath $file -Force
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        return [ordered]@{ relative = $Relative; state = 'link-not-followed' }
    }
    $stream = [IO.File]::OpenRead($file)
    $hasher = [Security.Cryptography.SHA256]::Create()
    try { $digest = [BitConverter]::ToString($hasher.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
    finally { $hasher.Dispose(); $stream.Dispose() }
    return [ordered]@{ relative = $Relative; state = 'present'; bytes = $item.Length; sha256 = $digest }
}
function Read-Wb08Directory($Directory) {
    if (-not (Test-Path -LiteralPath $Directory -PathType Container)) {
        return [ordered]@{ state = 'missing'; entries = @() }
    }
    $root = Get-Item -LiteralPath $Directory -Force
    if ($root.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        return [ordered]@{ state = 'link-not-followed'; entries = @() }
    }
    $items = @(Get-ChildItem -LiteralPath $Directory -Force | Sort-Object Name | Select-Object -First 201)
    $entries = @($items | Select-Object -First 200 | ForEach-Object {
        [ordered]@{ name = $_.Name; directory = $_.PSIsContainer; bytes = $_.Length;
            lastWriteUtc = $_.LastWriteTimeUtc.ToString('o'); attributes = $_.Attributes.ToString() }
    })
    return [ordered]@{ state = 'listed'; truncated = ($items.Count -gt 200); entries = $entries }
}

$wb08Report = [ordered]@{
    schemaVersion = 1; task = 'WB-08'; purpose = 'Static diagnosis of sampling TRANSPORT_ERROR; not functional acceptance'
    collectedAtUtc = [DateTime]::UtcNow.ToString('o'); installRoot = $InstallRoot; workspaceRoot = $WorkspaceRoot
    productExecuted = $false; productModified = $false; cleanupPerformed = $false
    functionalAcceptance = $false; distributionAllowed = $false
}
$wb08Report.os = Read-Wb08Section 'os' {
    Get-CimInstance Win32_OperatingSystem | Select-Object Caption, Version, BuildNumber, OSArchitecture
}
$wb08Report.hardware = Read-Wb08Section 'hardware' {
    [ordered]@{ cpu = @(Get-CimInstance Win32_Processor | Select-Object Name, NumberOfCores, NumberOfLogicalProcessors)
        memoryBytes = (Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory }
}
$wb08Report.token = Read-Wb08Section 'token' {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    try {
        $principal = New-Object Security.Principal.WindowsPrincipal($identity)
        [ordered]@{ administrator = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
            powershellVersion = $PSVersionTable.PSVersion.ToString(); is64BitProcess = [Environment]::Is64BitProcess }
    } finally { $identity.Dispose() }
}
$wb08Report.dotNetFramework = Read-Wb08Section 'dotnet' {
    Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full' |
        Select-Object Release, Version
}
$wb08Report.files = @(foreach ($relative in @('out\native\PathBroker.exe', 'out\native\SidecarHost.exe',
    '.runtime\python\python.exe', 'python-core\desensitizer_core\sidecar_worker.py')) {
    Read-Wb08Section $relative { Read-Wb08File $relative }
})
$wb08Report.pythonAdjacentFiles = @(Read-Wb08Section 'python-adjacent' {
    Get-ChildItem -LiteralPath (Join-Path $InstallRoot '.runtime\python') -File -Force |
        Where-Object { $_.Name -match '^(python.*\.(dll|_pth)|vcruntime.*\.dll|pyvenv\.cfg)$' } |
        Sort-Object Name | Select-Object -First 24 | ForEach-Object { Read-Wb08File ('.runtime\python\' + $_.Name) }
})
$wb08Case = Join-Path $WorkspaceRoot 'cfea0e20-aa31-4b06-967f-53afd1ff32bf'
$wb08Report.runtimeInventory = Read-Wb08Section 'runtime-inventory' {
    Read-Wb08Directory (Join-Path $WorkspaceRoot '.sidecar-runtime')
}
$wb08Report.caseOutputInventory = Read-Wb08Section 'case-output-inventory' {
    $outputRoot = Join-Path $wb08Case '02_解析中间产物'
    $listing = Read-Wb08Directory $outputRoot
    $children = @()
    if ($listing.state -eq 'listed') {
        $children = @($listing.entries | Where-Object { $_.directory -and $_.attributes -notmatch 'ReparsePoint' } |
            Select-Object -First 30 | ForEach-Object {
                [ordered]@{ name = $_.name; listing = Read-Wb08Directory (Join-Path $outputRoot $_.name) }
            })
    }
    [ordered]@{ listing = $listing; childLimit = 30; children = $children }
}
$wb08Report.applicationEvents = Read-Wb08Section 'application-events' {
    $at = [DateTimeOffset]::Parse('2026-10-13T03:35:03.391Z')
    $events = @(Get-WinEvent -FilterHashtable @{ LogName = 'Application';
        StartTime = $at.AddMinutes(-5).LocalDateTime; EndTime = $at.AddMinutes(5).LocalDateTime;
        ProviderName = @('.NET Runtime', 'Application Error', 'SideBySide', 'Windows Error Reporting') } -MaxEvents 100)
    $matches = @($events | Where-Object { $_.Message -match '(?i)(SidecarHost\.exe|PathBroker\.exe|python\.exe)' } |
        Select-Object -First 20 | ForEach-Object {
            [ordered]@{ atUtc = $_.TimeCreated.ToUniversalTime().ToString('o'); id = $_.Id; provider = $_.ProviderName;
                message = $_.Message.Substring(0, [Math]::Min($_.Message.Length, 6000)) }
        })
    [ordered]@{ querySucceeded = $true; sourceEventLimit = 100; sourceLimitReached = ($events.Count -eq 100); matches = $matches }
}
$wb08Report.collectionIssues = @($wb08Issues.ToArray())
$wb08Name = 'WB08-diagnosis-' + [DateTime]::Now.ToString('yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N').Substring(0, 6) + '.json'
$wb08Destination = Join-Path $OutputDirectory $wb08Name
$wb08Bytes = [Text.Encoding]::UTF8.GetBytes(($wb08Report | ConvertTo-Json -Depth 14))
$wb08Stream = [IO.File]::Open($wb08Destination, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write)
try { $wb08Stream.Write($wb08Bytes, 0, $wb08Bytes.Length) } finally { $wb08Stream.Dispose() }
Write-Output $wb08Destination
