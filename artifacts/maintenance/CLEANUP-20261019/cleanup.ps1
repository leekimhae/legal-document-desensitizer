param([ValidateSet('Plan', 'Apply')][string]$Mode = 'Plan')
$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
$auditRelative = 'artifacts/maintenance/CLEANUP-20261019'
$planPath = Join-Path $PSScriptRoot 'plan.json'
$resultPath = Join-Path $PSScriptRoot 'result.json'
$fixed = @(
    '.runtime/tmp-portable/ascii/pkg',
    '.runtime/tmp-portable/extract-probe/法律文书脱敏助手-便携版',
    '.runtime/tmp-portable/extract-ps/法律文书脱敏助手-便携版',
    '.runtime/tmp-portable/extract-ps2/法律文书脱敏助手-便携版',
    '.runtime/tmp-portable/extract-tar/法律文书脱敏助手-便携版',
    '.runtime/tmp-portable/preflight/法律文书脱敏助手-便携版',
    'artifacts/WB-08/unicode-fix-20261017/package-probe/法律文书脱敏助手-便携版'
)
$parents = @('prompt-visibility-fix-20261016', 'mixed-region-fix-20261015', 'inherited-quiet-20261013', 'parsed-source-fix-20261014') |
    ForEach-Object { "artifacts/WB-08/$_/repair-bundle" }

function Relative-Path([string]$Path) {
    [IO.Path]::GetRelativePath($taskRoot, $Path).Replace('\', '/')
}
function Safe-Path([string]$Relative) {
    $absolute = [IO.Path]::GetFullPath((Join-Path $taskRoot $Relative))
    if (!$absolute.StartsWith($taskRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
        throw "Path escapes checkout: $Relative"
    }
    $cursor = $absolute
    while ($cursor.Length -gt $taskRoot.Length) {
        if (Test-Path -LiteralPath $cursor) {
            if (((Get-Item -LiteralPath $cursor -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
                throw "Reparse path refused: $cursor"
            }
        }
        $cursor = [IO.Path]::GetDirectoryName($cursor)
    }
    return $absolute
}
function Read-Tree([string]$Path) {
    $files = [Collections.Generic.List[IO.FileInfo]]::new()
    $directories = [Collections.Generic.List[string]]::new()
    $pending = [Collections.Generic.Stack[string]]::new()
    $pending.Push($Path)
    while ($pending.Count) {
        $current = $pending.Pop()
        $directories.Add($current)
        foreach ($entry in [IO.DirectoryInfo]::new($current).EnumerateFileSystemInfos()) {
            if (($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw "Reparse entry refused: $($entry.FullName)" }
            if (($entry.Attributes -band [IO.FileAttributes]::Directory) -ne 0) { $pending.Push($entry.FullName) }
            else { $files.Add([IO.FileInfo]$entry) }
        }
    }
    return @{ Files = $files; Directories = $directories }
}
function Keep-File([IO.FileInfo]$File, [string]$Target) {
    $inside = [IO.Path]::GetRelativePath((Join-Path $taskRoot $Target), $File.FullName).Replace('\', '/')
    if ($File.Extension -match '^\.(zip|log|jsonl|out|tap|trx)$') { return $true }
    if ($File.Name -match '(?i)(report|receipt|result|summary|evidence|verification|exit|stdout|stderr|trace).*\.(json|txt)$') { return $true }
    if ($Target.StartsWith('.runtime/tmp-portable/')) {
        if ($inside -in @('package.json', '使用说明.txt', '便携清单.json', 'diag.cjs', 'python-core/desensitizer_core/publish/release_allowlist.py')) { return $true }
    }
    return $false
}
function Digest([string]$Path) { (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() }
function Tree-Fingerprint($Files) {
    $lines = @($Files | Sort-Object FullName | ForEach-Object { '{0}|{1}|{2}' -f (Relative-Path $_.FullName), $_.Length, $_.LastWriteTimeUtc.Ticks })
    $bytes = [Text.Encoding]::UTF8.GetBytes(($lines -join "`n"))
    [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant()
}
function Git-Lines {
    $lines = @(git -C $taskRoot -c core.quotepath=false status --porcelain=v1 --untracked-files=normal)
    if ($LASTEXITCODE -ne 0) { throw 'Git status failed' }
    return $lines
}
function Save-Json($Value, [string]$Path) { $Value | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $Path -Encoding utf8 }

Set-Location -LiteralPath $taskRoot
if ($Mode -eq 'Plan') {
    if (Test-Path -LiteralPath $planPath) { throw 'Plan already exists; do not replace the pre-cleanup baseline' }
    $targets = [Collections.Generic.List[string]]::new()
    foreach ($path in $fixed) { $null = Safe-Path $path; $targets.Add($path) }
    foreach ($parent in $parents) {
        foreach ($entry in Get-ChildItem -LiteralPath (Safe-Path $parent) -Directory -Force) {
            if ($entry.Name -like 'mock-apply-*') { $targets.Add((Relative-Path $entry.FullName)) }
        }
    }
    if ($targets.Count -ne 957) { throw "Expected 7 unpack roots and 950 mock roots; got $($targets.Count)" }
    $tracked = @(git -c core.quotepath=false ls-files)
    if ($LASTEXITCODE -ne 0) { throw 'Git tracked inventory failed' }
    $protected = [Collections.Generic.Dictionary[string,object]]::new([StringComparer]::OrdinalIgnoreCase)
    function Protect([IO.FileInfo]$File, [string]$Reason) {
        $rel = Relative-Path $File.FullName
        if (!$protected.ContainsKey($rel)) {
            $protected[$rel] = [ordered]@{ path = $rel; bytes = $File.Length; sha256 = Digest $File.FullName; reason = $Reason }
        }
    }
    $records = @(); $counter = 0
    foreach ($target in $targets) {
        if (@($tracked | Where-Object { $_ -eq $target -or $_.StartsWith($target + '/', [StringComparison]::OrdinalIgnoreCase) }).Count) { throw "Tracked contents refused: $target" }
        $tree = Read-Tree (Safe-Path $target)
        $deleteCount = 0L; $deleteBytes = 0L; $keepCount = 0L
        foreach ($file in $tree.Files) {
            if (Keep-File $file $target) { Protect $file 'in-target evidence or unmatched diagnostic'; $keepCount++ }
            else { $deleteCount++; $deleteBytes += $file.Length }
        }
        $records += [ordered]@{ path = $target; fileCount = $tree.Files.Count; fingerprint = Tree-Fingerprint $tree.Files; deleteCount = $deleteCount; deleteBytes = $deleteBytes; keepCount = $keepCount }
        $counter++
        if ($counter -le 7 -or $counter % 200 -eq 0) { Write-Host "PLANNED $counter/$($targets.Count): $target" }
    }
    # Preserve adjacent diagnostics, original archives, and real profiles in place.
    foreach ($file in (Read-Tree (Safe-Path '.runtime/tmp-portable')).Files) {
        $rel = Relative-Path $file.FullName
        if (!@($fixed | Where-Object { $rel.StartsWith($_ + '/', [StringComparison]::OrdinalIgnoreCase) }).Count) { Protect $file 'adjacent ZIP or diagnostic' }
    }
    $probeParent = 'artifacts/WB-08/unicode-fix-20261017'
    foreach ($file in (Read-Tree (Safe-Path $probeParent)).Files) {
        $rel = Relative-Path $file.FullName
        if (!$rel.StartsWith($fixed[6] + '/', [StringComparison]::OrdinalIgnoreCase)) { Protect $file 'adjacent acceptance evidence or profile' }
    }
    foreach ($file in Get-ChildItem -LiteralPath (Safe-Path '.runtime') -File -Force -Filter '*.zip') { Protect $file 'original failed archive' }
    $identity = Get-Content -LiteralPath (Safe-Path "$probeParent/package-identity.json") -Raw | ConvertFrom-Json
    $sourceZip = Get-Item -LiteralPath (Safe-Path (Relative-Path $identity.archive))
    Protect $sourceZip 'original unicode archive'
    if ($protected[(Relative-Path $sourceZip.FullName)].sha256 -ne $identity.archiveSha256) { throw 'Original unicode archive differs from retained identity' }
    foreach ($parent in $parents) {
        foreach ($entry in Get-ChildItem -LiteralPath (Safe-Path $parent) -Force) {
            if ($entry.Name -like 'mock-apply-*') { continue }
            if ($entry.PSIsContainer) { foreach ($file in (Read-Tree $entry.FullName).Files) { Protect $file 'installer or adjacent evidence' } }
            else { Protect $entry 'installer or adjacent evidence' }
        }
    }
    $status = @(Git-Lines)
    $dirty = @()
    foreach ($row in $status) {
        if ($row.StartsWith('??')) { continue }
        $path = $row.Substring(3).Trim('"')
        $absolute = Safe-Path $path
        $dirty += [ordered]@{ path = $path; status = $row.Substring(0, 2); exists = (Test-Path -LiteralPath $absolute); sha256 = $(if (Test-Path -LiteralPath $absolute -PathType Leaf) { Digest $absolute } else { $null }) }
    }
    $plannedFiles = 0L; $plannedBytes = 0L
    foreach ($record in $records) { $plannedFiles += $record.deleteCount; $plannedBytes += $record.deleteBytes }
    $plan = [ordered]@{
        schemaVersion = 1; taskId = 'CLEANUP-20261019'; workspace = $taskRoot; createdAt = (Get-Date).ToString('o')
        authorization = 'User approved only old unpacked materials and mock-apply fixtures; preserve archives, logs, acceptance evidence; leave all other contents unchanged.'
        fixedRoots = $fixed; mockParents = $parents; targets = $records
        plannedFiles = $plannedFiles; plannedBytes = $plannedBytes
        protected = @($protected.Values | Sort-Object { $_.path }); gitStatusBefore = $status; dirtyBefore = $dirty
    }
    Save-Json $plan $planPath
    Write-Host "PLAN_READY roots=$($records.Count) files=$($plan.plannedFiles) bytes=$($plan.plannedBytes) protected=$($protected.Count)"
    exit 0
}

if (!(Test-Path -LiteralPath $planPath)) { throw 'A reviewed plan is required' }
if (Test-Path -LiteralPath $resultPath) { throw 'Cleanup result already exists; do not rerun the historical operation' }
$plan = Get-Content -LiteralPath $planPath -Raw | ConvertFrom-Json
if ($plan.workspace -ne $taskRoot -or $plan.taskId -ne 'CLEANUP-20261019' -or $plan.targets.Count -ne 957) { throw 'Unexpected plan scope' }
if ($plan.plannedFiles -le 0 -or $plan.plannedBytes -le 0) { throw 'Plan totals must be explicit positive numbers before deletion' }
if (($plan.fixedRoots -join "`n") -cne ($fixed -join "`n") -or ($plan.mockParents -join "`n") -cne ($parents -join "`n")) { throw 'Plan allowlists differ from the user-authorized constants' }
if (@($plan.targets.path | Sort-Object -Unique).Count -ne 957) { throw 'Duplicate target paths refused' }
$protectedPaths = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($entry in $plan.protected) {
    $absolute = Safe-Path $entry.path
    if (!(Test-Path -LiteralPath $absolute -PathType Leaf) -or (Digest $absolute) -ne $entry.sha256) { throw "Protected file changed before cleanup: $($entry.path)" }
    $null = $protectedPaths.Add($entry.path)
}
$done = [Collections.Generic.List[object]]::new(); $removedFiles = 0L; $removedBytes = 0L
$count = 0L; $bytes = 0L
try {
    foreach ($target in $plan.targets) {
        $count = 0L; $bytes = 0L
        $allowed = $target.path -in $fixed
        foreach ($parent in $parents) {
            if ($target.path.StartsWith($parent + '/mock-apply-', [StringComparison]::Ordinal) -and [IO.Path]::GetDirectoryName($target.path).Replace('\', '/') -eq $parent) { $allowed = $true }
        }
        if (!$allowed) { throw "Unapproved target: $($target.path)" }
        $absolute = Safe-Path $target.path
        $tree = Read-Tree $absolute
        if ((Tree-Fingerprint $tree.Files) -ne $target.fingerprint) { throw "Target changed since plan: $($target.path)" }
        $count = 0L; $bytes = 0L
        foreach ($file in $tree.Files) {
            $relative = Relative-Path $file.FullName
            if ($protectedPaths.Contains($relative)) { continue }
            if (Keep-File $file $target.path) { throw "Unplanned protected file: $relative" }
            # The resolved file and every ancestor were checked inside the named root; no recursive deletion is used.
            if (!$file.FullName.StartsWith($absolute + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw "File outside target: $relative" }
            Remove-Item -LiteralPath $file.FullName -Force -ErrorAction Stop
            $count++; $bytes += $file.Length
        }
        foreach ($directory in ($tree.Directories | Sort-Object Length -Descending)) {
            if ([IO.Directory]::GetFileSystemEntries($directory).Length -eq 0) { Remove-Item -LiteralPath $directory -Force -ErrorAction Stop }
        }
        if ($count -ne $target.deleteCount -or $bytes -ne $target.deleteBytes) { throw "Deletion count mismatch: $($target.path)" }
        $removedFiles += $count; $removedBytes += $bytes
        $done.Add([ordered]@{ path = $target.path; removedFiles = $count; removedBytes = $bytes; retainedFiles = $target.keepCount; rootAbsent = !(Test-Path -LiteralPath $absolute) })
        if ($done.Count -le 7 -or $done.Count % 100 -eq 0) { Write-Host "CLEANED $($done.Count)/$($plan.targets.Count): $($target.path)" }
    }
    foreach ($entry in $plan.protected) {
        if ((Digest (Safe-Path $entry.path)) -ne $entry.sha256) { throw "Protected file changed after cleanup: $($entry.path)" }
    }
    Save-Json ([ordered]@{ schemaVersion = 1; taskId = $plan.taskId; completedAt = (Get-Date).ToString('o'); status = 'completed'; planSha256 = Digest $planPath; removedFiles = $removedFiles; removedBytes = $removedBytes; protectedVerified = $plan.protected.Count; targets = $done.ToArray(); gitStatusAfter = @(Git-Lines) }) $resultPath
    Write-Host "CLEANUP_COMPLETED files=$removedFiles bytes=$removedBytes protected=$($plan.protected.Count)"
} catch {
    Save-Json ([ordered]@{ status = 'incomplete'; failedTarget = $target.path; error = $_.Exception.Message; completedTargets = $done.ToArray(); removedFiles = $removedFiles; removedBytes = $removedBytes; partialTargetRemovedFiles = $count; partialTargetRemovedBytes = $bytes }) (Join-Path $PSScriptRoot 'failure.json')
    throw
}
