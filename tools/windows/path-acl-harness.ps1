[CmdletBinding()]
param()
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
Add-Type -Path (Join-Path $PSScriptRoot 'AppContainerHarness.cs')
$type = [T011.AppContainerHarness]
$flags = [Reflection.BindingFlags]'NonPublic,Static'
function Invoke-Harness([string]$method, [object[]]$arguments) {
    $info = $type.GetMethod($method,$flags)
    $parameters = $info.GetParameters()
    $nativeArgs = [object[]]::new($arguments.Length)
    for ($index = 0; $index -lt $arguments.Length; $index++) {
        $nativeArgs[$index] = [System.Management.Automation.LanguagePrimitives]::ConvertTo($arguments[$index],$parameters[$index].ParameterType)
    }
    return $info.Invoke($null,$nativeArgs)
}
$name = $null
$sid = $null
$leases = [Collections.Generic.List[object]]::new()
try {
    while ($null -ne ($line = [Console]::ReadLine())) {
        $request = $line | ConvertFrom-Json
        try {
            switch ($request.op) {
                'create' {
                    if ($null -ne $name) { throw 'Already created' }
                    $name = 'T023-' + [guid]::NewGuid().ToString('N')
                    $sid = Invoke-Harness 'CreateUniqueProfile' @($name)
                    $leases.Add((Invoke-Harness 'GrantReadExecute' @((Join-Path $repo '.runtime/python'),$sid)))
                    $leases.Add((Invoke-Harness 'GrantReadExecute' @((Join-Path $repo 'python-core/tests/path_grants_probe.py'),$sid)))
                    $response = @{ok=$true; sid=$sid.Value}
                }
                'create-publisher' {
                    if ($null -ne $name) { throw 'Already created' }
                    $name = 'WB04-' + [guid]::NewGuid().ToString('N')
                    $sid = Invoke-Harness 'CreateUniqueProfile' @($name)
                    $leases.Add((Invoke-Harness 'GrantReadExecute' @((Join-Path $repo '.runtime/python'),$sid)))
                    $leases.Add((Invoke-Harness 'GrantReadExecute' @((Join-Path $repo 'python-core/tests/publish_acl_probe.py'),$sid)))
                    $leases.Add((Invoke-Harness 'GrantReadExecute' @((Join-Path $repo 'python-core/tests/publish_safe_text_acl_probe.py'),$sid)))
                    $leases.Add((Invoke-Harness 'GrantReadExecute' @((Join-Path $repo 'python-core/desensitizer_core/sensitive/checked_io.py'),$sid)))
                    foreach ($source in (Get-ChildItem -LiteralPath (Join-Path $repo 'python-core/desensitizer_core/publish') -Filter '*.py' -File)) {
                        $leases.Add((Invoke-Harness 'GrantReadExecute' @($source.FullName,$sid)))
                    }
                    $response = @{ok=$true; sid=$sid.Value}
                }
                'create-inspector' {
                    if ($null -ne $name) { throw 'Already created' }
                    $name = 'WB04I-' + [guid]::NewGuid().ToString('N')
                    $sid = Invoke-Harness 'CreateUniqueProfile' @($name)
                    $leases.Add((Invoke-Harness 'GrantReadExecute' @((Join-Path $repo '.runtime/python'),$sid)))
                    $leases.Add((Invoke-Harness 'GrantReadExecute' @((Join-Path $repo 'python-core/tests/publish_inspect_acl_probe.py'),$sid)))
                    $response = @{ok=$true; sid=$sid.Value}
                }
                'create-agent' {
                    if ($null -ne $name) { throw 'Already created' }
                    $name = 'WB04A-' + [guid]::NewGuid().ToString('N')
                    $sid = Invoke-Harness 'CreateUniqueProfile' @($name)
                    $leases.Add((Invoke-Harness 'GrantReadExecute' @((Join-Path $repo '.runtime/python'),$sid)))
                    $leases.Add((Invoke-Harness 'GrantReadExecute' @((Join-Path $repo 'python-core/tests/agent_fixed_acl_probe.py'),$sid)))
                    $response = @{ok=$true; sid=$sid.Value}
                }
                'probe' {
                    if ($null -eq $sid) { throw 'Profile missing' }
                    $paths = @($request.paths | ForEach-Object { [IO.Path]::GetFullPath([string]$_) })
                    foreach ($path in $paths) {
                        if (-not $path.StartsWith($repo + '\.t02.3-smoke-', [StringComparison]::OrdinalIgnoreCase)) { throw 'Non-synthetic path' }
                    }
                    $arguments = [string[]](@('-I','-S','-B',(Join-Path $repo 'python-core/tests/path_grants_probe.py'),[string]$request.mode) + $paths)
                    $profile = Invoke-Harness 'GetProfileDirectory' @($sid)
                    $process = Invoke-Harness 'LaunchAppContainer' @((Join-Path $repo '.runtime/python/python.exe'),$arguments,$profile,$sid)
                    if ($process.ExitCode -ne 0 -or $process.Stderr.Length -ne 0) { throw 'Probe failed' }
                    $response = @{ok=$true; result=($process.Stdout | ConvertFrom-Json)}
                }
                'publish-probe' {
                    if ($null -eq $sid) { throw 'Profile missing' }
                    $paths = @($request.paths | ForEach-Object { [IO.Path]::GetFullPath([string]$_) })
                    if ($paths.Length -notin @(6,8)) { throw 'Invalid publish probe' }
                    foreach ($path in $paths) {
                        if (-not $path.StartsWith($repo + '\.t02.3-smoke-', [StringComparison]::OrdinalIgnoreCase)) { throw 'Non-synthetic path' }
                    }
                    if ($request.mode -notin @('granted','revoked','service')) { throw 'Invalid publish mode' }
                    foreach ($field in @('jobId','releaseId')) {
                        $parsed = [guid]::Empty
                        if (-not [guid]::TryParse([string]$request.$field,[ref]$parsed)) { throw 'Invalid publish job identifiers' }
                    }
                    if ([string]$request.rootKey -notmatch '^[a-f0-9]{64}$') { throw 'Invalid publish root key' }
                    if ([string]$request.rootIdentity -notmatch '^[a-f0-9]{8}:[a-f0-9]{16}$') { throw 'Invalid publish root identity' }
                    $arguments = [string[]](@('-I','-S','-B',(Join-Path $repo 'python-core/tests/publish_acl_probe.py'),[string]$request.mode,$sid.Value,[string]$request.jobId,[string]$request.releaseId,[string]$request.rootKey,[string]$request.rootIdentity) + $paths)
                    $profile = Invoke-Harness 'GetProfileDirectory' @($sid)
                    $process = Invoke-Harness 'LaunchAppContainer' @((Join-Path $repo '.runtime/python/python.exe'),$arguments,$profile,$sid)
                    if ($process.ExitCode -ne 0 -or $process.Stderr.Length -ne 0) { throw ('Publish probe failed: exit=' + $process.ExitCode + ' stderr=' + $process.Stderr.Substring([Math]::Max(0,$process.Stderr.Length-500))) }
                    $response = @{ok=$true; result=($process.Stdout | ConvertFrom-Json)}
                }
                'safe-text-probe' {
                    if ($null -eq $sid) { throw 'Profile missing' }
                    $paths = @($request.paths | ForEach-Object { [IO.Path]::GetFullPath([string]$_) })
                    if ($paths.Length -ne 6) { throw 'Invalid safe-text probe' }
                    foreach ($path in $paths) {
                        if (-not $path.StartsWith($repo + '\.t02.3-smoke-', [StringComparison]::OrdinalIgnoreCase)) { throw 'Non-synthetic path' }
                    }
                    $arguments = [string[]](@('-I','-S','-B',(Join-Path $repo 'python-core/tests/publish_safe_text_acl_probe.py')) + $paths)
                    $profile = Invoke-Harness 'GetProfileDirectory' @($sid)
                    $process = Invoke-Harness 'LaunchAppContainer' @((Join-Path $repo '.runtime/python/python.exe'),$arguments,$profile,$sid)
                    if ($process.ExitCode -ne 0 -or $process.Stderr.Length -ne 0) { throw ('Safe-text probe failed: exit=' + $process.ExitCode + ' stderr=' + $process.Stderr.Substring([Math]::Max(0,$process.Stderr.Length-500))) }
                    $response = @{ok=$true; result=($process.Stdout | ConvertFrom-Json)}
                }
                'inspect-probe' {
                    if ($null -eq $sid) { throw 'Profile missing' }
                    $paths = @($request.paths | ForEach-Object { [IO.Path]::GetFullPath([string]$_) })
                    if ($paths.Length -notin @(7,9)) { throw 'Invalid inspect probe' }
                    foreach ($path in $paths) {
                        if (-not $path.StartsWith($repo + '\.t02.3-smoke-', [StringComparison]::OrdinalIgnoreCase)) { throw 'Non-synthetic path' }
                    }
                    $arguments = [string[]](@('-I','-S','-B',(Join-Path $repo 'python-core/tests/publish_inspect_acl_probe.py')) + $paths)
                    $profile = Invoke-Harness 'GetProfileDirectory' @($sid)
                    $process = Invoke-Harness 'LaunchAppContainer' @((Join-Path $repo '.runtime/python/python.exe'),$arguments,$profile,$sid)
                    if ($process.ExitCode -ne 0 -or $process.Stderr.Length -ne 0) { throw ('Inspect probe failed: exit=' + $process.ExitCode + ' stderr=' + $process.Stderr.Substring([Math]::Max(0,$process.Stderr.Length-500))) }
                    $response = @{ok=$true; result=($process.Stdout | ConvertFrom-Json)}
                }
                'agent-probe' {
                    if ($null -eq $sid) { throw 'Profile missing' }
                    $paths = @($request.paths | ForEach-Object { [IO.Path]::GetFullPath([string]$_) })
                    if ($paths.Length -ne 9) { throw 'Invalid Agent probe' }
                    foreach ($path in $paths) {
                        if (-not $path.StartsWith($repo + '\.t02.3-smoke-', [StringComparison]::OrdinalIgnoreCase)) { throw 'Non-synthetic path' }
                    }
                    $arguments = [string[]](@('-I','-S','-B',(Join-Path $repo 'python-core/tests/agent_fixed_acl_probe.py')) + $paths)
                    $profile = Invoke-Harness 'GetProfileDirectory' @($sid)
                    $process = Invoke-Harness 'LaunchAppContainer' @((Join-Path $repo '.runtime/python/python.exe'),$arguments,$profile,$sid)
                    if ($process.ExitCode -ne 0 -or $process.Stderr.Length -ne 0) { throw ('Agent probe failed: exit=' + $process.ExitCode + ' stderr=' + $process.Stderr.Substring([Math]::Max(0,$process.Stderr.Length-500))) }
                    $response = @{ok=$true; result=($process.Stdout | ConvertFrom-Json)}
                }
                'close' {
                    foreach ($lease in $leases) { $lease.Dispose(); if (-not $lease.GetType().GetMethod('IsRestored',[Reflection.BindingFlags]'NonPublic,Instance').Invoke($lease,@())) { throw 'ACL restore failed' } }
                    $leases.Clear()
                    Invoke-Harness 'DeleteProfile' @($name) | Out-Null
                    if (Invoke-Harness 'ProfileStillExists' @($name)) { throw 'Profile remains' }
                    $name = $null; $sid = $null
                    $response = @{ok=$true; profileDeleted=$true; runtimeAclRestored=$true}
                }
                default { throw 'Invalid command' }
            }
            [Console]::WriteLine(($response | ConvertTo-Json -Depth 5 -Compress))
            [Console]::Out.Flush()
        } catch {
            [Console]::WriteLine((@{ok=$false;code='ACL_PROBE_FAILED';stage=$request.op;detail=$_.Exception.Message} | ConvertTo-Json -Compress))
            [Console]::Out.Flush()
            exit 1
        }
    }
} finally {
    foreach ($lease in $leases) { $lease.Dispose() }
    if ($null -ne $name) { Invoke-Harness 'DeleteProfile' @($name) | Out-Null }
}
