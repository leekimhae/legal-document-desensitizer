import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const helperSource = readFileSync(join(repo, 'tools/wb08/audit-installed-r2.ps1'), 'utf8');
const helper = helperSource.match(/# WB08-PATH-IDENTITY-BEGIN[\s\S]*?# WB08-PATH-IDENTITY-END/g);
assert.equal(helper?.length, 1, 'ONE_REVIEWED_PATH_HELPER');

const core = String.raw`
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Get-WB08FinalContext {
    if ($env:USERNAME -cne 'T' -or $env:USERPROFILE -ine 'C:\Users\T') { throw 'ORDINARY_T_PROFILE_REQUIRED' }
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'DO_NOT_RUN_ELEVATED' }
    return @{
        Bundle = 'C:\Users\T\Desktop\WB08终测-20261112'
        Workspaces = 'C:\Users\T\AppData\Local\CaseRedactor\workspaces'
        Positive = 'C:\Users\T\Desktop\WB08终测输出-20261112\正例'
        Negative = 'C:\Users\T\Desktop\WB08终测输出-20261112\负例'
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
    if ($m.caseLabel -ceq 'WB08-FINAL-20261112-原T') { $role = 'positive'; $publishParent = $Context.Positive }
    if ($m.caseLabel -ceq 'WB08-FINAL-20261112-损坏负例') { $role = 'negative'; $publishParent = $Context.Negative }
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
    $report = [ordered]@{ schemaVersion = 1; task = 'WB08-FINAL-20261112'; runId = $RunId; status = 'REJECTED';
        createdAt = [DateTime]::UtcNow.ToString('o'); sources = @(); missing = @(); excluded = @(); files = @(); directories = @(); zip = $null;
        counts = [ordered]@{ files = 0; directories = 0; bytes = 0 }; errorCode = $null; productExecuted = $false; sourceModified = $false;
        processCleanup = [ordered]@{ status = 'NOT_MEASURED'; explanation = 'Close the application normally before collection. No process, privileged cleanup or global cache measurement is performed.' };
        functionalAcceptance = $false; formalAcceptance = $false; cleanEnvironmentVerified = $false; wb09HandoffReady = $false }
    $held = New-Object 'System.Collections.Generic.List[object]'
    $sources = New-Object 'System.Collections.Generic.List[object]'
    $missing = New-Object 'System.Collections.Generic.List[object]'
    $rows = New-Object 'System.Collections.Generic.List[object]'
    $directories = New-Object 'System.Collections.Generic.List[object]'
    $excluded = New-Object 'System.Collections.Generic.List[object]'
    $runDirectory = $null; $outputReady = $false; $archive = $null; $zipStream = $null
    try {
        if ($RunId -cnotmatch '^run-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$') { throw 'RUN_ID_INVALID' }
        foreach ($key in @('Bundle','Workspaces','Positive','Negative')) { Assert-WB08Path $Context.$key }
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
        foreach ($path in @([IO.Directory]::GetFileSystemEntries($Context.Workspaces) | Sort-Object)) {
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
        if (-not $roles.ContainsKey('negative')) { $missing.Add([ordered]@{ sourceId = 'workspace:negative'; status = 'MISSING'; caseCode = 'WB08-FINAL-20261112-损坏负例' }) }
        $optional = @(
            @{ sourceId = 'output:positive'; path = $Context.Positive; caseCode = 'WB08-FINAL-20261112-原T' },
            @{ sourceId = 'output:negative'; path = $Context.Negative; caseCode = 'WB08-FINAL-20261112-损坏负例' },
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
`;

export function buildFinalResultCollector(options = {}) {
  assert.ok(Object.keys(options).every(key => key === 'outputDirectory'), 'BUILD_OPTION_NOT_ALLOWED');
  const outputDirectory = resolve(options.outputDirectory ?? join(repo, 'artifacts/WB-08/final-closeout-20261112/result-collector'));
  assert.ok(!existsSync(outputDirectory), 'NEW_OUTPUT_DIRECTORY_REQUIRED');
  const ps = Buffer.from('\uFEFF# WB08 final synthetic-only result collector. No product execution.\r\n' + helper[0] + '\r\n' + core.replace(/\r?\n/g, '\r\n'));
  const cmd = Buffer.from(['@echo off', 'setlocal DisableDelayedExpansion', '"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0collect-final-results.ps1"', 'set "collectorExit=%errorlevel%"', 'echo.', 'echo Collection exit code: %collectorExit%', 'pause', 'exit /b %collectorExit%', ''].join('\r\n'), 'ascii');
    const instructions = Buffer.from(`本轮合成测试结果收集（普通T，不以管理员运行）\r\n\r\n1. 正常关闭软件后，在本目录双击“01-收集本轮结果.cmd”一次。\r\n2. 工具固定用于 C:\\Users\\T\\Desktop\\WB08终测-20261112；仅允许案件名称\r\n   WB08-FINAL-20261112-原T 和 WB08-FINAL-20261112-损坏负例。\r\n   实际配置字段是 caseLabel；报告中的 caseCode 为该字段的精确值。\r\n   旧CaseRedactor必须已归档；发现其它案件、锁、重解析路径或源变化即拒绝。\r\n3. 只收匹配案件整个UUID目录、本轮固定桌面“WB08终测输出-20261112”的正例/负例目录、\r\n   本包工具/应用禁网/state与results、工具/授权负例/reports；不存在的可选项记MISSING。\r\n   正例必须存在，损坏负例可以缺失。不会收软件、全局.sidecar/.mineru、模型或全局缓存。\r\n4. 唯一写入位置是本包“回传结果\\run-时间-GUID”。成功有 results.zip 和 collection-report.json。\r\n   回交这两个文件；报告逐文件记录来源、合成案件名称、大小和SHA256，ZIP另有整体SHA256。\r\n   合成案恢复映射属于本轮回交；工具不索取口令、不解密、不打印正文或口令字段。\r\n5. 非0退出码或REJECTED即停止，不重跑、不删任何源。保留报告、终端和可能的.partial文件，\r\n   .partial不是有效结果ZIP。输出碰撞时不会复用或覆盖已有运行目录。\r\n6. 外层“02-本轮结果表.md”和“回传截图”目录不自动采集。请将填好的结果表与截图目录\r\n   手工与 results.zip、collection-report.json 一起回交，避免扫描外层约4GB软件。\r\n\r\n源仅只读。最多10000文件、单文件512MiB、合计2GiB，超限拒绝。流式ZipArchive，不复制约4GB软件。\r\n工具不测进程清零、全局清理、真实禁网有效性，不替代功能/正式/干净环境/WB09验收。\r\n`, 'utf8');
  const correctedInstructions = Buffer.from(instructions.toString('utf8').replace('全局.sidecar/.mineru', '全局.sidecar-runtime/.mineru-runtime/.mineru-diagnostics'), 'utf8');
  const files = new Map([['01-收集本轮结果.cmd', cmd], ['collect-final-results.ps1', ps], ['使用说明.txt', correctedInstructions]]);
  files.set('kit-manifest.json', json({ schemaVersion: 1, task: 'WB08-FINAL-20261112',
    pathHelperSource: 'tools/wb08/audit-installed-r2.ps1#WB08-PATH-IDENTITY', pathHelperSha256: sha(Buffer.from(helper[0])),
    members: [...files].map(([path, data]) => ({ path, bytes: data.length, sha256: sha(data) })) }));
  mkdirSync(dirname(outputDirectory), { recursive: true }); mkdirSync(outputDirectory);
  const filesDirectory = join(outputDirectory, 'files'); mkdirSync(filesDirectory);
  for (const [path, bytes] of files) { writeFileSync(join(filesDirectory, path), bytes, { flag: 'wx' }); assert.deepEqual(readFileSync(join(filesDirectory, path)), bytes); }
  const summary = { schemaVersion: 1, task: 'WB08-FINAL-20261112', filesDirectory,
    verifiedMembers: [...files].map(([path, data]) => ({ path, bytes: data.length, sha256: sha(data) })),
    productExecuted: false, actualUserDataRead: false, firewallModified: false, processCleanupMeasured: false };
  writeFileSync(join(outputDirectory, 'build-summary.json'), json(summary), { flag: 'wx' });
  return summary;
}

if (process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url) {
  assert.equal(process.argv.length, 2, 'NO_CLI_CONFIGURATION_OVERRIDES');
  console.log(JSON.stringify(buildFinalResultCollector()));
}
