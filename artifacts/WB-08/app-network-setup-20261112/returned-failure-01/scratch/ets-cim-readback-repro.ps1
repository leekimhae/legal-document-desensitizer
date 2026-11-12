param([Parameter(Mandatory=$true)][string]$SourcePath,[Parameter(Mandatory=$true)][string]$OutputPath)
$ErrorActionPreference='Stop'
. $SourcePath

# Memory-only CIM instances: no New/Get-CimInstance, NetSecurity import,
# firewall provider, product executable or model is invoked.
$group='WB08-APP-NETWORK-20261112-R2'
$rule=[Microsoft.Management.Infrastructure.CimInstance]::new('MSFT_NetFirewallRule','root/standardcimv2')
$native=[ordered]@{InstanceID=$group+'-01';RuleGroup=$group;Profiles=[uint16]0;Enabled='True';Direction='Outbound';Action='Block'}
foreach($key in $native.Keys){
 $rule.CimInstanceProperties.Add([Microsoft.Management.Infrastructure.CimProperty]::Create($key,$native[$key],[Microsoft.Management.Infrastructure.CimFlags]::None))
}
# Same Name/Group alias shape as the installed NetSecurity.types.ps1xml.
$rule|Add-Member -MemberType AliasProperty -Name Name -Value InstanceID
$rule|Add-Member -MemberType AliasProperty -Name Group -Value RuleGroup
$rule|Add-Member -MemberType ScriptProperty -Name Profile -Value {'Any'}
$script:MemoryRule=$rule
function Get-NetFirewallRule {param($PolicyStore,$ErrorAction) $script:MemoryRule}
function New-NetFirewallRule {throw 'REAL_FIREWALL_MUTATION_FORBIDDEN'}
function Remove-NetFirewallRule {throw 'REAL_FIREWALL_MUTATION_FORBIDDEN'}

$matches=@(Get-WB08FwRules 'PersistentStore'|Where-Object{[string]$_.Name -ceq ($group+'-01')})
$program=[IO.Path]::Combine([IO.Path]::GetDirectoryName($OutputPath),'inert-not-created.exe')
$filters=[ordered]@{application=@([pscustomobject]@{Program=$program;Package='Any'})}
foreach($kind in @('address','port','service','interface','interfaceType','security')){$filters[$kind]=@([pscustomobject]@{Synthetic='Any'})}
$snapshot=ConvertTo-WB08SemanticValue ([ordered]@{rule=$matches[0];filters=$filters})
$repro=[ordered]@{
 engine=$PSVersionTable.PSVersion.ToString()
 scope='memory-only-CIM-and-ETS-no-firewall-provider'
 defaultAdapterMatchCount=$matches.Count
 matchedType=$matches[0].GetType().FullName
 aliasName=[string]$rule.Name
 aliasGroup=[string]$rule.Group
 aliasProfile=[string]$rule.Profile
 nativePropertyNames=@($rule.CimInstanceProperties|ForEach-Object{$_.Name})
 nativePropertyElementTypes=@($rule.CimInstanceProperties|ForEach-Object{$_.GetType().FullName}|Sort-Object -Unique)
 etsPropertyNames=@($rule.PSObject.Properties|ForEach-Object{$_.Name})
 serializedRuleKeys=@($snapshot.rule.Keys)
 nameRetained=$snapshot.rule.Contains('Name')
 groupRetained=$snapshot.rule.Contains('Group')
 profileRetained=$snapshot.rule.Contains('Profile')
 assertScopeSucceeded=$false
 error=$null
}
try {
 Assert-WB08RuleScope $snapshot ([pscustomobject]@{name=$group+'-01';program=$program}) ([pscustomobject]@{groupPrefix=$group})
 $repro.assertScopeSucceeded=$true
}catch{
 $repro.error=[ordered]@{message=$_.Exception.Message;id=$_.FullyQualifiedErrorId;scriptStackTrace=$_.ScriptStackTrace;position=$_.InvocationInfo.PositionMessage}
}
[IO.File]::WriteAllText($OutputPath,($repro|ConvertTo-Json -Depth 12),[Text.UTF8Encoding]::new($false))
if($repro.assertScopeSucceeded){exit 1}
if($repro.error.message -notmatch 'Name'){exit 2}
exit 0
