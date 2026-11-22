$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$candidateId = 'paddle-20261122-09'
$stage = 'C:\Users\Public\Documents\WB08-Acceptance\paddle-20261122-09-deployment'
$parent = 'C:\PaddleCandidate-09'
$install = Join-Path $parent 'CaseRedactor-Paddle'

function Assert-PlainDirectory([string]$Path) {
    $d = Get-Item -LiteralPath $Path -Force -ErrorAction Stop
    while ($null -ne $d) {
        if ($d -isnot [IO.DirectoryInfo] -or ($d.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'DIRECTORY_BINDING' }
        $d = $d.Parent
    }
}
function Save-Receipt([string]$Name, $Row) {
    $text = $Row | ConvertTo-Json -Depth 12
    $data = [Text.UTF8Encoding]::new($false).GetBytes($text)
    $path = Join-Path $stage $Name
    $stream = [IO.File]::Open($path + '.pending', 'CreateNew', 'Write', 'None')
    try { $stream.Write($data, 0, $data.Length); $stream.Flush($true) } finally { $stream.Dispose() }
    [IO.File]::Move($path + '.pending', $path)
}
function Get-DeploymentContext {
    $adapters = @(Get-NetAdapter -ErrorAction Stop | ForEach-Object {
        [ordered]@{ name=$_.Name; status=[string]$_.Status }
    })
    $ipv4 = @(Get-NetRoute -AddressFamily IPv4 -ErrorAction Stop | Where-Object DestinationPrefix -eq '0.0.0.0/0')
    $ipv6 = @(Get-NetRoute -AddressFamily IPv6 -ErrorAction Stop | Where-Object DestinationPrefix -eq '::/0')
    $processes = @(Get-CimInstance Win32_Process -ErrorAction Stop | Where-Object {
        $_.ExecutablePath -match '^C:\\PaddleCandidate-[^\\]+\\' -or
        ($_.Name -match '^(electron|SidecarHost|MineruHost|PathBroker|SecretPrompt|pythonw?)\.exe$' -and
          ($_.CommandLine -match '(?i)CaseRedactor-Paddle|PaddleCandidate-' -or !$_.ExecutablePath))
    })
    $allTasks = @(Get-ScheduledTask -ErrorAction Stop)
    $tasks = @($allTasks | Where-Object {
        $_.TaskName -like 'WB08*' -or @($_.Actions | Where-Object {
            ($_.Execute + ' ' + $_.Arguments + ' ' + $_.WorkingDirectory) -match '(?i)PaddleCandidate-|paddle-20261122-09-deployment'
        }).Count -gt 0
    })
    $candidateTasks = @($tasks | Where-Object {
        $_.TaskName -match '(?i)paddle.*20261122-09|candidate[- ]?09' -or @($_.Actions | Where-Object {
            ($_.Execute + ' ' + $_.Arguments + ' ' + $_.WorkingDirectory) -match '(?i)PaddleCandidate-09|paddle-20261122-09'
        }).Count -gt 0
    })
    $unresolvedRoutes = @(@($ipv4 + $ipv6) | Where-Object { $_.InterfaceAlias -notin @($adapters.name) })
    $connectedNames = @($adapters | Where-Object status -ne 'Disconnected' | ForEach-Object {$_.name})
    $usableRoutes = @(@($ipv4 + $ipv6) | Where-Object { $_.InterfaceAlias -in $connectedNames })
    $keys = [string[]]@($allTasks | ForEach-Object {$_.TaskPath + $_.TaskName})
    [Array]::Sort($keys, [StringComparer]::Ordinal)
    $hash = [Security.Cryptography.SHA256]::Create()
    try { $taskSet = [BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes(($keys -join [char]10)))).Replace('-','').ToLowerInvariant() }
    finally { $hash.Dispose() }
    [ordered]@{
        machine=$env:COMPUTERNAME; adapters=$adapters; defaultIPv4Routes=$ipv4.Count; defaultIPv6Routes=$ipv6.Count
        usableDefaultRoutes=$usableRoutes.Count; unmappedDefaultRoutes=$unresolvedRoutes.Count
        candidateProcessCount=$processes.Count; relatedScheduledTaskCount=$tasks.Count
        candidate09TaskCount=$candidateTasks.Count; totalScheduledTasks=$allTasks.Count; scheduledTaskSetSha256=$taskSet
        freeBytes=[IO.DriveInfo]::new('C').AvailableFreeSpace
    }
}
function Assert-OfflineAndIdle($Row) {
    if (@($Row.adapters | Where-Object name -ceq 'Ethernet0').Count -ne 1 -or
        @($Row.adapters | Where-Object status -cne 'Disconnected').Count -or
        $Row.usableDefaultRoutes -or $Row.unmappedDefaultRoutes) { throw 'OFFLINE_CONTEXT' }
    if ($Row.candidateProcessCount -or $Row.candidate09TaskCount) { throw 'EXISTING_PROCESS_OR_TASK' }
}
