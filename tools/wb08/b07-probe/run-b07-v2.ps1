param([Parameter(Mandatory)][string]$Root, [switch]$Smoke, [switch]$V3, [switch]$V4, [switch]$V5, [switch]$V6)

$ErrorActionPreference = 'Stop'
$utf8 = [Text.UTF8Encoding]::new($false)
$root = (Get-Item -LiteralPath $Root).FullName
$runtime = [IO.File]::ReadAllText((Join-Path $root 'runtime.json'), $utf8) | ConvertFrom-Json
$user = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]$user
if ($env:COMPUTERNAME -cne $runtime.machine -or $user.Name -cne $runtime.account -or
    (Get-Process -Id $PID).SessionId -ne $runtime.session -or
    $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    [Console]::Error.WriteLine('[B07] ORDINARY_CONTEXT')
    exit 2
}
if (!$Smoke -and [Console]::IsInputRedirected) {
    [Console]::Error.WriteLine('[B07] CONSOLE_REQUIRED')
    exit 2
}

# Candidate 09's .NET native host cannot traverse deep Paddle runtime paths.
# Keep even the longest pinned leaf below legacy MAX_PATH; do not consume dispatch on failure.
if ($V6 -and ($root -cnotmatch '^[\x20-\x7e]+$' -or (Join-Path $root 'b07-interactive').Length -gt 40)) {
    [Console]::Error.WriteLine('[B07] V6_PATH_LENGTH Please deploy v6 at a short ASCII path, e.g. C:\WB08B07v6 (root <= 24 characters).')
    exit 2
}

$mode = if ($Smoke) { 'smoke' } else { 'interactive' }
$claim = [IO.File]::Open((Join-Path $root "$mode.dispatch"), 'CreateNew', 'Write', 'None')
$claim.Dispose()
$output = $root
$runRoot = Join-Path $root 'b07-interactive'
$fixtureDir = if ($V3 -or $V4 -or $V5 -or $V6) { Join-Path $root 'fixture' } else { $root }
$materialName = if ($V5) { 'single.png' } else { 'single.txt' }
if ($Smoke) {
    $output = Join-Path $root 'smoke'
    $null = New-Item -ItemType Directory -Path $output
    $runRoot = Join-Path $output 'runtime'
}
$resultFile = Join-Path $output 'result.json'
$stderrFile = Join-Path $output 'stderr.log'
$exitFile = Join-Path $output 'exit-code.txt'
foreach ($file in $resultFile, $stderrFile, $exitFile, $runRoot) {
    if (Test-Path -LiteralPath $file) { throw 'OUTPUT_COLLISION' }
}

function Test-B07V6Publication {
    $checkInfo = [Diagnostics.ProcessStartInfo]::new()
    $checkInfo.FileName = $runtime.electron
    $checkInfo.Arguments = '"' + (Join-Path $PSScriptRoot 'v1-ready.mjs') + '" "' + $runRoot + '"'
    $checkInfo.UseShellExecute = $false
    $checkInfo.CreateNoWindow = $true
    $checkInfo.EnvironmentVariables['ELECTRON_RUN_AS_NODE'] = '1'
    $checkInfo.EnvironmentVariables.Remove('NODE_OPTIONS')
    $checkProcess = $null
    try {
        $checkProcess = [Diagnostics.Process]::Start($checkInfo)
        if (!$checkProcess.WaitForExit(10000)) { $checkProcess.Kill(); $checkProcess.WaitForExit(); return $false }
        return $checkProcess.ExitCode -eq 0
    } catch { return $false }
    finally { if ($checkProcess) { $checkProcess.Dispose() } }
}

$process = $null
$outStream = $null
$errStream = $null
$exitCode = 2
$captureFailed = $false
try {
    $binding = [IO.File]::ReadAllText((Join-Path $root 'artifacts\WB-08\paddle-20261122-09\candidate.json'), $utf8) | ConvertFrom-Json
    $pin = @($binding.pins | Where-Object path -ceq 'runtime/electron/electron.exe')
    if ($pin.Count -ne 1) { throw 'ELECTRON_PIN' }
    $binary = [IO.File]::OpenRead($runtime.electron)
    $sha256 = [Security.Cryptography.SHA256]::Create()
    try { $hash = [BitConverter]::ToString($sha256.ComputeHash($binary)).Replace('-', '') }
    finally { $sha256.Dispose(); $binary.Dispose() }
    if ($hash -ine $pin[0].sha256) { throw 'ELECTRON_PIN' }

    $argsForProbe = @((Join-Path $PSScriptRoot 'run.mjs'), "--$mode", $runtime.archive, $runRoot)
    if (!$Smoke) {
        $signals = Join-Path $root 'signals'
        if (Test-Path -LiteralPath $signals) { throw 'SIGNAL_DIR' }
        $null = New-Item -ItemType Directory -Path $signals
        $argsForProbe[1] = '--run'
        $argsForProbe += @((Join-Path $fixtureDir 'fixture.json'), '--signal-dir', $signals)
        Write-Host ($runtime.messages.start + "`n" + (Join-Path $fixtureDir $materialName) + "`n" + (Join-Path $fixtureDir 'fixture.json'))
        if ($V6) { Write-Host ('PDF: ' + (Join-Path $fixtureDir 'synthetic-small-scan.pdf')) }
    }

    $info = [Diagnostics.ProcessStartInfo]::new()
    $info.FileName = $runtime.electron
    $info.Arguments = @($argsForProbe | ForEach-Object { '"' + $_ + '"' }) -join ' '
    $info.WorkingDirectory = $root
    $info.EnvironmentVariables['ELECTRON_RUN_AS_NODE'] = '1'
    $info.EnvironmentVariables.Remove('NODE_OPTIONS')
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.WindowStyle = 'Hidden'
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $outStream = [IO.File]::Open($resultFile, 'CreateNew', 'Write', 'Read')
    $errStream = [IO.File]::Open($stderrFile, 'CreateNew', 'Write', 'Read')
    $process = [Diagnostics.Process]::Start($info)
    $outCopy = $process.StandardOutput.BaseStream.CopyToAsync($outStream)
    $errCopy = $process.StandardError.BaseStream.CopyToAsync($errStream)

    if (!$Smoke) {
        foreach ($step in 'v1-ready', 'v2-plan-ready', 'v2-publish') {
            $prompt = Join-Path $signals "$step.prompt"
            while (!$process.HasExited -and !(Test-Path -LiteralPath $prompt -PathType Leaf)) { Start-Sleep -Milliseconds 100 }
            if ($process.HasExited) { break }
            while ([Console]::KeyAvailable) { $null = [Console]::ReadKey($true) }
            if (($V3 -or $V4 -or $V5 -or $V6) -and $step -eq 'v1-ready') {
                Write-Host $runtime.messages.v1
                Write-Host ('Publish parent: ' + (Join-Path $runRoot 'case'))
                $materialLabel = if ($V5) { 'PNG: ' } else { 'TXT: ' }
                Write-Host ($materialLabel + (Join-Path $fixtureDir $materialName))
                if ($V6) { Write-Host ('PDF: ' + (Join-Path $fixtureDir 'synthetic-small-scan.pdf')) }
                Write-Host ('fixture.json: ' + (Join-Path $fixtureDir 'fixture.json'))
                Write-Host $runtime.messages.firstEnter
            } elseif (($V5 -or $V6) -and $step -eq 'v2-plan-ready') {
                Write-Host $runtime.messages.v2
            } else {
                Write-Host ([IO.File]::ReadAllText($prompt, $utf8))
            }
            if ($step -eq 'v2-publish') { break }
            while (!$process.HasExited) {
                if ([Console]::KeyAvailable -and [Console]::ReadKey($true).Key -eq [ConsoleKey]::Enter) {
                    if (($V4 -or $V5 -or $V6) -and $step -eq 'v1-ready') {
                        $currentPath = Join-Path $runRoot 'case\02_Agent脱敏材料\current.json'
                        $current = Get-Item -LiteralPath $currentPath -Force -ErrorAction SilentlyContinue
                        $v1Published = $current -is [IO.FileInfo] -and !($current.Attributes -band [IO.FileAttributes]::ReparsePoint)
                        # Frozen activation-v2 exposes current.json virtually, not as a disk file.
                        if ($V6 -and !$v1Published) { $v1Published = Test-B07V6Publication }
                        if (!$v1Published) {
                            $reminderMaterial = if ($V5) { 'single.png' } else { 'single.txt' }
                            Write-Host ($runtime.messages.earlyEnter -f (Join-Path $runRoot 'case'), (Join-Path $fixtureDir $reminderMaterial), (Join-Path $fixtureDir 'synthetic-small-scan.pdf'))
                            continue
                        }
                    }
                    $signal = [IO.File]::Open((Join-Path $signals "$step.signal"), 'CreateNew', 'Write', 'None')
                    $signal.Dispose()
                    Write-Host $runtime.messages.wait
                    break
                }
                Start-Sleep -Milliseconds 100
            }
        }
    }
} catch {
    $code = $_.Exception.Message
    if ($code -cnotmatch '^[A-Z][A-Z0-9_]+$') { $code = 'LAUNCH_FAILED' }
    if (!$process) {
        if (!$outStream) { $outStream = [IO.File]::Open($resultFile, 'CreateNew', 'Write', 'Read') }
        if (!$errStream) { $errStream = [IO.File]::Open($stderrFile, 'CreateNew', 'Write', 'Read') }
        $outBytes = $utf8.GetBytes("{`"status`":`"UNVERIFIED`",`"code`":`"$code`"}`n")
        $errBytes = $utf8.GetBytes("[B07] $code`n")
        $outStream.Write($outBytes, 0, $outBytes.Length)
        $errStream.Write($errBytes, 0, $errBytes.Length)
    }
    [Console]::Error.WriteLine("[B07] $code")
} finally {
    try {
        if ($process) {
            $process.WaitForExit()
            $exitCode = $process.ExitCode
            if ($outCopy) { $null = $outCopy.GetAwaiter().GetResult() }
            if ($errCopy) { $null = $errCopy.GetAwaiter().GetResult() }
        }
    } catch {
        $captureFailed = $true
        [Console]::Error.WriteLine('[B07] OUTPUT_CAPTURE')
    } finally {
        if ($process) { $process.Dispose() }
        if ($outStream) { $outStream.Dispose() }
        if ($errStream) { $errStream.Dispose() }
        [IO.File]::WriteAllText($exitFile, "$exitCode`n", $utf8)
    }
}
if (!$Smoke) {
    Write-Host ($runtime.messages.finish + " $exitCode`n$resultFile`n$stderrFile`n$exitFile")
    if ($exitCode -ne 0) { [Console]::Error.Write([IO.File]::ReadAllText($stderrFile, $utf8)) }
}
if ($captureFailed) { exit 3 }
exit $exitCode
