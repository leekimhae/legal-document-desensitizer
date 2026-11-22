$row = [ordered]@{id=$candidateId; phase='deployment'; status='FAIL'; startUtc=[DateTime]::UtcNow.ToString('o'); install=$install}
$step = 'source'
try {
    Assert-PlainDirectory $stage
    $before = [IO.File]::ReadAllText((Join-Path $stage 'preflight-verified.json')) | ConvertFrom-Json
    if ($before.status -cne 'PASS' -or $before.installExisted -or $before.install -cne $install) { throw 'PREFLIGHT' }
    $configFile = Join-Path $stage 'candidate.json'
    if ((Get-FileHash -LiteralPath $configFile).Hash.ToLowerInvariant() -cne 'aa3655551b37b828f8e5af46137a2b7417f24a013ab8b739f780f7d3031eceb3') { throw 'BUILD_RECEIPT_PIN' }
    $candidate = [IO.File]::ReadAllText($configFile) | ConvertFrom-Json
    if ($candidate.id -cne $candidateId -or $candidate.install -cne $install -or $candidate.pins.Count -ne 15) { throw 'CANDIDATE_BINDING' }
    $zipPath = Join-Path $stage 'PaddleOCR-offline-20261122-09.zip'
    $zipFile = Get-Item -LiteralPath $zipPath -Force
    if ($zipFile.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'ZIP_BINDING' }
    $zipHandle = [IO.File]::Open($zipPath,'Open','Read','Read')
    try {
        $sha = [Security.Cryptography.SHA256]::Create()
        try { $archiveHash = [BitConverter]::ToString($sha.ComputeHash($zipHandle)).Replace('-','').ToLowerInvariant() } finally { $sha.Dispose() }
        if ($archiveHash -cne $candidate.sha256 -or $zipHandle.Length -ne $candidate.bytes) { throw 'ZIP_PIN' }
        $row.archive = [ordered]@{path=$zipPath;bytes=$zipHandle.Length;sha256=$archiveHash}
        $step = 'unpack'
        $context = Get-DeploymentContext
        Assert-OfflineAndIdle $context
        if ($context.freeBytes -lt $candidate.unpackedBytes) { throw 'SPACE' }
        if (!(Test-Path -LiteralPath $parent)) { $null = New-Item -ItemType Directory -Path $parent -ErrorAction Stop }
        Assert-PlainDirectory $parent
        if (Test-Path -LiteralPath $install) { throw 'INSTALL_COLLISION' }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $zip = [IO.Compression.ZipFile]::OpenRead($zipPath)
        try {
            if ($zip.Entries.Count -ne $candidate.entries) { throw 'MEMBER_COUNT' }
            foreach ($entry in $zip.Entries) {
                if (!$entry.FullName.StartsWith('CaseRedactor-Paddle/',[StringComparison]::Ordinal) -or
                    $entry.FullName -match '[:\\]|(^|/)\.\.?(/|$)') { throw 'MEMBER_PATH' }
            }
            $row.members = $zip.Entries.Count
        } finally { $zip.Dispose() }
        $null = New-Item -ItemType Directory -Path $install -ErrorAction Stop
        Assert-PlainDirectory $install
        $watch = [Diagnostics.Stopwatch]::StartNew()
        [IO.Compression.ZipFile]::ExtractToDirectory($zipPath,$parent)
        $row.unpackMs = $watch.ElapsedMilliseconds
    } finally { $zipHandle.Dispose() }
    $step = 'files'
    $manifestFile = Join-Path $install '便携清单.json'
    $row.portableManifestSha256 = (Get-FileHash -LiteralPath $manifestFile).Hash.ToLowerInvariant()
    if ($row.portableManifestSha256 -cne $candidate.payloadManifestSha256) { throw 'MANIFEST_PIN' }
    $row.pins = @(foreach ($pin in $candidate.pins) {
        $file = Get-Item -LiteralPath (Join-Path $install $pin.path) -Force -ErrorAction Stop
        if ($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'FILE_BINDING' }
        $digest = (Get-FileHash -LiteralPath $file.FullName).Hash.ToLowerInvariant()
        if ($digest -cne $pin.sha256 -or $file.Length -ne $pin.bytes) { throw 'FILE_PIN' }
        [ordered]@{path=$pin.path;bytes=$file.Length;sha256=$digest}
    })
    $step = 'self-check'
    $psi = [Diagnostics.ProcessStartInfo]::new()
    $psi.FileName = Join-Path $env:SystemRoot 'System32\cmd.exe'
    $psi.Arguments = '/d /c .\start-portable.cmd --self-check'
    $psi.WorkingDirectory = $install
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.StandardOutputEncoding = [Text.Encoding]::UTF8
    $watch.Restart()
    $process = [Diagnostics.Process]::Start($psi)
    try {
        $out = $process.StandardOutput.ReadToEndAsync()
        $err = $process.StandardError.ReadToEndAsync()
        $process.WaitForExit()
        $output = $out.GetAwaiter().GetResult()
        $stderr = $err.GetAwaiter().GetResult()
        $exitCode = $process.ExitCode
    } finally { $process.Dispose() }
    $marker = 'T09.3-SELF-CHECK '
    $lines = @($output -split '\r?\n' | Where-Object { $_.StartsWith($marker) })
    if ($lines.Count -ne 1) { throw 'SELF_CHECK_RECEIPT' }
    $report = $lines[0].Substring($marker.Length) | ConvertFrom-Json
    $row.selfCheck = [ordered]@{exitCode=$exitCode;elapsedMs=$watch.ElapsedMilliseconds;stderrBytes=[Text.Encoding]::UTF8.GetByteCount($stderr);report=$report}
    if ($exitCode -ne 0 -or $report.conclusion -cne 'PORTABLE-SELF-CHECK-OK' -or $report.problems.Count -ne 0 -or
        $report.counts.verifiedEntries -ne $candidate.verifiedMembers -or $report.counts.countedBytes -ne $candidate.unpackedBytes -or
        $report.counts.mismatchedEntries -or $report.counts.missingEntries) { throw 'SELF_CHECK_FAILED' }
    $step = 'closure'
    $row.context = Get-DeploymentContext
    Assert-OfflineAndIdle $row.context
    if ($row.context.scheduledTaskSetSha256 -cne $before.context.scheduledTaskSetSha256) { throw 'TASK_SET_CHANGED' }
    $row.status = 'PASS'
} catch {
    $row.error = [ordered]@{stage=$step;code=$_.FullyQualifiedErrorId;type=$_.Exception.GetType().Name;line=$_.InvocationInfo.ScriptLineNumber}
} finally {
    $row.endUtc = [DateTime]::UtcNow.ToString('o')
    Save-Receipt 'verified.json' $row
}
