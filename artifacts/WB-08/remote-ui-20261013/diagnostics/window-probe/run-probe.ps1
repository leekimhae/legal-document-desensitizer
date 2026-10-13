$ErrorActionPreference = 'Stop'
$probeRoot = [IO.Path]::GetFullPath($PSScriptRoot)
$repositoryRoot = [IO.Path]::GetFullPath((Join-Path $probeRoot '..\..\..\..\..'))
$electron = Join-Path $repositoryRoot 'node_modules\electron\dist\electron.exe'
if (-not (Test-Path -LiteralPath $electron -PathType Leaf)) { throw 'PROBE_ELECTRON_MISSING' }
if ($env:ELECTRON_RUN_AS_NODE) { throw 'PROBE_RUN_AS_NODE' }
Add-Type -Namespace WB08WindowProbe -Name Native -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool IsWindowVisible(System.IntPtr window);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool IsWindow(System.IntPtr window);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern uint GetWindowThreadProcessId(System.IntPtr window, out uint processId);
'@
$runId = [guid]::NewGuid().ToString('D')
$rows = @()
foreach ($style in @('Hidden', 'Normal')) {
  $ownedUserData = [IO.Path]::GetFullPath((Join-Path $probeRoot ('owned-user-data-' + $runId + '-' + $style)))
  $resultPath = Join-Path $probeRoot ($style.ToLowerInvariant() + '-' + $runId + '-result.json')
  $env:WB08_PROBE_STYLE = $style
  $env:WB08_PROBE_USER_DATA = $ownedUserData
  $env:WB08_PROBE_OUTPUT = $resultPath
  $startedAt = [DateTime]::UtcNow.ToString('o')
  $process = Start-Process -FilePath $electron -ArgumentList ('"' + $probeRoot.TrimEnd('\') + '"') -WorkingDirectory $probeRoot -WindowStyle $style -PassThru
  $nativeSamples = @()
  $timer = [Diagnostics.Stopwatch]::StartNew()
  while (-not $process.HasExited -and $timer.ElapsedMilliseconds -lt 16000) {
    Start-Sleep -Milliseconds 200
    if (Test-Path -LiteralPath $resultPath -PathType Leaf) {
      try {
        $state = Get-Content -LiteralPath $resultPath -Raw -Encoding UTF8 | ConvertFrom-Json
        $snapshot = @($state.events | Where-Object { $_.nativeHandleHex }) | Select-Object -Last 1
        if ($snapshot) {
          $handle = [IntPtr]([Convert]::ToInt64($snapshot.nativeHandleHex, 16))
          [uint32]$windowProcessId = 0
          [void][WB08WindowProbe.Native]::GetWindowThreadProcessId($handle, [ref]$windowProcessId)
          $nativeSamples += [pscustomobject]@{at=[DateTime]::UtcNow.ToString('o');phase=$snapshot.phase;windowExists=[WB08WindowProbe.Native]::IsWindow($handle);windowVisible=[WB08WindowProbe.Native]::IsWindowVisible($handle);windowPid=$windowProcessId;matchesSpawnPid=($windowProcessId -eq $process.Id)}
        }
      } catch { }
    }
  }
  $process.Refresh()
  $exited = $process.HasExited
  $exitCode = $null
  if ($exited) { $process.WaitForExit(); $exitCode = $process.ExitCode }
  Start-Sleep -Milliseconds 500
  $ownedProcesses = @(Get-CimInstance Win32_Process -Filter "Name = 'electron.exe'" | Where-Object {
    $_.CommandLine -and ($_.CommandLine.IndexOf($probeRoot, [StringComparison]::OrdinalIgnoreCase) -ge 0 -or $_.CommandLine.IndexOf($ownedUserData, [StringComparison]::OrdinalIgnoreCase) -ge 0)
  } | Select-Object ProcessId,ParentProcessId)
  $removed = $false
  if ($exited -and $ownedProcesses.Count -eq 0 -and (Test-Path -LiteralPath $ownedUserData)) {
    $resolvedUserData = (Resolve-Path -LiteralPath $ownedUserData).Path
    $expectedPrefix = $probeRoot.TrimEnd('\') + '\'
    if (-not $resolvedUserData.StartsWith($expectedPrefix, [StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetFileName($resolvedUserData) -ne ('owned-user-data-' + $runId + '-' + $style)) { throw 'PROBE_CLEANUP_BOUNDARY' }
    if ((Get-Item -LiteralPath $resolvedUserData -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'PROBE_CLEANUP_REPARSE' }
    Remove-Item -LiteralPath $resolvedUserData -Recurse -Force
    $removed = -not (Test-Path -LiteralPath $ownedUserData)
  }
  $rows += [pscustomobject]@{style=$style;startedAt=$startedAt;endedAt=[DateTime]::UtcNow.ToString('o');spawnPid=$process.Id;exited=$exited;exitCode=$exitCode;timedOut=(-not $exited);nativeSamples=$nativeSamples;remainingOwnedProcesses=$ownedProcesses;ownedUserData=$ownedUserData;userDataRemoved=$removed;resultPath=$resultPath}
}
$os = Get-CimInstance Win32_OperatingSystem | Select-Object Caption,Version,BuildNumber,OSArchitecture
$files = @('package.json','main.cjs','run-probe.ps1') | ForEach-Object { $path=Join-Path $probeRoot $_; [pscustomobject]@{path=$path;sha256=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()} }
$report = [pscustomobject]@{schemaVersion=1;kind='isolated-windowstyle-comparison';runId=$runId;at=[DateTime]::UtcNow.ToString('o');environment=[pscustomobject]@{powerShell=$PSVersionTable.PSVersion.ToString();powerShellEdition=$PSVersionTable.PSEdition;os=$os;electron=$electron};launchRoute='Windows PowerShell 5.1 Start-Process with WindowStyle Hidden/Normal and PassThru; no stream redirection';productImported=$false;caseAccessed=$false;nonOwnedProcessesStopped=$false;files=$files;runs=$rows}
$report | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $probeRoot 'comparison.json') -Encoding UTF8
$rows | Select-Object style,spawnPid,exited,exitCode,timedOut,userDataRemoved,@{Name='remainingOwnedProcessCount';Expression={$_.remainingOwnedProcesses.Count}} | ConvertTo-Json -Compress
