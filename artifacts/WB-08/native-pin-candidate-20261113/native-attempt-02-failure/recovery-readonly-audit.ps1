param()
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Get-FixedConfig {
    $guest = 'C:\Users\Public\Documents\WB08-Acceptance'
    $run = 'dc9d2c16-db0e-4c09-b979-a5e37c08d2c9'
    $job = 'addcde85-b1a8-40f0-8822-2ed8f3401a16'
    $scratch = $guest + '\scratch\native-preflight-' + $run
    return [ordered]@{
        machine='DESKTOP-NTBK127'; account='DESKTOP-NTBK127\小李'
        sid='S-1-5-21-2495684262-3924623351-999977332-1001'; profile='C:\Users\小李'
        install='C:\WB08独立验收-R4-20261113\WB08终测-20261112\软件\法律文书脱敏助手-便携版'
        manifestRelative='便携清单.json'; manifestSha256='8f2c89c6503b1bbc540ee4b7c3f10d2ee502bcf148aad215f50cb0308aa4d997'
        hostSha256='4869a86fed6234e89ae17f010722ab517a6551ea54f713e687309567691e1789'
        runId=$run; jobId=$job; profileName=('CaseRedactor.Mineru.Job.'+$job)
        recovery=($scratch+'\recovery'); journal=($scratch+'\recovery\'+$job+'.sidecar.json')
        activeLock=($guest+'\scratch\native-preflight.active.json')
        lockSha256='5e4f5530a6212294cd50c7448d0cbcb67a61db79ff63d76c06a2d154054b8847'
        report=($guest+'\results\native-run02-recovery-readonly-audit.json')
        sourceHead='1eb769746b6c912c5fffdbf18dc20f22035c0c38'
        trusted=@(
            @('references/mineru/runtime-lock.json','91bea46a14b3650b23ccda1a113ff7563526b6b61bbc42ef3eb944101b2297fa'),
            @('references/mineru/advisory-policy.json','bea96b4c2cc6b9018b0e860684f9b9734d5e8fc39b7f885280cc1ab4829ec630'),
            @('references/mineru/vulnerability-review.json','6f97c3772995352f97a9698b39e20850c68990bd3ce4aa6742aa5af189ebad9c'),
            @('python-core/desensitizer_core/mineru_worker.py','06e2b5cec013fffdabe66b6e7afabdf9aa163f55398b25addbaa6e59a49f17bd'),
            @('python-core/desensitizer_core/mineru_adapter.py','6c1ae7472eb2866ff78ad1245557047af8ad50f92dd6cfe3122fd74e1092069f'),
            @('python-core/desensitizer_core/mineru_ocr.py','7808c52463ef3c4c0f86f9cba823521c1a3aab231f9f39a88b0c25c3a8e0f621'),
            @('python-core/desensitizer_core/sidecar_worker.py','1312bd4d789af88b2a36d61bd842255e4544885692847fca6eb67eb1ad26b876'),
            @('python-core/desensitizer_core/stdio_runtime.py','bef7e5435c65be6875f7b5d24867fedf11f72de415bf55dc2153d4ddf9a57072'),
            @('python-core/desensitizer_core/ocr_quality.py','8254ca3e437c115e910f5fadf4a20fcf15b925ed4eccc758ac8f5dc0d03a1d87'),
            @('python-core/desensitizer_core/mineru_scored.py','f0854ca6d2fe43df2ba38f0439c9dc129adb49803e4e3ac40ec90d9dd745609e'),
            @('references/mineru/ocr-policy.json','88ad3e0ff803fc115108a4aec9072d1485b1b3c898cf835dc6670e30096950c6'),
            @('tools/mineru/integrity.py','4ca4dbfe5f441acbc8a08267c6390a08c561f4d2c2db534c7029c19b0aeb0f56'),
            @('tools/mineru/model_policy.py','e88a7cc22385cc850b89c47c12cc3942eae2a99affad48f7a515f1317145a1c3')
        )
    }
}

function Assert-Identity($Config, $Facts) {
    foreach ($name in @('machine','account','sid','profile')) {
        if (![String]::Equals([string]$Config[$name],[string]$Facts[$name],[StringComparison]::OrdinalIgnoreCase)) { throw ('IDENTITY_MISMATCH_'+$name) }
    }
}
function Assert-PlainAttributes([IO.FileAttributes]$Attributes) {
    if (($Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'REPARSE_POINT_REJECTED' }
}
function Get-PathKind([string]$Path) {
    try { $attr=[IO.File]::GetAttributes($Path) }
    catch [IO.FileNotFoundException] { return 'missing' }
    catch [IO.DirectoryNotFoundException] { return 'missing' }
    Assert-PlainAttributes $attr
    if (($attr -band [IO.FileAttributes]::Directory) -ne 0) { return 'directory' }
    return 'file'
}
function Assert-PlainPath([string]$Path) {
    $full=[IO.Path]::GetFullPath($Path)
    $part=$full
    while ($part) {
        Assert-PlainAttributes ([IO.File]::GetAttributes($part))
        $parent=[IO.Path]::GetDirectoryName($part)
        if (!$parent -or $parent -eq $part) { break }
        $part=$parent
    }
}
function Add-Target($Set,[string]$Install,[string]$Path) {
    $root=[IO.Path]::GetFullPath($Install).TrimEnd('\')
    $p=[IO.Path]::GetFullPath($Path).TrimEnd('\')
    if (![String]::Equals($root,$p,[StringComparison]::OrdinalIgnoreCase) -and !$p.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'TARGET_ESCAPES_INSTALL' }
    while ($p.Length -ge $root.Length) {
        [void]$Set.Add($p)
        if ([String]::Equals($p,$root,[StringComparison]::OrdinalIgnoreCase)) { break }
        $p=[IO.Path]::GetDirectoryName($p)
    }
}
function Get-TargetPlan([string]$Install,[string[]]$TrustedPaths) {
    Assert-PlainPath $Install
    $set=New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
    foreach ($relative in $TrustedPaths) {
        $p=Join-Path $Install ($relative.Replace('/','\'))
        if ((Get-PathKind $p) -eq 'file') { Assert-PlainPath $p; Add-Target $set $Install $p }
    }
    $walks=New-Object Collections.Generic.List[object]
    foreach ($name in @('.runtime\mineru-3.4.5-cpu','python-core')) {
        $root=Join-Path $Install $name
        if ((Get-PathKind $root) -ne 'directory') {
            if ($name -eq '.runtime\mineru-3.4.5-cpu') {
                $parent=[IO.Path]::GetDirectoryName($root)
                while ($parent -and $parent.StartsWith($Install+'\',[StringComparison]::OrdinalIgnoreCase) -and (Get-PathKind $parent) -ne 'directory') { $parent=[IO.Path]::GetDirectoryName($parent) }
                if ($parent -and (Get-PathKind $parent) -eq 'directory') { Assert-PlainPath $parent; Add-Target $set $Install $parent }
            }
            $walks.Add([ordered]@{root=$root;exists=$false;descendants=0}); continue
        }
        Assert-PlainPath $root; Add-Target $set $Install $root
        $todo=New-Object 'System.Collections.Generic.Stack[string]'; $todo.Push($root); $count=0
        while ($todo.Count -gt 0) {
            foreach ($p in [IO.Directory]::EnumerateFileSystemEntries($todo.Pop())) {
                $count++; if ($count -gt 200000) { throw 'TARGET_LIMIT_EXCEEDED' }
                $attr=[IO.File]::GetAttributes($p); Assert-PlainAttributes $attr
                if (($attr -band [IO.FileAttributes]::Directory) -ne 0) { $todo.Push($p) }
                Add-Target $set $Install $p
            }
        }
        $walks.Add([ordered]@{root=$root;exists=$true;descendants=$count})
    }
    [string[]]$paths=@($set); [Array]::Sort($paths,[StringComparer]::OrdinalIgnoreCase)
    return [ordered]@{paths=$paths;count=$paths.Length;walks=@($walks.ToArray());semantics='R2 RecoveryTargets plus GrantCodeRoots; potential ACL targets, not proof prepare reached them'}
}
function Get-SidRules($Security,[string]$Sid) {
    foreach ($rule in $Security.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])) {
        if ($rule.IdentityReference.Value -eq $Sid) {
            [ordered]@{sid=$Sid;type=$rule.AccessControlType.ToString();rights=$rule.FileSystemRights.ToString();rightsValue=[int64]$rule.FileSystemRights;inherited=$rule.IsInherited;inheritance=$rule.InheritanceFlags.ToString();propagation=$rule.PropagationFlags.ToString()}
        }
    }
}
function Get-Conclusion([bool]$Complete,[int]$Hits,[bool]$MappingAbsent,[bool]$FolderAbsent,[int]$LiveCandidates) {
    if ($Complete -and $Hits -eq 0 -and $MappingAbsent -and $FolderAbsent -and $LiveCandidates -eq 0) { return 'NO_PROFILE_OR_ACL_MUTATION_OBSERVED' }
    return 'BLOCKED_RESIDUE_OR_UNKNOWN'
}
function Get-Hash($Stream) {
    $Stream.Position=0; $sha=[Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash($Stream))).Replace('-','').ToLowerInvariant() } finally { $sha.Dispose(); $Stream.Position=0 }
}
function Open-PinnedRead([string]$Path,[string]$Sha256) {
    Assert-PlainPath $Path
    $stream=New-Object IO.FileStream($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
    try { if ((Get-Hash $stream) -ne $Sha256) { throw ('INPUT_SHA_MISMATCH '+$Path) }; Assert-PlainPath $Path; return $stream } catch { $stream.Dispose(); throw }
}
function New-ReadOnlyNativeApi {
    # Reflection.Emit creates no compiler, assembly or temporary file on disk.
    $an=New-Object Reflection.AssemblyName('WB08FixedReadOnlyUserenv')
    $ab=[AppDomain]::CurrentDomain.DefineDynamicAssembly($an,[Reflection.Emit.AssemblyBuilderAccess]::Run)
    $mb=$ab.DefineDynamicModule('MemoryOnly')
    $tb=$mb.DefineType('WB08FixedReadOnlyUserenv',[Reflection.TypeAttributes]'Public, Abstract, Sealed')
    $methods=@(
        @('DeriveAppContainerSidFromAppContainerName','userenv.dll',[int],[type[]]@([string],[IntPtr].MakeByRefType())),
        @('GetAppContainerFolderPath','userenv.dll',[int],[type[]]@([string],[IntPtr].MakeByRefType())),
        @('FreeSid','advapi32.dll',[IntPtr],[type[]]@([IntPtr]))
    )
    foreach ($spec in $methods) {
        $m=$tb.DefinePInvokeMethod($spec[0],$spec[1],[Reflection.MethodAttributes]'Public, Static, PinvokeImpl',[Reflection.CallingConventions]::Standard,$spec[2],$spec[3],[Runtime.InteropServices.CallingConvention]::Winapi,[Runtime.InteropServices.CharSet]::Unicode)
        $m.SetImplementationFlags($m.GetMethodImplementationFlags() -bor [Reflection.MethodImplAttributes]::PreserveSig)
    }
    return $tb.CreateType()
}
function Get-ProfileFacts($Config,$Api) {
    $sidPtr=[IntPtr]::Zero; $folderPtr=[IntPtr]::Zero
    try {
        [object[]]$args=@($Config.profileName,$sidPtr)
        $hr=[int]$Api.GetMethod('DeriveAppContainerSidFromAppContainerName').Invoke($null,$args); $sidPtr=[IntPtr]$args[1]
        if ($hr -ne 0 -or $sidPtr -eq [IntPtr]::Zero) { throw ('DERIVE_SID_FAILED '+$hr) }
        $sid=(New-Object Security.Principal.SecurityIdentifier($sidPtr)).Value
        $keyPath='Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppContainer\Mappings\'+$sid
        $key=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($keyPath,$false)
        $mapping=[ordered]@{key=('HKCU\'+$keyPath);exists=($null-ne$key);valueNames=@()}
        if ($null-ne$key) { try { $mapping.valueNames=@($key.GetValueNames()) } finally { $key.Dispose() } }
        [object[]]$args=@($sid,$folderPtr)
        $folderHr=[int]$Api.GetMethod('GetAppContainerFolderPath').Invoke($null,$args); $folderPtr=[IntPtr]$args[1]
        $folder=$null; $folderAbsent=$false; $folderExists=$null; $tempExists=$null; $folderOwner=$null
        if ($folderHr -eq 0) {
            if ($folderPtr -eq [IntPtr]::Zero) { throw 'OS_FOLDER_NULL_SUCCESS' }
            $folder=[Runtime.InteropServices.Marshal]::PtrToStringUni($folderPtr)
            $prefix=$Config.profile+'\AppData\Local\Packages\'
            if (!$folder.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)) { throw 'OS_FOLDER_ESCAPES_FIXED_PROFILE' }
            $folderExists=(Get-PathKind $folder) -eq 'directory'
            if ($folderExists) {
                Assert-PlainPath $folder
                $folderOwner=[IO.Directory]::GetAccessControl($folder,[Security.AccessControl.AccessControlSections]::Owner).GetOwner([Security.Principal.SecurityIdentifier]).Value
                $tempExists=(Get-PathKind (Join-Path $folder 'Temp')) -eq 'directory'
                if ($tempExists) { Assert-PlainPath (Join-Path $folder 'Temp') }
            } else {
                # File.Exists/Directory.Exists alone suppress errors. Enumerating the
                # existing parent distinguishes real absence from denied access.
                $parent=[IO.Path]::GetDirectoryName($folder); Assert-PlainPath $parent
                $names=@([IO.Directory]::GetFileSystemEntries($parent))
                if (@($names|Where-Object{[String]::Equals($_,$folder,[StringComparison]::OrdinalIgnoreCase)}).Count -ne 0) { throw 'OS_FOLDER_TYPE_OR_ACCESS_UNKNOWN' }
                $folderAbsent=$true
            }
        }
        # No failure HRESULT alone proves profile or folder absence.
        return [ordered]@{sid=$sid;deriveHresult=$hr;mapping=$mapping;osFolderHresult=$folderHr;osFolder=$folder;folderExists=$folderExists;folderAbsentConfirmed=$folderAbsent;folderOwnerSid=$folderOwner;tempExists=$tempExists;sidDerivationDoesNotProveProfileExists=$true}
    } finally {
        if ($folderPtr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::FreeCoTaskMem($folderPtr) }
        if ($sidPtr -ne [IntPtr]::Zero) { [void]$Api.GetMethod('FreeSid').Invoke($null,[object[]]@($sidPtr)) }
    }
}
function Get-ProcessCandidates {
    $ids=@(4036,9508,8372,10288)
    return @([Diagnostics.Process]::GetProcesses() | ForEach-Object {
        try { if ($ids -contains $_.Id -or $_.ProcessName -eq 'MineruHost' -or $_.ProcessName -eq 'SidecarHost') { [ordered]@{id=$_.Id;name=$_.ProcessName} } } finally { $_.Dispose() }
    })
}
function Write-Report([string]$Path,$Report) {
    # Only the already-reserved report is opened for writing; no other output.
    $bytes=(New-Object Text.UTF8Encoding($false)).GetBytes(($Report|ConvertTo-Json -Depth 15))
    $stream=New-Object IO.FileStream($Path,[IO.FileMode]::Open,[IO.FileAccess]::Write,[IO.FileShare]::Read)
    try { $stream.SetLength(0); $stream.Write($bytes,0,$bytes.Length); $stream.Flush($true) } finally { $stream.Dispose() }
}

if ($args.Count -ne 0) { throw 'NO_ARGUMENTS_ALLOWED' }
$config=Get-FixedConfig
$id=[Security.Principal.WindowsIdentity]::GetCurrent()
try {
    $facts=[ordered]@{machine=$env:COMPUTERNAME;account=$id.Name;sid=$id.User.Value;profile=$env:USERPROFILE;administratorRole=(New-Object Security.Principal.WindowsPrincipal($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator);interactive=[Environment]::UserInteractive;sessionId=[Diagnostics.Process]::GetCurrentProcess().SessionId}
} finally { $id.Dispose() }
Assert-Identity $config $facts
Assert-PlainPath ([IO.Path]::GetDirectoryName($config.report))
$reservation=New-Object IO.FileStream($config.report,[IO.FileMode]::CreateNew,[IO.FileAccess]::ReadWrite,([IO.FileShare]::ReadWrite))
$reportGuard=$null; $locks=New-Object Collections.Generic.List[IDisposable]; $rows=New-Object Collections.Generic.List[object]
$report=[ordered]@{schemaVersion=1;status='PENDING';createdAt=[DateTime]::UtcNow.ToString('o');scope=$config;identity=$facts;cleanupPerformed=$false;nativeExecuted=$false;ocrExecuted=$false;journalModified=$false;activeLockModified=$false;actualNoModelAccepted=$false;conclusion='BLOCKED_RESIDUE_OR_UNKNOWN';errors=@();acl=[ordered]@{planned=0;queried=0;matches=0;complete=$false;targets=@()}}
try {
    $reportGuard=New-Object IO.FileStream($config.report,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite))
    $reservation.Dispose(); $reservation=$null
    Write-Report $config.report $report
    Assert-PlainPath $config.recovery
    $journals=@([IO.Directory]::EnumerateFileSystemEntries($config.recovery))
    if ($journals.Count -ne 1 -or ![String]::Equals($journals[0],$config.journal,[StringComparison]::OrdinalIgnoreCase)) { throw 'RECOVERY_INVENTORY_CHANGED' }
    $journal=Open-PinnedRead $config.journal 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'; $locks.Add($journal)
    if ($journal.Length -ne 0) { throw 'JOURNAL_NOT_ORIGINAL_ZERO_BYTES' }
    $active=Open-PinnedRead $config.activeLock $config.lockSha256; $locks.Add($active)
    if ($active.Length -ne 99) { throw 'LOCK_LENGTH_CHANGED' }
    $reader=New-Object IO.StreamReader($active,(New-Object Text.UTF8Encoding($false,$true)),$true,1024,$true)
    try { $activeData=$reader.ReadToEnd()|ConvertFrom-Json } finally { $reader.Dispose();$active.Position=0 }
    if ($activeData.runId-ne$config.runId -or $activeData.pid-ne 9508 -or $activeData.createdAt-ne '2026-11-13T13:32:08.512Z') { throw 'LOCK_SCOPE_CHANGED' }
    $report.inputs=[ordered]@{journalBytes=$journal.Length;journalSha256=(Get-Hash $journal);activeLockBytes=$active.Length;activeLockSha256=(Get-Hash $active);activeLock=$activeData}
    foreach ($entry in @(@($config.manifestRelative,$config.manifestSha256),@('out/native/MineruHost.exe',$config.hostSha256))+$config.trusted) {
        $stream=Open-PinnedRead (Join-Path $config.install ($entry[0].Replace('/','\'))) $entry[1]; $locks.Add($stream)
    }
    $report.profile=Get-ProfileFacts $config (New-ReadOnlyNativeApi)
    $plan=Get-TargetPlan $config.install @($config.trusted|ForEach-Object{$_[0]})
    $report.targetPlan=[ordered]@{count=$plan.count;walks=$plan.walks;semantics=$plan.semantics}
    $report.acl.planned=$plan.count; Write-Report $config.report $report
    $hits=0
    foreach ($path in $plan.paths) {
        Assert-PlainPath $path
        $attr=[IO.File]::GetAttributes($path); $isDir=($attr-band[IO.FileAttributes]::Directory)-ne 0
        $sections=[Security.AccessControl.AccessControlSections]'Access, Owner'
        if ($isDir) { $security=[IO.Directory]::GetAccessControl($path,$sections) } else { $security=[IO.File]::GetAccessControl($path,$sections) }
        $matches=@(Get-SidRules $security $report.profile.sid); $hits+=$matches.Count
        $sddl=$security.GetSecurityDescriptorSddlForm($sections)
        $hash=[Security.Cryptography.SHA256]::Create()
        try { $digest=([BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($sddl)))).Replace('-','').ToLowerInvariant() } finally { $hash.Dispose() }
        $row=[ordered]@{path=$path;directory=$isDir;ownerSid=$security.GetOwner([Security.Principal.SecurityIdentifier]).Value;daclProtected=$security.AreAccessRulesProtected;sddlSha256=$digest;matchingRules=$matches}
        if ($matches.Count-gt 0) { $row.sddl=$sddl }
        $rows.Add($row); $report.acl.queried=$rows.Count; $report.acl.matches=$hits
        if (($rows.Count%500)-eq 0) { Write-Report $config.report $report }
    }
    $report.acl.targets=@($rows.ToArray())
    $afterPlan=Get-TargetPlan $config.install @($config.trusted|ForEach-Object{$_[0]})
    if (($plan.paths -join "`n") -cne ($afterPlan.paths -join "`n")) { throw 'TARGET_INVENTORY_CHANGED_DURING_AUDIT' }
    foreach ($stream in $locks) { if (!$stream.CanRead) { throw 'READ_LOCK_LOST' } }
    if ((Get-Hash $journal)-ne$report.inputs.journalSha256 -or (Get-Hash $active)-ne$config.lockSha256) { throw 'INCIDENT_INPUT_CHANGED' }
    $report.profileAfter=Get-ProfileFacts $config (New-ReadOnlyNativeApi)
    if ($report.profileAfter.sid -ne $report.profile.sid) { throw 'PROFILE_SID_CHANGED' }
    $report.processCandidates=@(Get-ProcessCandidates)
    $report.acl.complete=$true
    $report.conclusion=Get-Conclusion $true $hits (!$report.profile.mapping.exists -and !$report.profileAfter.mapping.exists) ($report.profile.folderAbsentConfirmed -and $report.profileAfter.folderAbsentConfirmed) $report.processCandidates.Count
    $report.status='READ_ONLY_AUDIT_COMPLETE'
    $report.interpretation='Only no observed profile/ACL mutation may be concluded. Empty intent is not a supported recovery record. Original journal and QA lock remain in place. PID/name matches may be reused PIDs and block automatic closeout.'
} catch {
    $report.status='INCONCLUSIVE'; $report.errors=@([ordered]@{type=$_.Exception.GetType().FullName;message=$_.Exception.Message}); $report.conclusion='BLOCKED_RESIDUE_OR_UNKNOWN'
} finally {
    $report.acl.targets=@($rows.ToArray())
    $report.completedAt=[DateTime]::UtcNow.ToString('o')
    if ($null-ne$reportGuard) { Write-Report $config.report $report }
    foreach ($stream in $locks) { $stream.Dispose() }
    if ($null-ne$reservation) { $reservation.Dispose() }
    if ($null-ne$reportGuard) { $reportGuard.Dispose() }
}
if ($report.status-ne'READ_ONLY_AUDIT_COMPLETE') { exit 2 }
if ($report.conclusion-ne'NO_PROFILE_OR_ACL_MUTATION_OBSERVED') { exit 3 }
exit 0
