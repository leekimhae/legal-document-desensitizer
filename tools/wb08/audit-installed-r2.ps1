[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$AppRoot,
    [Parameter(Mandatory = $true)][string]$ManifestPath,
    [Parameter(Mandatory = $true)][string]$OutputDirectory,
    [string]$ExpectedManifestSha256 = '1bfd4497edeaf5e56acc6f7586f0191152dfab221ef7cb064f2fa4f6da90380b'
)

# Standalone reader: never dot-source, invoke, import, repair or remove target content.
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$selfName = '便携清单.json'
$exitCode = 2
$outputReady = $false
$stage = 'input'
$reparse = New-Object 'System.Collections.Generic.List[object]'
$errors = New-Object 'System.Collections.Generic.List[object]'
$missing = New-Object 'System.Collections.Generic.List[object]'
$extra = New-Object 'System.Collections.Generic.List[object]'
$mismatched = New-Object 'System.Collections.Generic.List[object]'
$report = [ordered]@{
    schemaVersion = 1
    status = 'REJECTED'
    appRoot = $AppRoot
    manifest = [ordered]@{ path = $ManifestPath; expectedSha256 = $ExpectedManifestSha256; actualSha256 = $null }
    counts = [ordered]@{ expectedFiles = 0; actualFiles = 0; matchedFiles = 0; expectedBytes = 0; actualBytes = 0 }
    missing = @(); extra = @(); mismatched = @(); reparsePoints = @(); errors = @()
    productExecuted = $false
    gates = [ordered]@{
        functionalAcceptance = $false; formalAcceptance = $false; cleanEnvironmentVerified = $false
        distributionAllowed = $false; productionReady = $false; powerLossTested = $false; wb09HandoffReady = $false
    }
}

# WB08-PATH-IDENTITY-BEGIN
# Shared verbatim with the launcher. Reflection.Emit creates only an in-memory
# system-API declaration; it never compiles source or writes compiler/TMP files.
function Get-WB08PathNativeType {
    $existing = 'WB08.Readonly.PathNative' -as [type]
    if ($null -ne $existing) { return $existing }
    $name = New-Object Reflection.AssemblyName('WB08ReadonlyPathIdentity')
    $access = [Reflection.Emit.AssemblyBuilderAccess]::Run
    if ([Reflection.Emit.AssemblyBuilder].GetMethods().Name -contains 'DefineDynamicAssembly') {
        $assembly = [Reflection.Emit.AssemblyBuilder]::DefineDynamicAssembly($name, $access)
    } else { $assembly = [AppDomain]::CurrentDomain.DefineDynamicAssembly($name, $access) }
    $module = $assembly.DefineDynamicModule('PathIdentity')
    $type = $module.DefineType('WB08.Readonly.PathNative', [Reflection.TypeAttributes]'Public, Abstract, Sealed')
    $methods = @(
        @{ Name = 'CreateFileW'; Result = [IntPtr]; Arguments = [type[]]@([string], [uint32], [uint32], [IntPtr], [uint32], [uint32], [IntPtr]) },
        @{ Name = 'GetFinalPathNameByHandleW'; Result = [uint32]; Arguments = [type[]]@([IntPtr], [Text.StringBuilder], [uint32], [uint32]) },
        @{ Name = 'CloseHandle'; Result = [bool]; Arguments = [type[]]@([IntPtr]) }
    )
    foreach ($declaration in $methods) {
        $method = $type.DefinePInvokeMethod($declaration.Name, 'kernel32.dll',
            [Reflection.MethodAttributes]'Public, Static, PinvokeImpl', [Reflection.CallingConventions]::Standard,
            $declaration.Result, $declaration.Arguments, [Runtime.InteropServices.CallingConvention]::Winapi,
            [Runtime.InteropServices.CharSet]::Unicode)
        $method.SetImplementationFlags([Reflection.MethodImplAttributes]::PreserveSig)
    }
    return $type.CreateType()
}

function Assert-WB08PlainPathChain([string]$Path) {
    $current = $Path
    while (-not [string]::IsNullOrEmpty($current)) {
        $attributes = $null
        try { $attributes = [IO.File]::GetAttributes($current) }
        catch [IO.FileNotFoundException] { }
        catch [IO.DirectoryNotFoundException] { }
        if ($null -ne $attributes -and ($attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
            throw "REPARSE_PATH_ANCESTOR: $current"
        }
        $current = [IO.Path]::GetDirectoryName($current)
    }
}

function Get-WB08PhysicalPathIdentity([string]$Path) {
    # Check the original chain before resolving aliases; a link must never vanish
    # merely because its final target has an otherwise acceptable physical name.
    Assert-WB08PlainPathChain $Path
    $pending = New-Object 'System.Collections.Generic.Stack[string]'
    $existing = $Path
    while (-not [IO.Directory]::Exists($existing) -and -not [IO.File]::Exists($existing)) {
        $pending.Push([IO.Path]::GetFileName($existing))
        $parent = [IO.Path]::GetDirectoryName($existing)
        if ([string]::IsNullOrEmpty($parent)) { throw 'PATH_IDENTITY_EXISTING_ANCESTOR_REQUIRED' }
        $existing = $parent
    }
    $native = Get-WB08PathNativeType
    # Metadata-only open, share read/write/delete, OPEN_EXISTING and directory support.
    $handle = $native::CreateFileW($existing, 0, 7, [IntPtr]::Zero, 3, 0x02000000, [IntPtr]::Zero)
    if ($handle -eq [IntPtr]::Zero -or $handle -eq [IntPtr](-1)) { throw 'PATH_IDENTITY_HANDLE_OPEN_FAILED' }
    try {
        $capacity = 512
        do {
            $buffer = New-Object Text.StringBuilder($capacity)
            # VOLUME_NAME_GUID makes both DOS short names and SUBST drives converge.
            $length = $native::GetFinalPathNameByHandleW($handle, $buffer, $capacity, 1)
            if ($length -eq 0) { throw 'PATH_IDENTITY_FINAL_NAME_FAILED' }
            $complete = $length -lt $capacity
            if (-not $complete) { $capacity = [int]$length + 1 }
        } while (-not $complete)
        $identity = $buffer.ToString().TrimEnd([char[]]'\/')
    } finally { [void]$native::CloseHandle($handle) }
    Assert-WB08PlainPathChain $Path
    while ($pending.Count -gt 0) { $identity += '\' + $pending.Pop() }
    return $identity
}
# WB08-PATH-IDENTITY-END

function Normalize-LocalPath([string]$Path) {
    if ([string]::IsNullOrWhiteSpace($Path) -or $Path -notmatch '^[A-Za-z]:[\\/]') {
        throw 'Only absolute local drive paths are accepted.'
    }
    if ($Path.Substring(2) -match '[:*?"<>|\x00-\x1f]' -or $Path -match '[ .]([\\/]|$)') {
        throw 'An input path contains an invalid or ambiguous Windows path component.'
    }
    $full = [IO.Path]::GetFullPath($Path)
    $driveRoot = [IO.Path]::GetPathRoot($full)
    if ($full.Length -gt $driveRoot.Length) { $full = $full.TrimEnd([char[]]'\/') }
    return $full
}

function Test-IsWithin([string]$Path, [string]$Parent) {
    return $Path.Equals($Parent, [StringComparison]::OrdinalIgnoreCase) -or
        $Path.StartsWith($Parent.TrimEnd([char[]]'\/') + '\', [StringComparison]::OrdinalIgnoreCase)
}

function Get-OptionalAttributes([string]$Path) {
    try { return [IO.File]::GetAttributes($Path) }
    catch [IO.FileNotFoundException] { return $null }
    catch [IO.DirectoryNotFoundException] { return $null }
}

function Assert-NoReparseAncestors([string]$Path) {
    $current = $Path
    while (-not [string]::IsNullOrEmpty($current)) {
        $attributes = Get-OptionalAttributes $current
        if ($null -ne $attributes -and ($attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
            $reparse.Add([ordered]@{ path = $current; kind = 'reparse-point' })
            $script:exitCode = 2
            throw "Reparse point is not allowed: $current"
        }
        $parent = [IO.Path]::GetDirectoryName($current)
        if ($parent -eq $current) { break }
        $current = $parent
    }
}

function New-SafeOutputDirectory([string]$Path) {
    Assert-NoReparseAncestors $Path
    if ($null -ne (Get-OptionalAttributes $Path)) { throw 'OutputDirectory must not already exist.' }
    $pending = New-Object 'System.Collections.Generic.Stack[string]'
    $parent = [IO.Path]::GetDirectoryName($Path)
    while ($null -eq (Get-OptionalAttributes $parent)) {
        $pending.Push($parent)
        $parent = [IO.Path]::GetDirectoryName($parent)
    }
    if (-not [IO.Directory]::Exists($parent)) { throw 'An output ancestor is not a directory.' }
    while ($pending.Count -gt 0) {
        $next = $pending.Pop()
        Assert-NoReparseAncestors $next
        [void][IO.Directory]::CreateDirectory($next)
        Assert-NoReparseAncestors $next
    }
    Assert-NoReparseAncestors $Path
    # New-Item without Force rejects an existing leaf instead of reusing a receipt directory.
    $null = New-Item -ItemType Directory -Path $Path -ErrorAction Stop
    Assert-NoReparseAncestors $Path
}

function Get-ReadStream([string]$Path) {
    Assert-NoReparseAncestors $Path
    $attributes = [IO.File]::GetAttributes($Path)
    if (($attributes -band [IO.FileAttributes]::Directory) -ne 0) { throw "Expected a regular file: $Path" }
    return [IO.File]::Open($Path, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
}

function Get-StreamDigest($Stream) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash($Stream))).Replace('-', '').ToLowerInvariant() }
    finally { $sha.Dispose() }
}

function Assert-ManifestMemberPath($Path) {
    if ($Path -isnot [string] -or [string]::IsNullOrWhiteSpace($Path) -or
        $Path -match '[\\:*?"<>|\x00-\x1f]' -or $Path.StartsWith('/')) {
        throw 'Manifest contains an invalid relative file path.'
    }
    foreach ($part in $Path.Split('/')) {
        if ([string]::IsNullOrEmpty($part) -or $part -eq '.' -or $part -eq '..' -or
            $part -match '[ .]$' -or $part -match '^(?i:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)') {
            throw 'Manifest contains a forbidden or ambiguous Windows file path.'
        }
    }
}

function Test-NonnegativeInteger($Value) {
    return ($Value -is [int] -or $Value -is [long] -or $Value -is [decimal] -or $Value -is [double]) -and
        $Value -ge 0 -and $Value -le 9007199254740991 -and [Math]::Floor([double]$Value) -eq $Value
}

try {
    $app = Normalize-LocalPath $AppRoot
    $manifestFile = Normalize-LocalPath $ManifestPath
    $output = Normalize-LocalPath $OutputDirectory
    $report.appRoot = $app
    $report.manifest.path = $manifestFile
    if ($app -eq [IO.Path]::GetPathRoot($app)) { throw 'AppRoot must not be a drive root.' }
    # Refuse source aliases before creating output: their target might overlap it.
    Assert-NoReparseAncestors $app
    Assert-NoReparseAncestors $manifestFile
    Assert-NoReparseAncestors $output
    $appIdentity = Get-WB08PhysicalPathIdentity $app
    $manifestIdentity = Get-WB08PhysicalPathIdentity $manifestFile
    $outputIdentity = Get-WB08PhysicalPathIdentity $output
    if ((Test-IsWithin $outputIdentity $appIdentity) -or (Test-IsWithin $appIdentity $outputIdentity)) {
        throw 'OutputDirectory and AppRoot must not physically overlap in either direction.'
    }
    if (Test-IsWithin $manifestIdentity $appIdentity) { throw 'ManifestPath must be physically outside AppRoot.' }
    if ((Test-IsWithin $manifestIdentity $outputIdentity) -or (Test-IsWithin $outputIdentity $manifestIdentity)) {
        throw 'ManifestPath must be physically separate from OutputDirectory.'
    }
    New-SafeOutputDirectory $output
    $outputReady = $true
    if (-not [IO.Directory]::Exists($app)) { throw 'AppRoot must be an existing directory.' }
    if (Test-IsWithin $manifestFile $app) { throw 'ManifestPath must be outside AppRoot.' }
    if ((Test-IsWithin $manifestFile $output) -or (Test-IsWithin $output $manifestFile)) {
        throw 'ManifestPath must be separate from OutputDirectory.'
    }
    if ($ExpectedManifestSha256 -notmatch '^[a-fA-F0-9]{64}$') { throw 'ExpectedManifestSha256 must contain exactly 64 hexadecimal characters.' }
    $report.manifest.expectedSha256 = $ExpectedManifestSha256.ToLowerInvariant()
    if (-not [IO.File]::Exists($manifestFile)) { throw 'ManifestPath must be an existing regular file.' }
    Assert-NoReparseAncestors $manifestFile
    $stage = 'manifest'
    $exitCode = 1
    $manifestStream = Get-ReadStream $manifestFile
    try {
        $manifestBytes = $manifestStream.Length
        $manifestHash = Get-StreamDigest $manifestStream
        $report.manifest.actualSha256 = $manifestHash
        $exitCode = 2
        if ($manifestHash -ne $report.manifest.expectedSha256) { throw 'Manifest SHA256 does not match the trusted anchor.' }
        $manifestStream.Position = 0
        $reader = New-Object IO.StreamReader($manifestStream, (New-Object Text.UTF8Encoding($false, $true)), $true, 4096, $true)
        try {
            try { $manifest = ConvertFrom-Json -InputObject $reader.ReadToEnd() }
            catch { throw 'Manifest JSON could not be parsed.' }
        } finally { $reader.Dispose() }
    } finally { $manifestStream.Dispose() }

    if (-not (Test-NonnegativeInteger $manifest.schemaVersion) -or $manifest.schemaVersion -ne 1 -or $manifest.selfDigestExcluded -cne $selfName -or
        $manifest.entries -isnot [array] -or -not (Test-NonnegativeInteger $manifest.declaredEntries) -or
        -not (Test-NonnegativeInteger $manifest.declaredBytes)) { throw 'Manifest schema or declared totals are invalid.' }
    $expected = New-Object 'System.Collections.Generic.Dictionary[string,object]' ([StringComparer]::OrdinalIgnoreCase)
    [long]$expectedBytes = $manifestBytes
    foreach ($entry in $manifest.entries) {
        Assert-ManifestMemberPath $entry.path
        if ($entry.path.Equals($selfName, [StringComparison]::OrdinalIgnoreCase) -or $expected.ContainsKey($entry.path)) {
            throw 'Manifest repeats a file path or its excluded self-digest member.'
        }
        if (-not (Test-NonnegativeInteger $entry.bytes) -or $entry.sha256 -isnot [string] -or $entry.sha256 -notmatch '^[a-fA-F0-9]{64}$') {
            throw 'Manifest file size or SHA256 is invalid.'
        }
        $expected.Add($entry.path, [ordered]@{ bytes = [long]$entry.bytes; sha256 = $entry.sha256.ToLowerInvariant() })
        $expectedBytes += [long]$entry.bytes
    }
    foreach ($name in $expected.Keys) {
        $prefix = $name
        while ($prefix.Contains('/')) {
            $prefix = $prefix.Substring(0, $prefix.LastIndexOf('/'))
            if ($expected.ContainsKey($prefix) -or $prefix.Equals($selfName, [StringComparison]::OrdinalIgnoreCase)) {
                throw 'Manifest contains a file/directory path collision.'
            }
        }
    }
    $expected.Add($selfName, [ordered]@{ bytes = [long]$manifestBytes; sha256 = $manifestHash })
    if ($manifest.declaredEntries -ne $expected.Count -or $manifest.declaredBytes -ne $expectedBytes) {
        throw 'Manifest declared count or bytes do not match its complete member set.'
    }
    $report.counts.expectedFiles = $expected.Count
    $report.counts.expectedBytes = $expectedBytes

    $stage = 'source-enumeration'
    $exitCode = 1
    $actual = New-Object 'System.Collections.Generic.Dictionary[string,object]' ([StringComparer]::OrdinalIgnoreCase)
    $directories = New-Object 'System.Collections.Generic.Stack[string]'
    $directories.Push($app)
    while ($directories.Count -gt 0) {
        $directory = $directories.Pop()
        Assert-NoReparseAncestors $directory
        foreach ($path in [IO.Directory]::EnumerateFileSystemEntries($directory)) {
            $attributes = [IO.File]::GetAttributes($path)
            if (($attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
                $reparse.Add([ordered]@{ path = $path; kind = 'reparse-point' })
                continue
            }
            if (($attributes -band [IO.FileAttributes]::Directory) -ne 0) { $directories.Push($path); continue }
            $name = $path.Substring($app.Length + 1).Replace('\', '/')
            if ($actual.ContainsKey($name)) { $exitCode = 2; throw 'Source contains case-insensitive duplicate paths.' }
            $actual.Add($name, $path)
        }
    }
    if ($reparse.Count -gt 0) { $exitCode = 2; throw 'Source contains reparse points; no linked content was followed.' }
    $report.counts.actualFiles = $actual.Count
    foreach ($name in $expected.Keys) { if (-not $actual.ContainsKey($name)) { $missing.Add($name) } }
    $stage = 'source-hash'
    $completed = 0
    foreach ($name in $actual.Keys) {
        $path = $actual[$name]
        try {
            $stream = Get-ReadStream $path
            try { $bytes = $stream.Length; $digest = Get-StreamDigest $stream }
            finally { $stream.Dispose() }
            $report.counts.actualBytes += $bytes
            if (-not $expected.ContainsKey($name)) { $extra.Add($name) }
            else {
                $pin = $expected[$name]
                if ($bytes -ne $pin.bytes -or $digest -ne $pin.sha256) {
                    $mismatched.Add([ordered]@{ path = $name; expectedBytes = $pin.bytes; actualBytes = $bytes; expectedSha256 = $pin.sha256; actualSha256 = $digest })
                } else { $report.counts.matchedFiles++ }
            }
        } catch {
            $errors.Add([ordered]@{ stage = $stage; path = $name; message = $_.Exception.Message })
        }
        $completed++
        if ($completed % 250 -eq 0) { Write-Output "Hashed $completed / $($actual.Count) regular files." }
    }
    # A second metadata walk detects concurrent additions/removals and new links.
    $stage = 'source-final-check'
    $final = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
    $directories.Push($app)
    while ($directories.Count -gt 0) {
        $directory = $directories.Pop()
        Assert-NoReparseAncestors $directory
        foreach ($path in [IO.Directory]::EnumerateFileSystemEntries($directory)) {
            $attributes = [IO.File]::GetAttributes($path)
            if (($attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
                $reparse.Add([ordered]@{ path = $path; kind = 'reparse-point' }); continue
            }
            if (($attributes -band [IO.FileAttributes]::Directory) -ne 0) { $directories.Push($path); continue }
            $name = $path.Substring($app.Length + 1).Replace('\', '/')
            if (-not $final.Add($name)) { $exitCode = 2; throw 'Source contains case-insensitive duplicate paths.' }
            if (-not $actual.ContainsKey($name)) { $errors.Add([ordered]@{ stage = $stage; path = $name; message = 'A file appeared during the audit.' }) }
        }
    }
    foreach ($name in $actual.Keys) {
        if (-not $final.Contains($name)) { $errors.Add([ordered]@{ stage = $stage; path = $name; message = 'A file disappeared during the audit.' }) }
    }
    if ($reparse.Count -gt 0) { $exitCode = 2; throw 'Source acquired a reparse point during the audit.' }
    if ($missing.Count -eq 0 -and $extra.Count -eq 0 -and $mismatched.Count -eq 0 -and $errors.Count -eq 0) {
        $exitCode = 0
        $report.status = 'PASS'
    } else { $report.status = 'DIFFERENT' }
} catch {
    $errors.Add([ordered]@{ stage = $stage; path = $null; message = $_.Exception.Message })
    if ($exitCode -eq 2) { $report.status = 'REJECTED' } else { $report.status = 'DIFFERENT' }
}

$report.missing = @($missing.ToArray())
$report.extra = @($extra.ToArray())
$report.mismatched = @($mismatched.ToArray())
$report.reparsePoints = @($reparse.ToArray())
$report.errors = @($errors.ToArray())
if ($outputReady) {
    try {
        Assert-NoReparseAncestors $output
        $reportPath = [IO.Path]::Combine($output, 'report.json')
        $serialized = ConvertTo-Json -InputObject $report -Depth 10
        # CreateNew also refuses a late replacement report instead of overwriting it.
        $receiptStream = [IO.File]::Open($reportPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
        try {
            $writer = New-Object IO.StreamWriter($receiptStream, (New-Object Text.UTF8Encoding($false)))
            try { $writer.Write($serialized); $writer.Flush() } finally { $writer.Dispose() }
        } finally { $receiptStream.Dispose() }
    } catch {
        $exitCode = 1
        $report.status = 'DIFFERENT'
        Write-Output "Receipt could not be written: $($_.Exception.Message)"
    }
}
Write-Output "Read-only R2 audit: $($report.status); expected=$($report.counts.expectedFiles), actual=$($report.counts.actualFiles), matched=$($report.counts.matchedFiles); exit=$exitCode."
foreach ($failure in $errors) { Write-Output "Error [$($failure.stage)]: $($failure.message)" }
exit $exitCode
