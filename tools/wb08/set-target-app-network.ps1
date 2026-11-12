[CmdletBinding()]
param([ValidateSet('Apply', 'Restore', 'Inspect')][string]$Action = 'Inspect')

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$script:WB08NetworkSetupToolDirectory = $PSScriptRoot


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


function Get-WB08NetworkSetupToolRoot { return $script:WB08NetworkSetupToolDirectory }

function Get-WB08Digest([byte[]]$Bytes) {
    $algorithm = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($algorithm.ComputeHash($Bytes))).Replace('-', '').ToLowerInvariant() }
    finally { $algorithm.Dispose() }
}

function Get-WB08NetworkSetupPlan {
    $path = Join-Path (Get-WB08NetworkSetupToolRoot) 'seven-programs.json'
    Assert-WB08PlainPathChain $path
    $bytes = [IO.File]::ReadAllBytes($path)
    $anchor = '2dc6f08889e86f90d8bdcc2d412068ea6d627f82118808fd06711947e80ef9f6'
    if ((Get-WB08Digest $bytes) -cne $anchor) { throw 'TRUSTED_SEVEN_PROGRAM_PLAN_DIGEST_MISMATCH' }
    try { $plan = [Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json }
    catch { throw 'TRUSTED_PLAN_JSON_INVALID' }
    if ($plan.schemaVersion -ne 1 -or $plan.task -cne 'WB08-APP-NETWORK-20261112-R2' -or
        $plan.targetMachine -cne 'DESKTOP-86A9ATK' -or $plan.groupPrefix -cne 'WB08-APP-NETWORK-20261112-R2' -or
        $plan.trustedR2ManifestSha256 -cne '1bfd4497edeaf5e56acc6f7586f0191152dfab221ef7cb064f2fa4f6da90380b' -or
        @($plan.programs).Count -ne 7) { throw 'TRUSTED_PLAN_SCOPE_INVALID' }
    return [pscustomobject]@{ plan = $plan; sha256 = $anchor }
}

function Get-WB08NetworkSetupIdentity {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return [pscustomobject]@{ name = $identity.Name; machine = [Environment]::MachineName
        isAdministrator = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) }
}

function Get-WB08NetworkSetupLegacyEvidence {
    return [pscustomobject]@{
        root = 'C:\Users\T\Desktop\wb-08-禁网\WB08-App-Network-Setup'
        files = @(
            [pscustomobject]@{ relativePath = 'set-target-app-network.ps1'; bytes = 29488; sha256 = '344a76b68a7cef7e6089e0c04511a42b5def14296fb7c26649a046b61dfd98f3' },
            [pscustomobject]@{ relativePath = 'seven-programs.json'; bytes = 1625; sha256 = '2dc6f08889e86f90d8bdcc2d412068ea6d627f82118808fd06711947e80ef9f6' },
            [pscustomobject]@{ relativePath = 'state/state.json'; bytes = 3269; sha256 = '0a7e01640c8b14f7b40b0644c5d031b2b22457a6a218d409b2e88146a8bbd394' },
            [pscustomobject]@{ relativePath = 'state/journal.jsonl'; bytes = 104; sha256 = 'a2d0bd6329ac63bc56cfbe14762fe7bd99b3033a6a1cdcc5a8f08799e6e63552' },
            [pscustomobject]@{ relativePath = 'results/run-Apply-20261112-085805-691-00dc854f9dc7475ca6047bc7eae4936b/report.json'; bytes = 4506; sha256 = '964fef6a9d37b7eebde29af7d43883db7d54f1e4e26562cb4e0113ba9f4165b8' }
        )
    }
}

function Get-WB08FwProfiles { return @(Get-NetFirewallProfile -PolicyStore ActiveStore -ErrorAction Stop) }
function Get-WB08FwRules([string]$Store) { return @(Get-NetFirewallRule -PolicyStore $Store -ErrorAction Stop) }

function Test-WB08ProgramSame([string]$Left, [string]$Right) {
    if ($Left.Equals($Right, [StringComparison]::OrdinalIgnoreCase)) { return $true }
    $expanded = [Environment]::ExpandEnvironmentVariables($Left)
    if ($expanded -notmatch '^[A-Za-z]:[\\/]' -or -not [IO.File]::Exists($expanded)) { return $false }
    return (Get-WB08PhysicalPathIdentity ([IO.Path]::GetFullPath($expanded))).Equals(
        (Get-WB08PhysicalPathIdentity $Right), [StringComparison]::OrdinalIgnoreCase)
}

function Get-WB08FwProgramAssociations([string]$Store, $Programs) {
    foreach ($filter in @(Get-NetFirewallApplicationFilter -PolicyStore $Store -ErrorAction Stop)) {
        foreach ($program in $Programs) {
            if (Test-WB08ProgramSame ([string]$filter.Program) $program) {
                $associated = @($filter | Get-NetFirewallRule -ErrorAction Stop)
                if ($associated.Count -eq 0) { throw 'PROGRAM_FILTER_ASSOCIATION_MISSING' }
                foreach ($rule in $associated) { [pscustomobject]@{ Name = [string]$rule.Name; Program = [string]$filter.Program } }
                break
            }
        }
    }
}

function Get-WB08FwSnapshot($Rule) {
    return [ordered]@{ rule = $Rule; filters = [ordered]@{
        application = @($Rule | Get-NetFirewallApplicationFilter -ErrorAction Stop)
        address = @($Rule | Get-NetFirewallAddressFilter -ErrorAction Stop)
        port = @($Rule | Get-NetFirewallPortFilter -ErrorAction Stop)
        service = @($Rule | Get-NetFirewallServiceFilter -ErrorAction Stop)
        interface = @($Rule | Get-NetFirewallInterfaceFilter -ErrorAction Stop)
        interfaceType = @($Rule | Get-NetFirewallInterfaceTypeFilter -ErrorAction Stop)
        security = @($Rule | Get-NetFirewallSecurityFilter -ErrorAction Stop)
    } }
}

function ConvertTo-WB08SemanticValue($Value) {
    if ($null -eq $Value) { return $null }
    if ($Value -is [string] -or $Value -is [bool] -or $Value -is [ValueType]) {
        if ($Value -is [enum]) { return [string]$Value }
        if ($Value -is [DateTime]) { return $Value.ToUniversalTime().ToString('o') }
        return $Value
    }
    if ($Value -is [Collections.IDictionary]) {
        $result = [ordered]@{}
        foreach ($key in @($Value.Keys | Sort-Object)) { $result[[string]$key] = ConvertTo-WB08SemanticValue $Value[$key] }
        return $result
    }
    if ($Value -is [Collections.IEnumerable]) {
        $items = @(); foreach ($item in $Value) { $items += ,(ConvertTo-WB08SemanticValue $item) }
        return ,$items
    }
    $properties = $Value.PSObject.Properties
    $result = [ordered]@{}
    # Only provider transport metadata and explicitly dynamic status are excluded.
    $dynamic = @('CimClass', 'CimInstanceProperties', 'CimSystemProperties', 'PSComputerName', 'PSShowComputerName',
        'RunspaceId', 'Status', 'StatusCode', 'PrimaryStatus', 'EnforcementStatus')
    if ($null -ne $Value.PSObject.Properties['CimInstanceProperties']) {
        $native = [ordered]@{}
        foreach ($property in @($Value.CimInstanceProperties | Sort-Object Name)) {
            if ($dynamic -notcontains $property.Name) {
                $native[$property.Name] = ConvertTo-WB08SemanticValue ($property.PSObject.Properties['Value'].get_Value())
                $result[$property.Name] = $native[$property.Name]
            }
        }
        # ETS may translate a same-named numeric native property into an enum,
        # or expose another name (Name/Group/Profile/Program/Service/etc.). Keep
        # the complete native semantics as well as all visible ETS semantics.
        $result['nativeCimProperties'] = $native
    }
    foreach ($property in @($properties | Sort-Object Name)) {
        if ($dynamic -notcontains $property.Name) {
            # PS's normal .Value binder silently returns null for a throwing
            # ScriptProperty getter. Calling the accessor preserves the failure.
            $result[$property.Name] = ConvertTo-WB08SemanticValue ($property.get_Value())
        }
    }
    return $result
}

function Get-WB08CanonicalJson($Value) { return ConvertTo-Json -InputObject (ConvertTo-WB08SemanticValue $Value) -Depth 50 -Compress }
function Get-WB08SemanticDigest($Value) { return Get-WB08Digest ([Text.Encoding]::UTF8.GetBytes((Get-WB08CanonicalJson $Value))) }

function Test-WB08Within([string]$Path, [string]$Parent) {
    return $Path.Equals($Parent, [StringComparison]::OrdinalIgnoreCase) -or
        $Path.StartsWith($Parent.TrimEnd([char[]]'\/') + '\', [StringComparison]::OrdinalIgnoreCase)
}

function Assert-WB08WritePath([string]$Path, [string]$SoftwareRoot) {
    Assert-WB08PlainPathChain $Path
    Assert-WB08PlainPathChain $SoftwareRoot
    $identity = Get-WB08PhysicalPathIdentity $Path
    $appIdentity = Get-WB08PhysicalPathIdentity $SoftwareRoot
    if ((Test-WB08Within $identity $appIdentity) -or (Test-WB08Within $appIdentity $identity)) { throw 'TOOL_STATE_OUTPUT_PHYSICALLY_OVERLAPS_SOFTWARE' }
}

function Write-WB08NewJson([string]$Path, $Data, [string]$SoftwareRoot) {
    Assert-WB08WritePath $Path $SoftwareRoot
    $stream = [IO.File]::Open($Path, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)
    try {
        $raw = [Text.UTF8Encoding]::new($false).GetBytes((ConvertTo-Json -InputObject $Data -Depth 50) + [Environment]::NewLine)
        $stream.Write($raw, 0, $raw.Length); $stream.Flush($true)
    } finally { $stream.Dispose() }
}

function Read-WB08Json([string]$Path) {
    Assert-WB08PlainPathChain $Path
    try { return [IO.File]::ReadAllText($Path, [Text.Encoding]::UTF8) | ConvertFrom-Json }
    catch { throw "STATE_OR_RECEIPT_READ_INVALID: $([IO.Path]::GetFileName($Path))" }
}

function Get-WB08JournalNativeType {
    $existing = 'WB08.Network.JournalNative' -as [type]
    if ($null -ne $existing) { return $existing }
    $name = New-Object Reflection.AssemblyName('WB08NetworkJournalIdentity')
    $access = [Reflection.Emit.AssemblyBuilderAccess]::Run
    if ([Reflection.Emit.AssemblyBuilder].GetMethods().Name -contains 'DefineDynamicAssembly') {
        $assembly = [Reflection.Emit.AssemblyBuilder]::DefineDynamicAssembly($name, $access)
    } else { $assembly = [AppDomain]::CurrentDomain.DefineDynamicAssembly($name, $access) }
    $type = $assembly.DefineDynamicModule('JournalIdentity').DefineType('WB08.Network.JournalNative', [Reflection.TypeAttributes]'Public, Abstract, Sealed')
    $method = $type.DefinePInvokeMethod('GetFileInformationByHandle', 'kernel32.dll',
        [Reflection.MethodAttributes]'Public, Static, PinvokeImpl', [Reflection.CallingConventions]::Standard,
        [bool], [type[]]@([IntPtr], [IntPtr]), [Runtime.InteropServices.CallingConvention]::Winapi,
        [Runtime.InteropServices.CharSet]::Unicode)
    $method.SetImplementationFlags([Reflection.MethodImplAttributes]::PreserveSig)
    return $type.CreateType()
}

function Assert-WB08SingleLinkJournalHandle([IO.FileStream]$Stream) {
    $native = Get-WB08JournalNativeType
    # BY_HANDLE_FILE_INFORMATION is 52 bytes on both Windows x86/x64;
    # nNumberOfLinks is DWORD at offset 40. Query the held stream, not its name.
    $information = [Runtime.InteropServices.Marshal]::AllocHGlobal(52)
    try {
        if (-not $native::GetFileInformationByHandle($Stream.SafeFileHandle.DangerousGetHandle(), $information)) {
            throw 'JOURNAL_LINK_COUNT_UNVERIFIABLE'
        }
        if ([Runtime.InteropServices.Marshal]::ReadInt32($information, 40) -ne 1) {
            throw 'JOURNAL_HARD_LINKS_FORBIDDEN'
        }
    } finally { [Runtime.InteropServices.Marshal]::FreeHGlobal($information) }
}

function Open-WB08Journal([string]$Path, [string]$SoftwareRoot, [bool]$CreateNew = $false) {
    Assert-WB08WritePath $Path $SoftwareRoot
    $mode = [IO.FileMode]::Open
    if ($CreateNew) { $mode = [IO.FileMode]::CreateNew }
    # Keep this handle for the whole action. Other writers and delete/replace
    # handles cannot coexist; all reads and appends use this same verified file.
    $stream = [IO.File]::Open($Path, $mode, [IO.FileAccess]::ReadWrite, [IO.FileShare]::Read)
    try { Assert-WB08SingleLinkJournalHandle $stream; return $stream }
    catch { $stream.Dispose(); throw }
}

function Add-WB08Journal([string]$Path, [string]$Event, [string]$Name, [string]$SoftwareRoot, [IO.FileStream]$Stream) {
    Assert-WB08WritePath $Path $SoftwareRoot
    Assert-WB08SingleLinkJournalHandle $Stream
    [void]$Stream.Seek(0, [IO.SeekOrigin]::End)
    $raw = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -Compress -InputObject ([ordered]@{
        utc = [DateTime]::UtcNow.ToString('o'); event = $Event; name = $Name
    })) + [Environment]::NewLine)
    $Stream.Write($raw, 0, $raw.Length); $Stream.Flush($true)
}

function Read-WB08JournalEvents([IO.FileStream]$Stream) {
    Assert-WB08SingleLinkJournalHandle $Stream
    $Stream.Position = 0
    $reader = New-Object IO.StreamReader($Stream, [Text.Encoding]::UTF8, $true, 4096, $true)
    try {
        while (-not $reader.EndOfStream) {
            $line = $reader.ReadLine()
            try { $event = $line | ConvertFrom-Json } catch { throw 'STATE_JOURNAL_INVALID_JSON' }
            $event
        }
    } finally { $reader.Dispose() }
}

function Get-WB08Specifications($Plan) {
    $index = 0
    foreach ($pin in $Plan.programs) {
        $index++
        [pscustomobject]@{ ordinal = $index; name = $Plan.groupPrefix + '-' + $index.ToString('00')
            program = [IO.Path]::Combine($Plan.softwareRoot, $pin.relativePath.Replace('/', '\'))
            bytes = [long]$pin.bytes; sha256 = [string]$pin.sha256 }
    }
}

function Assert-WB08CurrentPins($Specifications) {
    foreach ($spec in $Specifications) {
        Assert-WB08PlainPathChain $spec.program
        $stream = [IO.File]::Open($spec.program, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
        try {
            if ($stream.Length -ne $spec.bytes) { throw 'PROGRAM_SIZE_PIN_MISMATCH' }
            $algorithm = [Security.Cryptography.SHA256]::Create()
            try { $digest = ([BitConverter]::ToString($algorithm.ComputeHash($stream))).Replace('-', '').ToLowerInvariant() }
            finally { $algorithm.Dispose() }
            if ($digest -cne $spec.sha256) { throw 'PROGRAM_SHA256_PIN_MISMATCH' }
        } finally { $stream.Dispose() }
    }
}

function Assert-WB08RuleScope($Snapshot, $Specification, $Plan) {
    $rule = $Snapshot.rule
    if ([string]$rule.Name -cne $Specification.name -or [string]$rule.Group -cne $Plan.groupPrefix -or
        [string]$rule.Direction -ne 'Outbound' -or [string]$rule.Action -ne 'Block' -or
        [string]$rule.Enabled -ne 'True' -or [string]$rule.Profile -ne 'Any') { throw 'RULE_KEY_FIELDS_OR_SCOPE_MISMATCH' }
    foreach ($kind in @('application', 'address', 'port', 'service', 'interface', 'interfaceType', 'security')) {
        if (@($Snapshot.filters.$kind).Count -ne 1) { throw 'RULE_FILTER_SET_INCOMPLETE' }
    }
    # State data must never select another filesystem path, even for metadata reads.
    if (-not ([string]$Snapshot.filters.application[0].Program).Equals($Specification.program, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'RULE_PROGRAM_ASSOCIATION_MISMATCH'
    }
}

function Invoke-WB08TargetAppNetwork {
    param([ValidateSet('Apply', 'Restore', 'Inspect')][string]$Action)
    $exitCode = 2; $stage = 'trusted-plan'; $output = $null; $plan = $null; $journalStream = $null; $legacyEvidence = $null
    $report = [ordered]@{ schemaVersion = 1; action = $Action; status = 'REJECTED'; utc = [DateTime]::UtcNow.ToString('o')
        identity = $null; planSha256 = $null; softwareRoot = $null; programs = @(); profiles = @(); beforeRules = @(); afterRules = @()
        attempted = @(); created = @(); owned = @(); removed = @(); absent = @(); errors = @(); inspect = $null
        productExecuted = $false; firewallChanged = $false; globalProfilesChanged = $false; actualConnectivityTested = $false
        gates = [ordered]@{ functionalAcceptance = $false; formalAcceptance = $false; cleanEnvironmentVerified = $false
            distributionAllowed = $false; productionReady = $false; powerLossTested = $false; wb09HandoffReady = $false } }
    try {
        $trusted = Get-WB08NetworkSetupPlan; $plan = $trusted.plan
        $report.planSha256 = $trusted.sha256; $report.softwareRoot = $plan.softwareRoot; $report.programs = @($plan.programs)
        $specifications = @(Get-WB08Specifications $plan)
        $tool = [IO.Path]::GetFullPath((Get-WB08NetworkSetupToolRoot)).TrimEnd([char[]]'\/')
        $stateDirectory = Join-Path $tool 'state'; $statePath = Join-Path $stateDirectory 'state.json'; $journalPath = Join-Path $stateDirectory 'journal.jsonl'
        $stage = 'safe-paths'
        Assert-WB08WritePath $tool $plan.softwareRoot
        Assert-WB08WritePath $stateDirectory $plan.softwareRoot
        Assert-WB08PlainPathChain $statePath; Assert-WB08PlainPathChain $journalPath
        foreach ($spec in $specifications) { Assert-WB08PlainPathChain $spec.program }
        $results = Join-Path $tool 'results'
        Assert-WB08WritePath $results $plan.softwareRoot
        if ($Action -eq 'Inspect') {
            $legacyEvidence = Get-WB08NetworkSetupLegacyEvidence
            $report.inspect = [ordered]@{ legacyRoot = $legacyEvidence.root; evidence = @(); stores = @(); completedQueries = @(); queriesComplete = $false }
            Assert-WB08PlainPathChain $legacyEvidence.root
            if (-not [IO.Directory]::Exists($legacyEvidence.root)) { throw 'FIXED_OLD_TOOL_ROOT_MISSING' }
            Assert-WB08WritePath $tool $legacyEvidence.root
            Assert-WB08WritePath $results $legacyEvidence.root
            foreach ($file in $legacyEvidence.files) { Assert-WB08PlainPathChain (Join-Path $legacyEvidence.root $file.relativePath) }
        }
        [void][IO.Directory]::CreateDirectory($results)
        $output = Join-Path $results ('run-' + $Action + '-' + [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss-fff') + '-' + [Guid]::NewGuid().ToString('N'))
        Assert-WB08WritePath $output $plan.softwareRoot
        if ($Action -eq 'Inspect') { Assert-WB08WritePath $output $legacyEvidence.root }
        $null = New-Item -Path $output -ItemType Directory -ErrorAction Stop
        $stage = 'identity'
        $identity = Get-WB08NetworkSetupIdentity; $report.identity = $identity
        if (-not $identity.isAdministrator) { throw 'ADMINISTRATOR_REQUIRED_NO_AUTOMATIC_ELEVATION' }
        if ([string]$identity.machine -cne [string]$plan.targetMachine) { throw 'FIXED_TARGET_MACHINE_REQUIRED' }
        $scope = [ordered]@{ task = $plan.task; machine = $plan.targetMachine; softwareRoot = $plan.softwareRoot
            groupPrefix = $plan.groupPrefix; programs = @($plan.programs) }
        if ($Action -eq 'Inspect') {
            # The old tool and every old receipt remain input data, never code or
            # writable state. This branch never opens a journal or checks exe pins.
            $stage = 'inspect-fixed-old-evidence'
            foreach ($file in $legacyEvidence.files) {
                $path = Join-Path $legacyEvidence.root $file.relativePath
                Assert-WB08PlainPathChain $path
                $observed = [ordered]@{ relativePath = $file.relativePath; expectedBytes = $file.bytes; expectedSha256 = $file.sha256
                    actualBytes = $null; actualSha256 = $null; matched = $false }
                $report.inspect.evidence += @($observed)
                if (-not [IO.File]::Exists($path)) { throw 'FIXED_OLD_EVIDENCE_FILE_MISSING' }
                $exitCode = 1
                $stream = [IO.File]::Open($path, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
                try {
                    $observed.actualBytes = $stream.Length
                    $algorithm = [Security.Cryptography.SHA256]::Create()
                    try { $observed.actualSha256 = ([BitConverter]::ToString($algorithm.ComputeHash($stream))).Replace('-', '').ToLowerInvariant() }
                    finally { $algorithm.Dispose() }
                } finally { $stream.Dispose() }
                $exitCode = 2
                $observed.matched = $observed.actualBytes -eq $file.bytes -and $observed.actualSha256 -ceq $file.sha256
                if (-not $observed.matched) { throw 'FIXED_OLD_EVIDENCE_BYTES_CHANGED_NO_MUTATION' }
                $report.inspect.completedQueries += @('old-evidence:' + $file.relativePath)
            }
            $exitCode = 1
            foreach ($store in @('PersistentStore', 'ActiveStore')) {
                $stage = 'inspect-' + $store + '-rules'
                $rules = @(Get-WB08FwRules $store)
                $report.inspect.completedQueries += @($store + ':rules')
                $stage = 'inspect-' + $store + '-program-associations'
                $associations = @(Get-WB08FwProgramAssociations $store @($specifications | ForEach-Object { $_.program }))
                $report.inspect.completedQueries += @($store + ':program-associations')
                $storeReport = [ordered]@{ store = $store; programAssociations = $associations; rules = @() }
                $report.inspect.stores += @($storeReport)
                foreach ($rule in $rules) {
                    $name = [string]$rule.Name; $group = [string]$rule.Group
                    $relevant = $name.StartsWith($plan.groupPrefix, [StringComparison]::OrdinalIgnoreCase) -or
                        $group.StartsWith($plan.groupPrefix, [StringComparison]::OrdinalIgnoreCase) -or
                        $name.StartsWith('WB08-OCR-DIAG-20261109', [StringComparison]::OrdinalIgnoreCase) -or
                        $group.StartsWith('WB08-OCR-DIAG-20261109', [StringComparison]::OrdinalIgnoreCase) -or
                        @($associations | Where-Object { [string]$_.Name -ceq $name }).Count -gt 0
                    if (-not $relevant) { continue }
                    $stage = 'inspect-' + $store + '-snapshot:' + $name
                    $snapshot = ConvertTo-WB08SemanticValue (Get-WB08FwSnapshot $rule)
                    $entry = [ordered]@{ store = $store; sourceType = $rule.GetType().FullName; etsTypeNames = @($rule.PSObject.TypeNames); snapshot = $snapshot }
                    $storeReport.rules += @($entry)
                    foreach ($kind in @('application', 'address', 'port', 'service', 'interface', 'interfaceType', 'security')) {
                        if (@($snapshot.filters.$kind).Count -eq 0) { throw ('INSPECT_FILTER_QUERY_INCOMPLETE:' + $kind) }
                    }
                    $report.inspect.completedQueries += @($store + ':snapshot:' + $name)
                }
            }
            $report.inspect.queriesComplete = $true
            $report.status = 'INSPECTED_RULES_ONLY'; $exitCode = 0
        } elseif ($Action -eq 'Apply') {
            if ([IO.Directory]::Exists($stateDirectory) -or [IO.File]::Exists($stateDirectory)) { throw 'EXISTING_STATE_REFUSE_REPEAT_APPLY' }
            $stage = 'seven-program-pins'; Assert-WB08CurrentPins $specifications
            $stage = 'profiles'; $exitCode = 1; $profiles = @(Get-WB08FwProfiles); $exitCode = 2
            $report.profiles = @($profiles | ForEach-Object { [ordered]@{ Name = [string]$_.Name; Enabled = [string]$_.Enabled
                DefaultOutboundAction = [string]$_.DefaultOutboundAction; AllowLocalFirewallRules = [string]$_.AllowLocalFirewallRules } })
            if ($profiles.Count -ne 3 -or @($profiles | ForEach-Object { [string]$_.Name } | Sort-Object -Unique).Count -ne 3) { throw 'THREE_FIREWALL_PROFILES_REQUIRED' }
            foreach ($profile in $profiles) {
                if ([string]$profile.Name -notin @('Domain', 'Private', 'Public') -or [string]$profile.Enabled -ne 'True' -or
                    [string]$profile.AllowLocalFirewallRules -ne 'True' -or [string]$profile.DefaultOutboundAction -ne 'Allow') { throw 'PROFILE_ENABLED_LOCAL_RULES_OUTBOUND_ALLOW_REQUIRED' }
            }
            $stage = 'preexisting-rules'
            foreach ($store in @('PersistentStore', 'ActiveStore')) {
                $exitCode = 1; $rules = @(Get-WB08FwRules $store); $exitCode = 2
                foreach ($rule in $rules) {
                    if (([string]$rule.Name).StartsWith($plan.groupPrefix, [StringComparison]::OrdinalIgnoreCase) -or
                        ([string]$rule.Group).StartsWith($plan.groupPrefix, [StringComparison]::OrdinalIgnoreCase) -or
                        ([string]$rule.Group).StartsWith('WB08-OCR-DIAG-20261109', [StringComparison]::OrdinalIgnoreCase)) { throw 'EXISTING_DEDICATED_RULE_COLLISION' }
                }
                $exitCode = 1; $associations = @(Get-WB08FwProgramAssociations $store @($specifications | ForEach-Object { $_.program })); $exitCode = 2
                if ($associations.Count -ne 0) { $report.beforeRules = $associations; throw 'EXISTING_SEVEN_PROGRAM_RULE_ASSOCIATION' }
            }
            $stage = 'state-create'; $exitCode = 1
            Assert-WB08WritePath $stateDirectory $plan.softwareRoot
            $null = New-Item -Path $stateDirectory -ItemType Directory -ErrorAction Stop
            Write-WB08NewJson $statePath ([ordered]@{ schemaVersion = 1; planSha256 = $trusted.sha256; scope = $scope
                identity = $identity; createdUtc = [DateTime]::UtcNow.ToString('o'); ownershipClaim = 'fixed-package-scope-only-not-authenticated' }) $plan.softwareRoot
            $journalStream = Open-WB08Journal $journalPath $plan.softwareRoot $true
            foreach ($spec in $specifications) {
                $stage = 'rule-create'
                Add-WB08Journal $journalPath 'APPLY_INTENT' $spec.name $plan.softwareRoot $journalStream
                $report.attempted += @($spec.name); $report.firewallChanged = $null
                $null = New-NetFirewallRule -Name $spec.name -DisplayName $spec.name -Group $plan.groupPrefix -Description 'WB08 application-only outbound block; preserve remote access' -Program $spec.program -Direction Outbound -Action Block -Enabled True -Profile Any -PolicyStore PersistentStore -ErrorAction Stop
                $report.firewallChanged = $true; $report.created += @($spec.name)
                $stage = 'persistent-created-readback'
                $matches = @(Get-WB08FwRules 'PersistentStore' | Where-Object { [string]$_.Name -ceq $spec.name })
                if ($matches.Count -ne 1) { throw 'CREATED_PERSISTENT_RULE_MISSING_OR_DUPLICATE' }
                $snapshot = ConvertTo-WB08SemanticValue (Get-WB08FwSnapshot $matches[0])
                Assert-WB08RuleScope $snapshot $spec $plan
                Write-WB08NewJson (Join-Path $stateDirectory ('created-' + $spec.ordinal.ToString('00') + '.json')) ([ordered]@{
                    schemaVersion = 1; planSha256 = $trusted.sha256; ruleName = $spec.name; program = $spec.program
                    snapshot = $snapshot; snapshotSha256 = Get-WB08SemanticDigest $snapshot
                }) $plan.softwareRoot
                $report.owned += @($spec.name)
                Add-WB08Journal $journalPath 'APPLY_CREATED' $spec.name $plan.softwareRoot $journalStream
            }
            $stage = 'active-readback'; $active = @(Get-WB08FwRules 'ActiveStore')
            foreach ($spec in $specifications) {
                $matches = @($active | Where-Object { [string]$_.Name -ceq $spec.name })
                if ($matches.Count -ne 1) { throw 'ACTIVE_RULE_MISSING_OR_DUPLICATE' }
                $snapshot = ConvertTo-WB08SemanticValue (Get-WB08FwSnapshot $matches[0])
                Assert-WB08RuleScope $snapshot $spec $plan; $report.afterRules += @($snapshot)
            }
            $report.status = 'APPLIED_RULES_READBACK'; $exitCode = 0
        } else {
            $stage = 'restore-state-validation'
            $state = Read-WB08Json $statePath
            if ($state.schemaVersion -ne 1 -or [string]$state.planSha256 -cne $trusted.sha256 -or
                (Get-WB08SemanticDigest $state.scope) -cne (Get-WB08SemanticDigest $scope)) { throw 'STATE_SCOPE_OR_PLAN_ANCHOR_MISMATCH' }
            Assert-WB08PlainPathChain $journalPath
            $journalStream = Open-WB08Journal $journalPath $plan.softwareRoot
            $events = @(Read-WB08JournalEvents $journalStream)
            foreach ($event in $events) {
                if ([string]$event.name -notin @($specifications | ForEach-Object { $_.name }) -or
                    [string]$event.event -notin @('APPLY_INTENT', 'APPLY_CREATED', 'RESTORE_INTENT', 'RESTORE_REMOVED')) { throw 'STATE_JOURNAL_OUTSIDE_FIXED_SCOPE' }
            }
            $exitCode = 1; $current = @(Get-WB08FwRules 'PersistentStore'); $exitCode = 2
            $candidates = @()
            foreach ($spec in $specifications) {
                $recordPath = Join-Path $stateDirectory ('created-' + $spec.ordinal.ToString('00') + '.json')
                Assert-WB08PlainPathChain $recordPath
                $intended = @($events | Where-Object { $_.event -eq 'APPLY_INTENT' -and $_.name -ceq $spec.name }).Count -gt 0
                if ($intended) { $report.attempted += @($spec.name) }
                $matches = @($current | Where-Object { [string]$_.Name -ceq $spec.name })
                if ($matches.Count -gt 1) { throw 'RESTORE_DUPLICATE_CANDIDATE' }
                if (-not [IO.File]::Exists($recordPath)) {
                    if ($matches.Count -gt 0) { throw 'EXISTING_INTENT_WITHOUT_PERSISTENT_BASELINE_REFUSE_DELETE' }
                    if ($intended) { $report.absent += @($spec.name) }; continue
                }
                $record = Read-WB08Json $recordPath
                if (-not $intended -or $record.schemaVersion -ne 1 -or [string]$record.planSha256 -cne $trusted.sha256 -or
                    [string]$record.ruleName -cne $spec.name -or [string]$record.program -cne $spec.program -or
                    [string]$record.snapshotSha256 -cne (Get-WB08SemanticDigest $record.snapshot)) { throw 'CREATED_RECEIPT_SCOPE_OR_DIGEST_INVALID' }
                Assert-WB08RuleScope $record.snapshot $spec $plan
                $report.owned += @($spec.name)
                if ($matches.Count -eq 0) { $report.absent += @($spec.name); continue }
                $exitCode = 1; $snapshot = ConvertTo-WB08SemanticValue (Get-WB08FwSnapshot $matches[0]); $exitCode = 2
                Assert-WB08RuleScope $snapshot $spec $plan
                if ((Get-WB08SemanticDigest $snapshot) -cne [string]$record.snapshotSha256) { throw 'EXTERNAL_RULE_OR_FILTER_MODIFICATION_REFUSE_ALL_DELETIONS' }
                $report.beforeRules += @($snapshot); $candidates += @($spec)
            }
            # Every candidate has been validated before the first removal.
            Assert-WB08SingleLinkJournalHandle $journalStream
            $stage = 'restore-remove'; $exitCode = 1
            foreach ($spec in $candidates) {
                Add-WB08Journal $journalPath 'RESTORE_INTENT' $spec.name $plan.softwareRoot $journalStream
                Assert-WB08SingleLinkJournalHandle $journalStream
                $report.firewallChanged = $null
                $null = Remove-NetFirewallRule -Name $spec.name -PolicyStore PersistentStore -ErrorAction Stop
                $report.firewallChanged = $true; $report.removed += @($spec.name)
                Add-WB08Journal $journalPath 'RESTORE_REMOVED' $spec.name $plan.softwareRoot $journalStream
            }
            $stage = 'restore-readback'
            foreach ($store in @('PersistentStore', 'ActiveStore')) {
                $remaining = @(Get-WB08FwRules $store | Where-Object { [string]$_.Name -cin @($report.owned) })
                if ($remaining.Count -gt 0) { throw 'RESTORE_RULE_STILL_PRESENT_NO_RETRY' }
            }
            $report.status = 'RESTORED_RULES_READBACK'; $exitCode = 0
        }
    } catch {
        $report.errors += @([ordered]@{ stage = $stage; message = $_.Exception.Message })
        if ($exitCode -eq 2) { $report.status = 'REJECTED' } else { $report.status = 'ERROR' }
    } finally { if ($null -ne $journalStream) { $journalStream.Dispose() } }
    if ($null -ne $output -and [IO.Directory]::Exists($output)) {
        try {
            if ($Action -eq 'Inspect') { Assert-WB08WritePath (Join-Path $output 'report.json') $legacyEvidence.root }
            Write-WB08NewJson (Join-Path $output 'report.json') $report $plan.softwareRoot
        }
        catch { $exitCode = 1; Write-Host ('REPORT_WRITE_ERROR: ' + $_.Exception.Message) }
        Write-Host ('REPORT: ' + (Join-Path $output 'report.json'))
    }
    Write-Host ('STATUS: ' + $report.status + '; exit=' + $exitCode)
    foreach ($failure in $report.errors) { Write-Host ($failure.stage + ': ' + $failure.message) }
    return $exitCode
}

if ($MyInvocation.InvocationName -ne '.') { exit (Invoke-WB08TargetAppNetwork -Action $Action) }
