[CmdletBinding()]
param()
# WB08 final synthetic-only result collector. No product execution.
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

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Get-WB08VMCollectorIdentity {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return [pscustomobject]@{ machine = [Environment]::MachineName; user = $env:USERNAME; profile = $env:USERPROFILE
        isAdministrator = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) }
}

function Get-R17CollectorWorkspaceScope {
    $runRoot='C:\Users\Public\Documents\WB08-Acceptance\results\full17-20261116-01'
    $positive=[IO.File]::ReadAllText((Join-Path $runRoot 'step01-materials.json'))|ConvertFrom-Json
    $negative=[IO.File]::ReadAllText((Join-Path $runRoot 'negative-case.json'))|ConvertFrom-Json
    if($positive.status -cne 'PASS' -or $positive.workspace.caseLabel -cne 'WB08-VM-R4-20261113-正例' -or $negative.caseLabel -cne 'WB08-VM-R4-20261113-负例'){throw 'R17_COLLECTOR_CASE_BINDING'}
    if($positive.workspace.publishRoot -ine 'C:\Users\小李\Desktop\WB08虚拟机输出-R4-20261113-第17次\正例\02_Agent脱敏材料' -or $negative.publishRoot -ine 'C:\Users\小李\Desktop\WB08虚拟机输出-R4-20261113-第17次\负例\02_Agent脱敏材料'){throw 'R17_COLLECTOR_OUTPUT_BINDING'}
    Assert-WB08Uuid $positive.workspace.workspaceId;Assert-WB08Uuid $negative.workspaceId
    if($positive.workspace.workspaceId -ceq $negative.workspaceId){throw 'R17_COLLECTOR_DISTINCT_CASES_REQUIRED'}
    return @{positiveId=$positive.workspace.workspaceId;negativeId=$negative.workspaceId}
}
function Get-R17TestedSoftwareSnapshot {
    $software='C:\PaddleCandidate-05\CaseRedactor-Paddle'
    $expected='{"out/main/index.js":"00b4022e23954b75b903193712ae1a464df021fa91e83ff232c70b0355113e41","out/preload/index.js":"288a9330e09efc254606b092f00240f8cc05a30de36f5b1855f3cdae5ae213a5","out/renderer/index.html":"beaa66d064bd623af9b221ff9cb03d3dd01b904436ad3f282cb56dee8afcdda3","便携清单.json":"9a76c12427fa3d0b90c7bfea0c92ee4b998ec6f626243bdc1bcb5036fc42cc87","out/native/MineruHost.exe":"9f6ffa03f1e4cdf4b82f0aba4bef3d6fd93ed37318c1c8fb830f572b627a122f","out/native/SidecarHost.exe":"65edefb9ea8ba74405a407cc26e307e64bc394979960377d044f92adbad23b91"}'|ConvertFrom-Json
    $observed=[ordered]@{}
    foreach($entry in $expected.PSObject.Properties){
        $path=Join-Path $software $entry.Name
        Assert-WB08PlainPathChain $path
        $hash=(Get-FileHash -LiteralPath $path -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()
        if($hash -cne $entry.Value){throw ('R17_TESTED_SOFTWARE_HASH_DIFFERS '+$entry.Name)}
        $observed[$entry.Name]=$hash
    }
    return [ordered]@{root=$software;readbackUtc=[DateTime]::UtcNow.ToString('o');pins=$observed;deploymentReceiptSha256=$null;preflightReceiptSha256=(Get-FileHash -LiteralPath 'C:\Users\Public\Documents\WB08-Acceptance\results\full17-20261116-01\preflight-binding.json' -Algorithm SHA256).Hash.ToLowerInvariant();snapshotSource='Current installed files; six exact pins; no product execution'}
}

function Get-WB08FinalContext {
    $identity = Get-WB08VMCollectorIdentity
    if ($identity.machine -cne 'DESKTOP-NTBK127') { throw 'VM_TARGET_MACHINE_REQUIRED' }
    if ($identity.user -cne '小李') { throw 'VM_USER_REQUIRED' }
    if ($identity.profile -ine 'C:\Users\小李') { throw 'VM_PROFILE_REQUIRED' }
    if ($identity.isAdministrator) { throw 'DO_NOT_RUN_ELEVATED' }
    $round = Get-R17CollectorWorkspaceScope
    $snapshot = Get-R17TestedSoftwareSnapshot
    return @{
        Bundle = 'C:\Users\Public\Documents\WB08-Acceptance\results\full17-20261116-01\external-tools'
        CandidateBundle = 'C:\WB08独立验收-R4-20261113\WB08终测-20261112'
        Workspaces = 'C:\Users\小李\AppData\Local\CaseRedactor\workspaces'
        Positive = 'C:\Users\小李\Desktop\WB08虚拟机输出-R4-20261113-第17次\正例'
        Negative = 'C:\Users\小李\Desktop\WB08虚拟机输出-R4-20261113-第17次\负例'
        WorkspaceIds = @($round.positiveId, $round.negativeId)
        TestedSoftwareSnapshot = $snapshot
    }
}
function Assert-WB08Path([string]$Path) {
    if ($Path -notmatch '^[A-Za-z]:\\' -or $Path -match '[/*?"<>|\x00-\x1f]' -or $Path.Substring(2).Contains(':') -or
        $Path -match '(^|\\)\.\.?($|\\)|[ .]($|\\)') { throw 'LOCAL_PLAIN_PATH_REQUIRED' }
    if ([IO.Path]::GetFullPath($Path) -ine $Path.TrimEnd('\')) { throw 'NORMALIZED_PATH_REQUIRED' }
    Assert-WB08PlainPathChain $Path
}
function Test-WB08Within([string]$Path, [string]$Root) {
    return $Path.Equals($Root, [StringComparison]::OrdinalIgnoreCase) -or
        $Path.StartsWith($Root.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)
}
function Assert-WB08Disjoint([string]$A, [string]$B) {
    $x = Get-WB08PhysicalPathIdentity $A; $y = Get-WB08PhysicalPathIdentity $B
    if ((Test-WB08Within $x $y) -or (Test-WB08Within $y $x)) { throw 'PHYSICAL_SOURCE_OUTPUT_OVERLAP' }
}
function Get-WB08Digest($Stream) {
    $hash = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($hash.ComputeHash($Stream))).Replace('-', '').ToLowerInvariant() }
    finally { $hash.Dispose() }
}
function Open-WB08Source([string]$Path) {
    Assert-WB08Path $Path
    if (([IO.File]::GetAttributes($Path) -band [IO.FileAttributes]::Directory) -ne 0) { throw 'REGULAR_FILE_REQUIRED' }
    # Share read only: an existing writer or deletion lease makes collection fail.
    return [IO.File]::Open($Path, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
}
function Read-WB08Metadata([string]$Path) {
    $stream = Open-WB08Source $Path
    try {
        if ($stream.Length -gt 65536) { throw 'METADATA_SIZE_LIMIT' }
        $reader = New-Object IO.StreamReader($stream, (New-Object Text.UTF8Encoding($false, $true)), $false)
        try { $text = $reader.ReadToEnd() } finally { $reader.Dispose() }
        if ((Get-Command ConvertFrom-Json).Parameters.ContainsKey('DateKind')) {
            return ($text | ConvertFrom-Json -DateKind String -ErrorAction Stop)
        }
        return ($text | ConvertFrom-Json -ErrorAction Stop)
    } finally { $stream.Dispose() }
}
function Assert-WB08Keys($Value, [string[]]$Keys) {
    if ($null -eq $Value -or $Value -isnot [pscustomobject]) { throw 'MANIFEST_OBJECT_REQUIRED' }
    $actual = @($Value.PSObject.Properties.Name | Sort-Object)
    if (($actual -join '|') -cne (($Keys | Sort-Object) -join '|')) { throw 'MANIFEST_KEYS_INVALID' }
}
function Test-WB08Integer($Value, [long]$Minimum, [long]$Maximum) {
    return ($Value -is [int] -or $Value -is [long] -or $Value -is [double] -or $Value -is [decimal]) -and
        $Value -ge $Minimum -and $Value -le $Maximum -and [Math]::Floor([double]$Value) -eq $Value
}
function Assert-WB08Uuid($Value) {
    if ($Value -isnot [string] -or $Value -cnotmatch '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$') { throw 'MANIFEST_UUID_INVALID' }
}
function Assert-WB08Binding($Value, [string]$Role) {
    $extra = 'parentIdentity'; if ($Role -eq 'case') { $extra = 'appendLedgerIdentity' }
    Assert-WB08Keys $Value @('rootIdentity', 'epochId', 'formatSha256', $extra)
    Assert-WB08Uuid $Value.epochId
    foreach ($key in @('rootIdentity', $extra)) {
        if ($Value.$key -isnot [string] -or $Value.$key -cnotmatch '^[0-9a-f]{8}:[0-9a-f]{16}$') { throw 'MANIFEST_IDENTITY_INVALID' }
    }
    if ($Value.formatSha256 -isnot [string] -or $Value.formatSha256 -cnotmatch '^[0-9a-f]{64}$') { throw 'MANIFEST_DIGEST_INVALID' }
}
function Get-WB08Case([string]$Root, [string]$Id, $Context) {
    Assert-WB08Uuid $Id
    $config = Join-Path $Root '00_任务配置'
    if ([IO.File]::Exists((Join-Path $config '.write-lock'))) { throw 'WORKSPACE_WRITE_LOCK_PRESENT' }
    $pointerPath = Join-Path $config 'current.json'
    $pointer = Read-WB08Metadata $pointerPath
    Assert-WB08Keys $pointer @('schemaVersion', 'workspaceId', 'revision', 'manifestSha256')
    if (-not (Test-WB08Integer $pointer.schemaVersion 1 1) -or $pointer.workspaceId -cne $Id -or
        -not (Test-WB08Integer $pointer.revision 1 99999999) -or $pointer.manifestSha256 -cnotmatch '^[0-9a-f]{64}$') { throw 'CONFIGURATION_POINTER_INVALID' }
    $versionPath = Join-Path $config ('versions\' + ('{0:D8}' -f [long]$pointer.revision) + '.json')
    $stream = Open-WB08Source $versionPath
    try { if ((Get-WB08Digest $stream) -cne $pointer.manifestSha256) { throw 'MANIFEST_HASH_MISMATCH' } } finally { $stream.Dispose() }
    $m = Read-WB08Metadata $versionPath
    $keys = @('schemaVersion','dataVersion','layoutVersion','workspaceId','revision','caseLabel','appVersion','createdAt','updatedAt','publishRoot')
    if ($m.schemaVersion -eq 2) { $keys += 'storage' }
    Assert-WB08Keys $m $keys
    if (-not (Test-WB08Integer $m.schemaVersion 1 2) -or -not (Test-WB08Integer $m.dataVersion $m.schemaVersion $m.schemaVersion) -or
        -not (Test-WB08Integer $m.layoutVersion $m.schemaVersion $m.schemaVersion) -or $m.workspaceId -cne $Id -or
        -not (Test-WB08Integer $m.revision $pointer.revision $pointer.revision)) { throw 'MANIFEST_VERSION_OR_BINDING_INVALID' }
    if ($m.appVersion -isnot [string] -or $m.appVersion -cnotmatch '^\d+\.\d+\.\d+$' -or
        $m.caseLabel -isnot [string] -or $m.caseLabel.Length -lt 1 -or $m.caseLabel.Length -gt 80 -or
        $m.caseLabel -match '[\x00-\x1f\x7f]' -or $m.caseLabel -cne $m.caseLabel.Trim()) { throw 'MANIFEST_TEXT_INVALID' }
    foreach ($key in @('createdAt','updatedAt')) {
        if ($m.$key -isnot [string] -or $m.$key -notmatch '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$') { throw 'MANIFEST_TIME_INVALID' }
        $parsed = [DateTimeOffset]::MinValue
        if (-not [DateTimeOffset]::TryParse($m.$key, [ref]$parsed)) { throw 'MANIFEST_TIME_INVALID' }
    }
    if ($m.schemaVersion -eq 2) {
        Assert-WB08Keys $m.storage @('protocol','case','publication')
        if ($m.storage.protocol -cne 'wb05-activation-v2') { throw 'MANIFEST_PROTOCOL_INVALID' }
        Assert-WB08Binding $m.storage.case 'case'; Assert-WB08Binding $m.storage.publication 'publication'
        if ($m.storage.case.epochId -ceq $m.storage.publication.epochId) { throw 'MANIFEST_EPOCH_COLLISION' }
    }
    $role = $null; $publishParent = $null
    if ($m.caseLabel -ceq 'WB08-VM-R4-20261113-正例') { $role = 'positive'; $publishParent = $Context.Positive }
    if ($m.caseLabel -ceq 'WB08-VM-R4-20261113-负例') { $role = 'negative'; $publishParent = $Context.Negative }
    # Unknown labels are never placed into the report, enumerated recursively or collected.
    if ($null -eq $role) { throw 'UNAPPROVED_CASE_PRESENT_ARCHIVE_OLD_WORKSPACES_FIRST' }
    Assert-WB08Path $m.publishRoot
    if ($m.publishRoot -ine (Join-Path $publishParent '02_Agent脱敏材料')) { throw 'FIXED_PUBLICATION_ROOT_REQUIRED' }
    return [pscustomobject]@{ sourceId = ('workspace:' + $Id); caseCode = $m.caseLabel; workspaceId = $Id; role = $role;
        path = $Root; pointerPath = $pointerPath; manifestPath = $versionPath; manifestSha256 = $pointer.manifestSha256 }
}
function Get-WB08Inventory($Source) {
    $pending = New-Object 'System.Collections.Generic.Stack[string]'
    $pending.Push($Source.path)
    $entries = New-Object 'System.Collections.Generic.List[object]'
    while ($pending.Count -gt 0) {
        $directory = $pending.Pop(); Assert-WB08Path $directory
        $children = @([IO.Directory]::GetFileSystemEntries($directory) | Sort-Object)
        if ($children.Count -eq 0) {
            $relative = ''; if ($directory -ine $Source.path) { $relative = $directory.Substring($Source.path.Length + 1).Replace('\','/') }
            $entries.Add([pscustomobject]@{ path = $directory; relative = $relative; bytes = 0; modifiedTicks = 0; kind = 'directory' })
        }
        foreach ($path in $children) {
            Assert-WB08Path $path
            $name = [IO.Path]::GetFileName($path)
            if ($name -match '(^|[.\-_])lock($|[.\-_])|^LOCK$') { throw 'SOURCE_LOCK_PRESENT' }
            $attributes = [IO.File]::GetAttributes($path)
            if (($attributes -band [IO.FileAttributes]::Directory) -ne 0) { $pending.Push($path); continue }
            $relative = $path.Substring($Source.path.Length + 1).Replace('\','/')
            $info = New-Object IO.FileInfo($path)
            $entries.Add([pscustomobject]@{ path = $path; relative = $relative; bytes = $info.Length; modifiedTicks = $info.LastWriteTimeUtc.Ticks; kind = 'file' })
            if ($entries.Count -gt 10000) { throw 'SOURCE_FILE_COUNT_LIMIT' }
        }
    }
    return $entries.ToArray() | Sort-Object relative
}
function Get-WB08InventorySignature($Entries) {
    return (@($Entries | ForEach-Object { $_.kind + '|' + $_.relative + '|' + $_.bytes + '|' + $_.modifiedTicks }) -join "\n")
}
function New-WB08RunDirectory([string]$Path) {
    Assert-WB08Path $Path
    if ([IO.File]::Exists($Path) -or [IO.Directory]::Exists($Path)) { throw 'RUN_OUTPUT_COLLISION' }
    $parent = [IO.Path]::GetDirectoryName($Path)
    [void][IO.Directory]::CreateDirectory($parent); Assert-WB08Path $parent
    $null = New-Item -ItemType Directory -Path $Path -ErrorAction Stop
    Assert-WB08Path $Path
}
function Write-WB08Report([string]$Path, $Report) {
    Assert-WB08Path $Path
    $bytes = (New-Object Text.UTF8Encoding($false)).GetBytes(($Report | ConvertTo-Json -Depth 20) + "\r\n")
    $s = [IO.File]::Open($Path, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try { $s.Write($bytes, 0, $bytes.Length); $s.Flush() } finally { $s.Dispose() }
}
function Invoke-WB08FinalCollection {
    param($Context, [string]$RunId = ('run-' + [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ') + '-' + [Guid]::NewGuid().ToString()))
    $report = [ordered]@{ schemaVersion = 1; task = 'WB08-VM-ACCEPTANCE-R4-20261113'; runId = $RunId; status = 'REJECTED';
        createdAt = [DateTime]::UtcNow.ToString('o'); sources = @(); missing = @(); excluded = @(); files = @(); directories = @(); zip = $null;
        counts = [ordered]@{ files = 0; directories = 0; bytes = 0 }; errorCode = $null; productExecuted = $false; sourceModified = $false;
        processCleanup = [ordered]@{ status = 'NOT_MEASURED'; explanation = 'Close the application normally before collection. No process, privileged cleanup or global cache measurement is performed.' };
        functionalAcceptance = $false; formalAcceptance = $false; cleanEnvironmentVerified = $false; wb09HandoffReady = $false;
        scope = 'full17-20261116-01'; workspaceIds = @($Context.WorkspaceIds);
        testedSoftwareSnapshot = $Context.TestedSoftwareSnapshot;
        materialSource = [ordered]@{ root = $Context.CandidateBundle; catalogueSha256 = '6baf9bf1a5ff079f6996fd9c413fca73b66752fa5d8e28ec40212074c3f2102f'; catalogueOrigin = 'received original outer bundle catalogue' } }
    $held = New-Object 'System.Collections.Generic.List[object]'
    $sources = New-Object 'System.Collections.Generic.List[object]'
    $missing = New-Object 'System.Collections.Generic.List[object]'
    $rows = New-Object 'System.Collections.Generic.List[object]'
    $directories = New-Object 'System.Collections.Generic.List[object]'
    $excluded = New-Object 'System.Collections.Generic.List[object]'
    $runDirectory = $null; $outputReady = $false; $archive = $null; $zipStream = $null
    try {
        if ($RunId -cnotmatch '^run-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$') { throw 'RUN_ID_INVALID' }
        foreach ($key in @('Bundle','CandidateBundle','Workspaces','Positive','Negative')) { Assert-WB08Path $Context.$key }
        Assert-WB08Disjoint $Context.Bundle $Context.CandidateBundle
        Assert-WB08Disjoint $Context.CandidateBundle $Context.Workspaces
        Assert-WB08Disjoint $Context.CandidateBundle $Context.Positive
        Assert-WB08Disjoint $Context.CandidateBundle $Context.Negative
        Assert-WB08Disjoint $Context.Bundle $Context.Workspaces
        Assert-WB08Disjoint $Context.Bundle $Context.Positive
        Assert-WB08Disjoint $Context.Bundle $Context.Negative
        Assert-WB08Disjoint $Context.Workspaces $Context.Positive
        Assert-WB08Disjoint $Context.Workspaces $Context.Negative
        Assert-WB08Disjoint $Context.Positive $Context.Negative
        if (-not [IO.Directory]::Exists($Context.Bundle)) { throw 'BUNDLE_REQUIRED' }
        $runDirectory = Join-Path $Context.Bundle ('回传结果\' + $RunId)
        New-WB08RunDirectory $runDirectory; $outputReady = $true
        if (-not [IO.Directory]::Exists($Context.Workspaces)) { throw 'WORKSPACES_REQUIRED' }
        $roles = @{}
        if (@($Context.WorkspaceIds).Count -ne 2 -or @($Context.WorkspaceIds | Select-Object -Unique).Count -ne 2) { throw 'ROUND_SCOPE_REQUIRES_TWO_DISTINCT_CASES' }
        foreach ($id in $Context.WorkspaceIds) { Assert-WB08Uuid $id }
        foreach ($scopedId in @($Context.WorkspaceIds | Sort-Object)) {
            $path = Join-Path $Context.Workspaces $scopedId
            Assert-WB08Path $path
            $name = [IO.Path]::GetFileName($path)
            if (@('.sidecar-runtime', '.mineru-runtime', '.mineru-diagnostics') -ccontains $name) {
                if (-not [IO.Directory]::Exists($path)) { throw 'RUNTIME_DIRECTORY_REQUIRED' }
                $excluded.Add([ordered]@{ name = $name; status = 'NOT_COLLECTED_OR_MEASURED' }); continue
            }
            if ($name -clike '.v2-creation-*') { throw 'WORKSPACE_V2_CREATION_PENDING' }
            if ($name -cnotmatch '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' -or
                -not [IO.Directory]::Exists($path)) { throw 'UNKNOWN_WORKSPACE_ENTRY' }
            $case = Get-WB08Case $path $name $Context
            if ($roles.ContainsKey($case.role)) { throw 'DUPLICATE_APPROVED_CASE' }
            $roles[$case.role] = $case
            $sources.Add($case)
        }
        if (-not $roles.ContainsKey('positive')) { throw 'POSITIVE_CASE_REQUIRED' }
        if (-not $roles.ContainsKey('negative')) { $missing.Add([ordered]@{ sourceId = 'workspace:negative'; status = 'MISSING'; caseCode = 'WB08-VM-R4-20261113-负例' }) }
        $optional = @(
            @{ sourceId = 'round:identity'; path = (Join-Path $Context.Bundle '元数据'); caseCode = $null },
            @{ sourceId = 'output:positive'; path = $Context.Positive; caseCode = 'WB08-VM-R4-20261113-正例' },
            @{ sourceId = 'output:negative'; path = $Context.Negative; caseCode = 'WB08-VM-R4-20261113-负例' },
            @{ sourceId = 'network:state'; path = (Join-Path $Context.Bundle '工具\应用禁网\state'); caseCode = $null },
            @{ sourceId = 'network:results'; path = (Join-Path $Context.Bundle '工具\应用禁网\results'); caseCode = $null },
            @{ sourceId = 'access:reports'; path = (Join-Path $Context.Bundle '工具\授权负例\reports'); caseCode = $null }
        )
        foreach ($source in $optional) {
            Assert-WB08Path $source.path
            if ([IO.Directory]::Exists($source.path)) { $sources.Add([pscustomobject]$source) }
            elseif ([IO.File]::Exists($source.path)) { throw 'SOURCE_DIRECTORY_REQUIRED' }
            else { $missing.Add([ordered]@{ sourceId = $source.sourceId; status = 'MISSING'; caseCode = $source.caseCode }) }
        }
        $snapshots = @{}
        foreach ($source in $sources) {
            Assert-WB08Disjoint $source.path $runDirectory
            $inventory = @(Get-WB08Inventory $source)
            $snapshots[$source.sourceId] = Get-WB08InventorySignature $inventory
            foreach ($entry in $inventory) {
                if ($entry.kind -eq 'directory') { $held.Add([pscustomobject]@{ stream = $null; source = $source; entry = $entry }); continue }
                $stream = Open-WB08Source $entry.path
                $held.Add([pscustomobject]@{ stream = $stream; source = $source; entry = $entry })
                if ($stream.Length -ne $entry.bytes -or $stream.Length -gt 536870912) { throw 'SOURCE_CHANGED_OR_FILE_SIZE_LIMIT' }
                $report.counts.bytes += $stream.Length
                if ($report.counts.bytes -gt 2147483648 -or $held.Count -gt 10000) { throw 'COLLECTION_SIZE_LIMIT' }
            }
        }
        Add-Type -AssemblyName System.IO.Compression
        $partial = Join-Path $runDirectory 'results.zip.partial'
        $zipStream = [IO.File]::Open($partial, [IO.FileMode]::CreateNew, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
        $archive = New-Object IO.Compression.ZipArchive($zipStream, [IO.Compression.ZipArchiveMode]::Create, $true)
        foreach ($item in $held) {
            $archivePath = $item.source.sourceId.Replace(':','/') + '/' + $item.entry.relative
            if ($item.entry.kind -eq 'directory') {
                $archivePath = $archivePath.TrimEnd('/') + '/'
                $null = $archive.CreateEntry($archivePath)
                $directories.Add([ordered]@{ sourceId = $item.source.sourceId; caseCode = $item.source.caseCode; runId = $RunId; archivePath = $archivePath })
                continue
            }
            $hash = Get-WB08Digest $item.stream; $item.stream.Position = 0
            if ($item.source.sourceId.StartsWith('workspace:') -and $item.entry.path -ieq $item.source.manifestPath -and
                $hash -cne $item.source.manifestSha256) { throw 'MANIFEST_DRIFT' }
            $entry = $archive.CreateEntry($archivePath, [IO.Compression.CompressionLevel]::Optimal)
            $destination = $entry.Open()
            try { $item.stream.CopyTo($destination, 65536) } finally { $destination.Dispose() }
            $rows.Add([ordered]@{ sourceId = $item.source.sourceId; caseCode = $item.source.caseCode; runId = $RunId;
                archivePath = $archivePath; bytes = $item.stream.Length; sha256 = $hash })
        }
        $archive.Dispose(); $archive = $null; $zipStream.Dispose(); $zipStream = $null
        foreach ($source in $sources) {
            if ((Get-WB08InventorySignature @(Get-WB08Inventory $source)) -cne $snapshots[$source.sourceId]) { throw 'SOURCE_INVENTORY_DRIFT' }
            if ($source.sourceId.StartsWith('workspace:')) {
                $again = Get-WB08Case $source.path $source.workspaceId $Context
                if ($again.caseCode -cne $source.caseCode -or $again.manifestSha256 -cne $source.manifestSha256) { throw 'CASE_METADATA_DRIFT' }
            }
        }
        Assert-WB08Path $runDirectory
        $zipPath = Join-Path $runDirectory 'results.zip'
        [IO.File]::Move($partial, $zipPath)
        $digestStream = Open-WB08Source $zipPath
        try { $report.zip = [ordered]@{ path = $zipPath; bytes = $digestStream.Length; sha256 = (Get-WB08Digest $digestStream) } }
        finally { $digestStream.Dispose() }
        $report.sources = @($sources | ForEach-Object { [ordered]@{ sourceId = $_.sourceId; caseCode = $_.caseCode; runId = $RunId; status = 'COLLECTED' } })
        $report.missing = $missing.ToArray(); $report.excluded = $excluded.ToArray(); $report.files = $rows.ToArray(); $report.counts.files = $rows.Count
        $report.directories = $directories.ToArray(); $report.counts.directories = $directories.Count
        $report.status = 'COLLECTED'
    } catch {
        # Deliberately avoid serializing exception bodies, raw JSON or user data.
        $message = $_.Exception.Message
        if ($message -cmatch '^[A-Z][A-Z0-9_]+$') { $report.errorCode = $message }
        else { $report.errorCode = 'IO_SCHEMA_OR_LOCK_FAILURE' }
        $report.zip = $null
    } finally {
        if ($null -ne $archive) { $archive.Dispose() }
        if ($null -ne $zipStream) { $zipStream.Dispose() }
        foreach ($item in $held) { if ($null -ne $item.stream) { $item.stream.Dispose() } }
    }
    if ($outputReady) { Write-WB08Report (Join-Path $runDirectory 'collection-report.json') $report }
    return [pscustomobject]$report
}
if ($MyInvocation.InvocationName -ne '.') {
    try {
        $result = Invoke-WB08FinalCollection (Get-WB08FinalContext)
        Write-Host ('Collection status: ' + $result.status)
        Write-Host ('Run: ' + $result.runId)
        if ($result.status -eq 'COLLECTED') { Write-Host ('Return ZIP and collection-report.json from: ' + [IO.Path]::GetDirectoryName($result.zip.path)); exit 0 }
        Write-Host ('Rejected: ' + $result.errorCode); exit 2
    } catch { Write-Host 'Collection rejected before a report could be written. Preserve this window.'; exit 2 }
}
