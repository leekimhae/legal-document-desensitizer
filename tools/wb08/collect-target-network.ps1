[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$script:WB08NetworkGroup = 'WB08-OCR-DIAG-20261109'
$script:WB08NetworkAppRoot = 'C:\Users\T\Desktop\WB08验收-20261102\WB08-干净机交接-20261102\软件\法律文书脱敏助手-便携版'

function Get-WB08NetworkDesktopPath { return 'C:\Users\T\Desktop' }
function Get-WB08NetworkReportName { return ('WB08-network-state-' + [Guid]::NewGuid().ToString('N') + '.json') }

function Get-WB08NetworkIdentity {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = [Security.Principal.WindowsPrincipal]::new($identity)
    return [pscustomobject]@{
        name = $identity.Name
        isAdministrator = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    }
}

function Get-WB08ExpectedNetworkPrograms {
    $members = @(
        'runtime\electron\electron.exe',
        '.runtime\python\python.exe',
        '.runtime\mineru-3.4.5-cpu\python\python.exe',
        'out\native\MineruHost.exe',
        'out\native\SidecarHost.exe',
        'out\native\PathBroker.exe',
        'out\native\SecretPrompt.exe'
    )
    foreach ($member in $members) { $script:WB08NetworkAppRoot + '\' + $member }
}

function Assert-WB08NetworkOutputParent([string]$Path) {
    if (-not [IO.Path]::IsPathRooted($Path)) { throw 'OUTPUT_PARENT_MUST_BE_ABSOLUTE' }
    $full = [IO.Path]::GetFullPath($Path).TrimEnd('\', '/')
    $app = $script:WB08NetworkAppRoot.TrimEnd('\', '/')
    if ($full.Equals($app, [StringComparison]::OrdinalIgnoreCase) -or
        $full.StartsWith($app + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'OUTPUT_INSIDE_SOFTWARE' }
    $current = [IO.Path]::GetFullPath($Path)
    while ($current) {
        $item = Get-Item -LiteralPath $current -Force -ErrorAction Stop
        if (-not $item.PSIsContainer) { throw 'OUTPUT_PARENT_NOT_DIRECTORY' }
        if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'OUTPUT_PARENT_REPARSE' }
        $parent = [IO.Path]::GetDirectoryName($current)
        if ($parent -eq $current) { break }
        $current = $parent
    }
}

function ConvertTo-WB08NetworkRule($Rule, [string]$Program) {
    return [pscustomobject][ordered]@{
        Name = [string]$Rule.Name
        Group = [string]$Rule.Group
        Enabled = [string]$Rule.Enabled
        Direction = [string]$Rule.Direction
        Action = [string]$Rule.Action
        Profile = [string]$Rule.Profile
        Program = $Program
        PolicyStoreSourceType = [string]$Rule.PolicyStoreSourceType
    }
}

function Invoke-WB08TargetNetworkCollector {
    $stream = $null
    $outputPath = $null
    try {
        $desktop = Get-WB08NetworkDesktopPath
        Assert-WB08NetworkOutputParent $desktop
        $leaf = Get-WB08NetworkReportName
        if ($leaf -cnotmatch '^WB08-network-state-[a-f0-9]{32}\.json$') { throw 'OUTPUT_NAME_INVALID' }
        $outputPath = [IO.Path]::Combine([IO.Path]::GetFullPath($desktop), $leaf)
        $stream = [IO.File]::Open($outputPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)
    } catch {
        Write-Host ('ERROR: no new report could be created. ' + $_.Exception.Message)
        return 2
    }

    $programs = @(Get-WB08ExpectedNetworkPrograms)
    $report = [ordered]@{
        schemaVersion = 1
        status = 'ERROR'
        utc = [DateTime]::UtcNow.ToString('o')
        scope = 'samePC-read-only-network-state'
        softwareRoot = $script:WB08NetworkAppRoot
        expectedPrograms = $programs
        identity = $null
        process = $null
        profiles = @()
        dedicatedRules = @()
        programRules = @()
        completedQueries = @()
        errors = @()
        productExecuted = $false
        firewallChanged = $false
        independentEnvironmentVerified = $false
    }
    $stage = 'identity'
    try {
        $report.identity = Get-WB08NetworkIdentity
        $stage = 'current-process-cim'
        $process = @(Get-CimInstance -ClassName Win32_Process -Filter ('ProcessId=' + $PID) -Property ProcessId, SessionId -ErrorAction Stop)
        if ($process.Count -ne 1 -or [int]$process[0].ProcessId -ne $PID) { throw 'CURRENT_PROCESS_CIM_MISSING' }
        $report.process = [pscustomobject]@{ processId = [int]$process[0].ProcessId; sessionId = [int]$process[0].SessionId }
        $report.completedQueries += @('current-process-cim')

        $stage = 'firewall-profiles'
        $profiles = @(Get-NetFirewallProfile -PolicyStore ActiveStore -ErrorAction Stop)
        if ($profiles.Count -eq 0) { throw 'FIREWALL_PROFILES_EMPTY' }
        $report.profiles = @($profiles | ForEach-Object {
            [pscustomobject]@{
                Name = [string]$_.Name
                Enabled = [string]$_.Enabled
                DefaultOutboundAction = [string]$_.DefaultOutboundAction
                AllowLocalFirewallRules = [string]$_.AllowLocalFirewallRules
            }
        })
        $report.completedQueries += @('firewall-profiles')

        $stage = 'active-firewall-rules'
        $rules = @(Get-NetFirewallRule -PolicyStore ActiveStore -ErrorAction Stop)
        $report.completedQueries += @('active-firewall-rules')
        $stage = 'dedicated-rule-programs'
        foreach ($rule in $rules) {
            if ([string]$rule.Group -eq $script:WB08NetworkGroup -or
                ([string]$rule.Name).StartsWith($script:WB08NetworkGroup, [StringComparison]::OrdinalIgnoreCase)) {
                $filters = @($rule | Get-NetFirewallApplicationFilter -ErrorAction Stop)
                if ($filters.Count -eq 0) { throw 'DEDICATED_RULE_APPLICATION_FILTER_MISSING' }
                foreach ($filter in $filters) { $report.dedicatedRules += @(ConvertTo-WB08NetworkRule $rule ([string]$filter.Program)) }
            }
        }
        $report.completedQueries += @('dedicated-rule-programs')

        $stage = 'active-program-filters'
        $filters = @(Get-NetFirewallApplicationFilter -PolicyStore ActiveStore -ErrorAction Stop)
        $report.completedQueries += @('active-program-filters')
        $stage = 'expected-program-rule-associations'
        foreach ($filter in $filters) {
            $expected = $false
            foreach ($program in $programs) {
                if (([string]$filter.Program).Equals($program, [StringComparison]::OrdinalIgnoreCase)) { $expected = $true; break }
            }
            if ($expected) {
                $associated = @($filter | Get-NetFirewallRule -ErrorAction Stop)
                if ($associated.Count -eq 0) { throw 'EXPECTED_PROGRAM_RULE_ASSOCIATION_MISSING' }
                foreach ($rule in $associated) { $report.programRules += @(ConvertTo-WB08NetworkRule $rule ([string]$filter.Program)) }
            }
        }
        $report.completedQueries += @('expected-program-rule-associations')
        $report.status = 'OK'
    } catch {
        $report.errors += @([pscustomobject]@{
            stage = $stage
            type = $_.Exception.GetType().FullName
            id = [string]$_.FullyQualifiedErrorId
            message = $_.Exception.Message
        })
    }

    try {
        $raw = [Text.UTF8Encoding]::new($true).GetPreamble() + [Text.UTF8Encoding]::new($false).GetBytes(($report | ConvertTo-Json -Depth 8) + [Environment]::NewLine)
        $stream.Write($raw, 0, $raw.Length)
        $stream.Flush()
    } catch {
        Write-Host ('ERROR: report write failed. ' + $_.Exception.Message)
        return 2
    } finally {
        $stream.Dispose()
    }
    Write-Host ('REPORT: ' + $outputPath)
    Write-Host ('STATUS: ' + $report.status)
    if ($report.status -ne 'OK') { return 1 }
    return 0
}

if ($MyInvocation.InvocationName -ne '.') { exit (Invoke-WB08TargetNetworkCollector) }
