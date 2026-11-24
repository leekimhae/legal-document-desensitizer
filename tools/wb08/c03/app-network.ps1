[CmdletBinding()]
param(
    [ValidateSet('Inspect','Apply','Restore')][string]$Mode = 'Inspect',
    [string]$InstallRoot,
    [Guid]$RunId,
    [string]$ReceiptDirectory,
    [switch]$Commit
)

$ErrorActionPreference = 'Stop'
$requestedInstallRoot = $InstallRoot
. (Join-Path $PSScriptRoot 'env-inventory.ps1')

function Get-C03NetworkProgramPaths {
    'runtime/electron/electron.exe', '.runtime/python/python.exe', '.runtime/paddleocr-cpu/python/python.exe',
    'out/native/MineruHost.exe', 'out/native/SidecarHost.exe', 'out/native/PathBroker.exe', 'out/native/SecretPrompt.exe'
}

function Get-C03ManifestName { -join [char[]](0x4FBF,0x643A,0x6E05,0x5355) + '.json' }

function New-C03FirewallPlan([string]$Install, [Guid]$Id, [string]$ManifestHash) {
    if ($Id -eq [Guid]::Empty) { throw 'C03_RUN_ID_REQUIRED' }
    $root = (Get-C03InstallPath $Install).path
    $manifestPath = (Get-C03Path (Join-Path $root (Get-C03ManifestName))).path
    $manifestBytes = [IO.File]::ReadAllBytes($manifestPath)
    if ((Get-WB08Digest $manifestBytes) -cne $ManifestHash) { throw 'C03_MANIFEST_HASH_MISMATCH' }
    $manifest = [Text.Encoding]::UTF8.GetString($manifestBytes) | ConvertFrom-Json
    $group = 'WB08-C03-C09-' + $Id.ToString('N')
    $ordinal = 0
    $specs = @(foreach ($relative in Get-C03NetworkProgramPaths) {
        $ordinal++
        $pins = @($manifest.entries | Where-Object { $_.path -ceq $relative })
        if ($pins.Count -ne 1 -or $pins[0].sha256 -cnotmatch '^[a-f0-9]{64}$' -or $pins[0].bytes -le 0) { throw 'C03_MANIFEST_ENTRY' }
        $pin = $pins[0]
        $file = (Get-C03Path (Join-Path $root $relative)).path
        $stream = [IO.File]::Open($file, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
        try {
            if ($stream.Length -ne $pin.bytes) { throw "C03_PROGRAM_LENGTH_MISMATCH: $relative" }
            $hash = [Security.Cryptography.SHA256]::Create()
            try { $digest = [BitConverter]::ToString($hash.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
            finally { $hash.Dispose() }
            if ($digest -cne $pin.sha256) { throw "C03_PROGRAM_HASH_MISMATCH: $relative" }
        } finally { $stream.Dispose() }
        [pscustomobject][ordered]@{ name=('{0}-{1:D2}' -f $group, $ordinal); group=$group; program=$file
            relativePath=$relative; bytes=$pin.bytes; sha256=$pin.sha256 }
    })
    return [pscustomobject][ordered]@{ runId=$Id.ToString('D'); group=$group; installRoot=$root
        manifestSha256=$ManifestHash; specs=$specs }
}

function New-C03ExpectedRule($Row) {
    return [pscustomobject][ordered]@{ Name=$Row.name; DisplayName=$Row.name; Group=$Row.group; Description=$Row.description
        Direction='Outbound'; Action='Block'; Enabled='True'; Profile='Any'; EdgeTraversalPolicy='Block'
        LooseSourceMapping='False'; LocalOnlyMapping='False'; Platform=''; Owner=''; PolicyStoreSource='PersistentStore'
        PolicyStoreSourceType='Local'; PolicyAppId=''; PackageFamilyName=''; RemoteDynamicKeywordAddresses=''
        Filters=[ordered]@{
            application=[pscustomobject]@{ Program=$Row.program; Package=''; PackageFamilyName=''; PolicyAppId='' }
            address=[pscustomobject]@{ LocalAddress=@('Any'); RemoteAddress=@('Any'); RemoteDynamicKeywordAddresses='' }
            port=[pscustomobject]@{ Protocol='Any'; LocalPort=@('Any'); RemotePort=@('Any'); IcmpType=@('Any'); DynamicTarget='Any' }
            service=[pscustomobject]@{ Service='Any' }
            interface=[pscustomobject]@{ InterfaceAlias=@('Any') }
            interfaceType=[pscustomobject]@{ InterfaceType='Any' }
            security=[pscustomobject]@{ Authentication='NotRequired'; Encryption='NotRequired'; OverrideBlockRules='False'
                LocalUser='Any'; RemoteUser='Any'; RemoteMachine='Any' }
        } }
}

function Get-C03RuleValues($Expected, $Actual) {
    $values = [ordered]@{}
    $optional = @('PolicyAppId','PackageFamilyName','RemoteDynamicKeywordAddresses')
    foreach ($property in $Expected.PSObject.Properties) {
        if ($property.Name -eq 'Filters') { continue }
        $observed = $Actual.PSObject.Properties[$property.Name]
        if ($null -eq $observed -and $property.Name -notin $optional) { throw "C03_RULE_FIELD_MISSING: $($property.Name)" }
        $value = if ($null -ne $observed) { $observed.Value }
        $values[$property.Name] = if ($property.Value -is [Array]) { ,@($value | ForEach-Object { [string]$_ }) }
            elseif ($property.Value -eq '' -and @($value | Where-Object { $_ -ne '' }).Count -eq 0) { '' }
            else { [string]$value }
    }
    return [pscustomobject]$values
}

function Read-C03WindowsRules([string]$Store, $Plan) {
    $query = @{ PolicyStore=$Store; ErrorAction='Stop' }
    if ($Store -eq 'ActiveStore') { $query.TracePolicyStore = $true }
    foreach ($raw in @(Get-NetFirewallRule @query | Where-Object { $_.Group -eq $Plan.group -or $_.Name -in $Plan.specs.name })) {
        # Project only this run's semantics. The CIM instance stays internal for Remove.
        $shape = New-C03ExpectedRule ([pscustomobject]@{ name=''; group=''; description=''; program='' })
        $values = Get-C03RuleValues $shape $raw
        $snapshot = Get-WB08FwSnapshot $raw
        $filters = [ordered]@{}
        foreach ($kind in $shape.Filters.Keys) {
            $filter = @($snapshot.filters[$kind])
            if ($filter.Count -ne 1) { throw "C03_FILTER_CARDINALITY: $($raw.Name) $kind" }
            $negated = $filter[0].PSObject.Properties['IsNegated']
            if ($null -ne $negated -and $negated.Value) { throw "C03_RULE_FIELD_DRIFT: $($raw.Name) $kind.IsNegated" }
            $filters[$kind] = Get-C03RuleValues $shape.Filters[$kind] $filter[0]
        }
        $values | Add-Member -NotePropertyName Filters -NotePropertyValue $filters
        $values | Add-Member -NotePropertyName instance -NotePropertyValue $raw
        $values | Add-Member -NotePropertyName enforcement -NotePropertyValue ([string]$raw.EnforcementStatus)
        $values
    }
}

function Assert-C03RuleValues($Expected, $Observed, [string]$Label) {
    foreach ($property in $Expected.PSObject.Properties) {
        if ($property.Name -eq 'Filters') { continue }
        $field = $Observed.PSObject.Properties[$property.Name]
        $same = $false
        if ($null -ne $field) {
            $expectedValue = @($property.Value) -join '|'
            $actualValue = @($field.Value) -join '|'
            $comparison = if ($property.Name -eq 'Program') { [StringComparison]::OrdinalIgnoreCase } else { [StringComparison]::Ordinal }
            $same = [string]::Equals($expectedValue, $actualValue, $comparison)
        }
        if (-not $same) {
            throw "C03_RULE_FIELD_DRIFT: $Label $($property.Name)"
        }
    }
}

function New-C03FirewallReport($Plan) {
    $programs = @(foreach ($row in $Plan.specs) {
        $boundary = if ($row.relativePath.StartsWith('out/native/')) { 'NATIVE_NO_DIRECT_SEND_TESTED' } else { 'DIRECT_SEND_NOT_OBSERVED' }
        [ordered]@{ processPath=$row.program; processId=$null; endpoint=$null; observedAtUtc=$null
            rawError=$null; wfpEvent=$null; ruleReadbackReference=$null; status='NETWORK_UNVERIFIED'; boundary=$boundary }
    })
    return [ordered]@{ schemaVersion=1; plan=$Plan; observedAtUtc=[DateTime]::UtcNow.ToString('o'); configuration=[ordered]@{
        status='UNVERIFIED'; profiles=@(); stores=[ordered]@{}; attempted=@() }
        actualNetwork=[ordered]@{ status='NETWORK_UNVERIFIED'; programs=$programs } }
}

function Read-C03FirewallState($Plan, $Provider, $Report, $Rows) {
    $matched = @{}
    foreach ($store in 'PersistentStore','ActiveStore') {
        $found = @(& $Provider.read $store $Plan)
        $Report.configuration.stores[$store] = @(foreach ($rule in $found) {
            $copy = [ordered]@{}
            foreach ($field in $rule.PSObject.Properties) {
                if ($field.Name -ne 'instance') { $copy[$field.Name] = $field.Value }
            }
            $copy
        })
        $byName = @{}
        foreach ($rule in $found) {
            $row = @($Rows | Where-Object { $null -ne $_ -and $_.name -ceq $rule.Name })
            if ($row.Count -ne 1 -or $byName.ContainsKey($rule.Name)) { throw "C03_RULE_NAME_COLLISION: $store $($rule.Name)" }
            $expected = New-C03ExpectedRule $row[0]
            $label = "$store $($rule.Name)"
            Assert-C03RuleValues $expected $rule $label
            foreach ($kind in $expected.Filters.Keys) {
                if (-not $rule.Filters.Contains($kind)) { throw "C03_RULE_FILTER_MISSING: $label $kind" }
                Assert-C03RuleValues $expected.Filters[$kind] $rule.Filters[$kind] "$label $kind"
            }
            $byName[$rule.Name] = $rule
        }
        $matched[$store] = $byName
    }
    $persistent = $matched.PersistentStore
    $active = $matched.ActiveStore
    if ($persistent.Count -ne $active.Count -or @($persistent.Keys | Where-Object { -not $active.ContainsKey($_) }).Count) {
        throw 'C03_RULE_STORE_MISMATCH'
    }
    return $matched
}

function Get-C03FirewallRows($Plan, $Receipt) {
    if ($null -eq $Receipt -or $Receipt.schemaVersion -ne 1 -or $Receipt.machine -cne [Environment]::MachineName -or
        $Receipt.planSha256 -cne (Get-WB08SemanticDigest $Plan) -or $Receipt.nonce -cnotmatch '^[a-f0-9]{32}$') { throw 'C03_RECEIPT_MISMATCH' }
    foreach ($row in $Plan.specs) {
        $row | Select-Object *, @{ Name='description'; Expression={ 'WB08 C03 Candidate 09 ' + $Receipt.nonce } }
    }
}

function Assert-C03FirewallProfiles($Profiles) {
    foreach ($name in 'Domain','Private','Public') {
        $found = @($Profiles | Where-Object Name -eq $name)
        if ($found.Count -ne 1 -or $found[0].Enabled -ne 'True' -or $found[0].AllowLocalFirewallRules -notin @('True','NotConfigured')) {
            throw "C03_FIREWALL_PROFILE_UNAVAILABLE: $name"
        }
    }
}

function Assert-C03ActiveRules($State) {
    foreach ($rule in $State.ActiveStore.Values) {
        $status = $rule.PSObject.Properties['enforcement']
        if ($null -ne $status -and $status.Value -ne 'Full') { throw "C03_ACTIVE_ENFORCEMENT: $($rule.Name) $($status.Value)" }
    }
}

function Invoke-C03FirewallOperation([string]$Operation, $Plan, $Provider, $Report, [switch]$Commit) {
    if ($Operation -ne 'Inspect' -and -not $Commit) { throw 'C03_COMMIT_REQUIRED' }
    $Report.configuration.profiles = @(& $Provider.profiles)
    $receipt = & $Provider.load
    if ($Operation -eq 'Apply' -and $null -ne $receipt) { throw 'C03_RECEIPT_ALREADY_EXISTS' }
    if ($Operation -eq 'Restore' -and $null -eq $receipt) { throw 'C03_RESTORE_RECEIPT_REQUIRED' }
    $rows = @(if ($null -ne $receipt) { Get-C03FirewallRows $Plan $receipt })
    $state = Read-C03FirewallState $Plan $Provider $Report $rows
    if ($Operation -ne 'Restore') { Assert-C03FirewallProfiles $Report.configuration.profiles }

    if ($Operation -eq 'Apply') {
        $receipt = [pscustomobject][ordered]@{ schemaVersion=1; machine=[Environment]::MachineName
            planSha256=(Get-WB08SemanticDigest $Plan); nonce=[Guid]::NewGuid().ToString('N'); createdAtUtc=[DateTime]::UtcNow.ToString('o') }
        & $Provider.save $receipt
        $rows = @(Get-C03FirewallRows $Plan $receipt)
        foreach ($row in $rows) {
            $Report.configuration.attempted += @([ordered]@{ action='add'; name=$row.name })
            & $Provider.add $row
        }
        $state = Read-C03FirewallState $Plan $Provider $Report $rows
    }

    if ($Operation -eq 'Restore') {
        foreach ($row in $rows) {
            # Re-read the full group before each deletion. The production
            # adapter deletes the exact PersistentStore object just checked.
            $state = Read-C03FirewallState $Plan $Provider $Report $rows
            if ($state.PersistentStore.ContainsKey($row.name)) {
                $Report.configuration.attempted += @([ordered]@{ action='remove'; name=$row.name })
                & $Provider.remove $row $state.PersistentStore[$row.name]
            }
        }
        $state = Read-C03FirewallState $Plan $Provider $Report $rows
        if ($state.PersistentStore.Count -ne 0) { throw 'C03_RESTORE_STILL_PRESENT' }
        $Report.configuration.status = 'RESTORED_BOTH_STORES'
    } elseif ($Operation -eq 'Inspect' -and $null -eq $receipt -and $state.PersistentStore.Count -eq 0) {
        $Report.configuration.status = 'RULES_ABSENT'
    } else {
        if ($state.PersistentStore.Count -ne 7) { throw 'C03_REQUIRED_RULE_MISSING' }
        Assert-C03ActiveRules $state
        $Report.configuration.status = 'MATCHED_BOTH_STORES'
    }
}

function Invoke-C03WindowsFirewall([string]$Operation, [string]$Install, [Guid]$Id, [string]$Directory, [switch]$Commit) {
    $report = $null
    $mutex = $null
    $held = $false
    try {
        if ($Operation -ne 'Inspect' -and -not $Commit) { throw 'C03_COMMIT_REQUIRED' }
        if ($Operation -ne 'Inspect' -and -not (Get-WB08NetworkSetupIdentity).isAdministrator) { throw 'C03_ADMIN_REQUIRED' }
        $plan = New-C03FirewallPlan $Install $Id '2e00039a5c4b9b270174566d01945634e5bbe3170632d81acd6effd6d8b21e03'
        $report = New-C03FirewallReport $plan
        $report.operation = $Operation
        $report.machine = [Environment]::MachineName
        $work = (Get-C03Path $Directory).path
        if (-not [IO.Directory]::Exists($work)) { throw 'C03_RECEIPT_DIRECTORY_MISSING' }
        $receiptPath = Join-Path $work 'c03-firewall-receipt.json'
        Assert-WB08WritePath $receiptPath $plan.installRoot
        if ($Operation -ne 'Inspect') {
            $mutex = [Threading.Mutex]::new($false, ('Global\' + $plan.group))
            try { $held = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $held = $true }
            if (-not $held) { throw 'C03_CONCURRENT_FIREWALL_OPERATION' }
        }
        $provider = @{
            profiles = { Get-NetFirewallProfile -PolicyStore ActiveStore -ErrorAction Stop | ForEach-Object {
                [pscustomobject]@{ Name=[string]$_.Name; Enabled=[string]$_.Enabled; AllowLocalFirewallRules=[string]$_.AllowLocalFirewallRules
                    DefaultOutboundAction=[string]$_.DefaultOutboundAction }
            } }
            read = { param($store, $bound) Read-C03WindowsRules $store $bound }
            load = { if ([IO.File]::Exists($receiptPath)) { Read-WB08Json $receiptPath } }
            save = { param($receipt) Write-WB08NewJson $receiptPath $receipt $plan.installRoot }
            add = { param($row)
                $null = New-NetFirewallRule -PolicyStore PersistentStore -Name $row.name -DisplayName $row.name -Group $row.group `
                    -Description $row.description -Program $row.program -Direction Outbound -Action Block -Enabled True -Profile Any `
                    -Protocol Any -LocalAddress Any -RemoteAddress Any -EdgeTraversalPolicy Block -ErrorAction Stop
            }
            remove = { param($row, $match)
                $null = Remove-NetFirewallRule -InputObject $match.instance -Confirm:$false -ErrorAction Stop
            }
        }
        Invoke-C03FirewallOperation $Operation $plan $provider $report -Commit:$Commit
        $report.exitCode = 0
    } catch {
        if ($null -eq $report) { $report = [ordered]@{ configuration=@{status='UNVERIFIED'}; actualNetwork=@{status='NETWORK_UNVERIFIED'} } }
        $report.error = $_.Exception.Message
        $report.exitCode = 1
    } finally {
        if ($held) { $mutex.ReleaseMutex() }
        if ($null -ne $mutex) { $mutex.Dispose() }
    }
    return $report
}

if ($MyInvocation.InvocationName -ne '.') {
    [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    $result = Invoke-C03WindowsFirewall $Mode $requestedInstallRoot $RunId $ReceiptDirectory -Commit:$Commit
    $result | ConvertTo-Json -Depth 12
    exit $result.exitCode
}
