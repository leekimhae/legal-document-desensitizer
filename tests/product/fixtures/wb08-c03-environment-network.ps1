param([string]$Scenario)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path
. (Join-Path $repo 'tools/wb08/c03/env-inventory.ps1')
. (Join-Path $repo 'tools/wb08/c03/app-network.ps1')

function Require($Value, [string]$Message) { if (-not $Value) { throw $Message } }
function Reject([scriptblock]$Body, [string]$Pattern) {
    try { $null = & $Body } catch { Require ($_.Exception.Message -match $Pattern) "Expected $Pattern. Got $($_.Exception.Message)"; return }
    throw "Expected $Pattern"
}

$root = Join-Path ([IO.Path]::GetTempPath()) ('wb08-c03-test-' + [Guid]::NewGuid().ToString('N'))
$install = Join-Path $root 'install'
$han = [string][char]0x6848 + [char]0x4EF6
$run = Join-Path (Join-Path $root $han) 'run'
$case = Join-Path $run 'case'
$id = [Guid]'efa35d47-9d4d-41f0-8b63-50110749bbd6'
$old = @{ local = (Join-Path $root 'old-local'); roaming = (Join-Path $root 'old-roaming'); temp = (Join-Path $root 'old-temp') }
[void][IO.Directory]::CreateDirectory($install)
[void][IO.Directory]::CreateDirectory((Split-Path -Parent $run))
try {
    if ($Scenario -eq 'identity') {
        $paths = Get-C03EnvironmentPaths $install $run $case $old
        Require ($paths.caseRoot -eq $case -and $paths.fresh -and $paths.profile -eq (Join-Path $run 'profile')) 'case/profile binding'
        Reject { Get-C03EnvironmentPaths $install $run (Join-Path $root 'case') $old } 'CASE_ROOT'
        Reject { Get-C03EnvironmentPaths $install (Join-Path $root 'ascii-run') (Join-Path $root 'ascii-run/case') $old } 'CHINESE_CASE'
        Reject { Get-C03EnvironmentPaths (Split-Path -Parent $run) $run $case $old } 'ASCII_INSTALL'
        Reject { Get-C03EnvironmentPaths $install $run $case @{local=$run;roaming=$old.roaming;temp=$old.temp} } 'OLD_PATH_OVERLAP'
        [void][IO.Directory]::CreateDirectory($run)
        Require (-not (Get-C03EnvironmentPaths $install $run $case $old).fresh) 'existing run is not fresh'
    } elseif ($Scenario -eq 'inventory') {
        $result = Get-C03DevelopmentInventory @('C:\Windows', 'https://token.example/private?key=xyz') `
            @([pscustomobject]@{ name='Node.js'; version='24.0' }, [pscustomobject]@{ name='Microsoft Visual C++ Redistributable'; version='14.0' }) `
            { param($name) if ($name -eq 'git.exe') { 'C:\Tools\Git\cmd\git.exe' } }
        Require ($result.status -eq 'DEVELOPMENT_DEPENDENCIES_OBSERVED' -and $result.systemRuntimes.Count -eq 1) 'dev/runtime separation'
        Require ($result.installed.Count -eq 1 -and $result.commands.Count -eq 1) 'bounded os inventory'
        Require (($result | ConvertTo-Json -Depth 6) -notmatch 'token.example|key=xyz') 'redact non-path entries'
        $empty = Get-C03DevelopmentInventory @() @() { }
        Require ($empty.status -eq 'NONE_OBSERVED_IN_SCOPE' -and $empty.checkedCommands.Count -gt 5) 'bounded negative result'
        $alias = Get-C03DevelopmentInventory @() @() { param($name) if ($name -eq 'python.exe') { 'C:\Users\T\AppData\Local\Microsoft\WindowsApps\python.exe' } }
        Require ($alias.status -eq 'NONE_OBSERVED_IN_SCOPE' -and $alias.commands[0].kind -eq 'APP_EXECUTION_ALIAS') 'python alias alone is not installed Python'
        $dotnet = Get-C03DevelopmentInventory @() @() { param($name) if ($name -eq 'dotnet.exe') { 'C:\Program Files\dotnet\dotnet.exe' } }
        Require ($dotnet.status -eq 'NONE_OBSERVED_IN_SCOPE' -and $dotnet.commands[0].kind -eq 'DOTNET_HOST_SDK_UNVERIFIED') '.NET runtime host alone is not SDK'
        Require ((Get-C03DevelopmentInventory @() @() { } -RegistryIncomplete).status -eq 'INVENTORY_INCOMPLETE') 'missing inventory sources'
    } else {
        $spec = @(Get-C03NetworkProgramPaths)
        foreach ($relative in $spec) {
            $file = Join-Path $install $relative
            [void][IO.Directory]::CreateDirectory((Split-Path -Parent $file))
            [IO.File]::WriteAllText($file, $relative)
        }
        $manifest = Join-Path $install (Get-C03ManifestName)
        $entries = @($spec | ForEach-Object {
            $file = Join-Path $install $_
            @{ path=$_; bytes=(Get-Item -LiteralPath $file).Length; sha256=(Get-WB08Digest ([IO.File]::ReadAllBytes($file))) }
        })
        [IO.File]::WriteAllText($manifest, (@{ entries=$entries } | ConvertTo-Json -Depth 4))
        $sha = Get-WB08Digest ([IO.File]::ReadAllBytes($manifest))
        $plan = New-C03FirewallPlan $install $id $sha
        Require ($plan.specs.Count -eq 7 -and $plan.group -eq 'WB08-C03-C09-efa35d479d4d41f08b6350110749bbd6') 'seven names, new group'
        if ($Scenario -eq 'plan') {
            Reject { New-C03FirewallPlan $install $id ('f' * 64) } 'MANIFEST_HASH'
            foreach ($item in $plan.specs) {
                $before = [IO.File]::ReadAllBytes($item.program)
                $changed = $before.Clone(); $changed[0] = $changed[0] -bxor 1
                [IO.File]::WriteAllBytes($item.program, $changed)
                Reject { New-C03FirewallPlan $install $id $sha } 'PROGRAM_HASH'
                [IO.File]::WriteAllBytes($item.program, $before)
            }
            [IO.File]::AppendAllText($plan.specs[6].program, '!')
            Reject { New-C03FirewallPlan $install $id $sha } 'PROGRAM_LENGTH'
        } elseif ($Scenario -eq 'adapter') {
            $first = $plan.specs[0] | Select-Object *, @{Name='description';Expression={'owned'}}
            $raw = New-C03ExpectedRule $first
            $raw | Add-Member NoteProperty EnforcementStatus 'Full'
            $raw.Platform = @()
            $raw.Filters.application.PSObject.Properties.Remove('PolicyAppId')
            $raw.Filters.port.Protocol = 'Any'
            $adapter = @{ raw=$raw; filters=$raw.Filters; activeRequested=$false }
            function Get-NetFirewallRule($PolicyStore, $TracePolicyStore, $ErrorAction) {
                Require ($PolicyStore -eq 'ActiveStore' -and $TracePolicyStore -and $ErrorAction -eq 'Stop') 'active source query'
                $adapter.activeRequested = $true
                [pscustomobject]@{ Name='WB08-APP-NETWORK-20261112-R2-01'; Group='WB08-APP-NETWORK-20261112-R2' }
                $adapter.raw
            }
            function Get-WB08FwSnapshot($Rule) {
                Require ($Rule.Name -eq $first.name) 'specific group projection only'
                return @{ filters=$adapter.filters }
            }
            $result = @(Read-C03WindowsRules ActiveStore $plan)
            Require ($result.Count -eq 1 -and $adapter.activeRequested) 'single owned rule'
            Require ($result[0].Filters.Count -eq 7 -and $result[0].instance.Name -eq $first.name) 'seven normalized filters and exact identity'
            $expected = New-C03ExpectedRule $first
            Assert-C03RuleValues $expected $result[0] 'adapter'
            foreach ($kind in $expected.Filters.Keys) { Assert-C03RuleValues $expected.Filters[$kind] $result[0].Filters[$kind] $kind }
            $adapter.filters.address = @($raw.Filters.address, $raw.Filters.address)
            Reject { Read-C03WindowsRules ActiveStore $plan } 'FILTER_CARDINALITY'
        } else {
            # No NetSecurity provider or system calls in these scenarios.
            $testState = @{ PersistentStore=@{}; ActiveStore=@{}; writes=0; receipt=$null; failAt=0; publicEnabled='True' }
            $provider = @{
                read = { param($store, $plan) @($testState[$store].Values | Where-Object { $_.Group -eq $plan.group -or $_.Name -in $plan.specs.name }) }
                profiles = { @('Domain','Private','Public') | ForEach-Object {
                    [pscustomobject]@{ Name=$_; Enabled=$(if ($_ -eq 'Public') { $testState.publicEnabled } else { 'True' })
                        AllowLocalFirewallRules='True'; DefaultOutboundAction='Allow' }
                } }
                add = { param($row)
                    if ($testState.failAt -eq $testState.writes + 1) { throw 'INJECTED_ADD_FAILURE' }
                    foreach ($store in 'PersistentStore','ActiveStore') {
                        $testState[$store][$row.name] = New-C03ExpectedRule $row
                    }
                    $testState.writes++
                }
                remove = { param($row, $match)
                    foreach ($store in 'PersistentStore','ActiveStore') { $testState[$store].Remove($row.name) }
                    $testState.writes++
                }
                save = { param($receipt) Require ($null -eq $testState.receipt) 'receipt overwrite'; $testState.receipt=$receipt }
                load = { $testState.receipt }
            }
            $report = New-C03FirewallReport $plan
            if ($Scenario -eq 'apply') {
                Invoke-C03FirewallOperation Inspect $plan $provider $report
                Require ($testState.writes -eq 0 -and $report.configuration.status -eq 'RULES_ABSENT') 'default read only'
                Reject { Invoke-C03FirewallOperation Apply $plan $provider (New-C03FirewallReport $plan) } 'COMMIT_REQUIRED'
                $testState.publicEnabled = 'False'
                Reject { Invoke-C03FirewallOperation Apply $plan $provider (New-C03FirewallReport $plan) -Commit } 'PROFILE_UNAVAILABLE'
                Require ($testState.writes -eq 0 -and $null -eq $testState.receipt) 'disabled profile stops before writes'
                $testState.publicEnabled = 'True'
                $name = $plan.specs[6].name
                $testState.PersistentStore[$name] = [pscustomobject]@{ Name=$name; Group='other-group' }
                Reject { Invoke-C03FirewallOperation Apply $plan $provider (New-C03FirewallReport $plan) -Commit } 'RULE_NAME_COLLISION'
                Require ($testState.writes -eq 0 -and $null -eq $testState.receipt) 'preexisting exact name cannot be claimed'
                $testState.PersistentStore.Remove($name)
                $testState.failAt = 4
                Reject { Invoke-C03FirewallOperation Apply $plan $provider (New-C03FirewallReport $plan) -Commit } 'INJECTED_ADD_FAILURE'
                Require ($testState.writes -eq 3 -and $null -ne $testState.receipt) 'partial apply retains ownership'
                Invoke-C03FirewallOperation Restore $plan $provider (New-C03FirewallReport $plan) -Commit
                Require ($testState.writes -eq 6 -and $testState.PersistentStore.Count -eq 0) 'precise partial restore'
            } else {
                Invoke-C03FirewallOperation Apply $plan $provider $report -Commit
                Require ($testState.writes -eq 7 -and $report.configuration.status -eq 'MATCHED_BOTH_STORES') 'apply verified'
                $name = $plan.specs[6].name
                if ($Scenario -eq 'readback') {
                    foreach ($store in 'PersistentStore','ActiveStore') {
                        $prior = $testState[$store][$name]
                        $testState[$store].Remove($name)
                        Reject { Invoke-C03FirewallOperation Inspect $plan $provider (New-C03FirewallReport $plan) } 'MISSING|STORE_MISMATCH'
                        $testState[$store][$name] = $prior
                        $prior.Filters.address.RemoteAddress = @('192.0.2.1')
                        Reject { Invoke-C03FirewallOperation Inspect $plan $provider (New-C03FirewallReport $plan) } 'FIELD_DRIFT'
                        $prior.Filters.address.RemoteAddress = @('Any')
                    }
                    $active = $testState.ActiveStore[$name]
                    $persistent = $testState.PersistentStore[$name]
                    $testState.ActiveStore.Remove($name)
                    $testState.PersistentStore.Remove($name)
                    Reject { Invoke-C03FirewallOperation Inspect $plan $provider (New-C03FirewallReport $plan) } 'REQUIRED_RULE_MISSING'
                    $testState.ActiveStore[$name] = $active
                    $testState.PersistentStore[$name] = $persistent
                    $active.PolicyStoreSourceType = 'GroupPolicy'
                    Reject { Invoke-C03FirewallOperation Inspect $plan $provider (New-C03FirewallReport $plan) } 'FIELD_DRIFT'
                    $active.PolicyStoreSourceType = 'Local'
                    $active | Add-Member NoteProperty enforcement 'DisabledObject'
                    Reject { Invoke-C03FirewallOperation Inspect $plan $provider (New-C03FirewallReport $plan) } 'ACTIVE_ENFORCEMENT'
                } elseif ($Scenario -eq 'restore') {
                    $oldName = 'WB08-APP-NETWORK-20261112-R2-01'
                    $oldRule = [pscustomobject]@{ Name=$oldName; Group='WB08-APP-NETWORK-20261112-R2' }
                    foreach ($store in 'PersistentStore','ActiveStore') { $testState[$store][$oldName] = $oldRule }
                    foreach ($store in 'PersistentStore','ActiveStore') {
                        $rule = $testState[$store][$name]
                        $prior = $rule.Filters.application.Program
                        $rule.Filters.application.Program = 'C:\Other\app.exe'
                        Reject { Invoke-C03FirewallOperation Restore $plan $provider (New-C03FirewallReport $plan) -Commit } 'FIELD_DRIFT'
                        Require ($testState.writes -eq 7) 'last-row drift prevents all deletions'
                        $rule.Filters.application.Program = $prior
                    }
                    $receipt = $testState.receipt
                    $testState.receipt = $null
                    Reject { Invoke-C03FirewallOperation Restore $plan $provider (New-C03FirewallReport $plan) -Commit } 'RECEIPT_REQUIRED'
                    Require ($testState.writes -eq 7) 'no restore without receipt'
                    $testState.receipt = $receipt
                    Invoke-C03FirewallOperation Restore $plan $provider (New-C03FirewallReport $plan) -Commit
                    Require ($testState.writes -eq 14 -and $testState.ActiveStore.Count -eq 1 -and
                        $testState.PersistentStore.Count -eq 1 -and $testState.ActiveStore.ContainsKey($oldName) -and
                        $testState.PersistentStore.ContainsKey($oldName)) 'seven exact removals and old rule untouched'
                } else {
                    Require ($report.actualNetwork.status -eq 'NETWORK_UNVERIFIED') 'rules are not network evidence'
                    Require ($report.actualNetwork.programs.Count -eq 7) 'one runtime row per exact path'
                    foreach ($evidence in $report.actualNetwork.programs) {
                        Require ($null -eq $evidence.endpoint -and $null -eq $evidence.observedAtUtc -and $null -eq $evidence.rawError -and $null -eq $evidence.wfpEvent) 'no invented denial'
                    }
                    Require (@($report.actualNetwork.programs | Where-Object boundary -eq 'NATIVE_NO_DIRECT_SEND_TESTED').Count -eq 4) 'four native boundaries'
                }
            }
        }
    }
    Write-Output "C03-PASS $Scenario"
} finally {
    $full = [IO.Path]::GetFullPath($root)
    if ((Split-Path -Parent $full) -ne [IO.Path]::GetTempPath().TrimEnd('\') -or (Split-Path -Leaf $full) -notmatch '^wb08-c03-test-[a-f0-9]{32}$') { throw 'TEST_CLEANUP_SCOPE' }
    Remove-Item -LiteralPath $full -Force -Recurse
}
