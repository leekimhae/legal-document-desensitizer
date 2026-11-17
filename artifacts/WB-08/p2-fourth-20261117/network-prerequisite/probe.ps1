$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$Root='C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-fourth-network-precheck-20261117-04';$source=Join-Path $Root 'context-source.ps1'
if((Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash.ToLowerInvariant()-cne'cd4cd81819d4b701e7f1a6f21e97f8389707e734cdad2402e90c09aeab1385f6'){throw 'P2_FOURTH_NETWORK_SOURCE_SHA'}
$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($source,[Text.UTF8Encoding]::new($false,$true)),[ref]$t,[ref]$e);if($e.Count){throw 'P2_FOURTH_NETWORK_PARSE'}
foreach($name in @('Assert-P2Plain','Write-P2NewJson','Get-P2SafeError','Get-P2Context','Assert-P2OrdinaryContext','Get-P2CandidateSnapshot','Assert-P2CandidateSnapshot')){$f=@($a.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]-and$n.Name-ceq$name},$true));if($f.Count-ne1){throw 'P2_FOURTH_NETWORK_FUNCTION'};. ([scriptblock]::Create($f[0].Extent.Text))}
$r=[ordered]@{kind='WB08_P2_FOURTH_NETWORK_PREREQUISITE';run='p2-readiness-diag-20261117-04';utc=[DateTime]::UtcNow.ToString('o');status='FAIL';computer=$env:COMPUTERNAME;context=$null;network=@();candidateProcesses=$null;productStarts=0;uiaSamples=0;networkChanged=$false;diagnosticGuestRootExists=$null;outputRootExists=$null;error=$null}
try{
 $r.context=Get-P2Context;Assert-P2OrdinaryContext $r.context
 $r.network=@(Get-NetAdapter -ErrorAction Stop|ForEach-Object{[ordered]@{name=$_.Name;status=[string]$_.Status}})
 $ethernet=@($r.network|Where-Object {$_.name -ceq 'Ethernet0'})
 if($ethernet.Count-ne1-or$ethernet[0].status-cne'Disconnected'-or@($r.network|Where-Object {$_.status -cne 'Disconnected'}).Count){throw 'P2_FOURTH_NETWORK_NOT_DISCONNECTED'}
 $snapshot=Get-P2CandidateSnapshot 'C:\PaddleCandidate-05\CaseRedactor-Paddle';Assert-P2CandidateSnapshot $snapshot;$r.candidateProcesses=$snapshot.remaining
 if($r.candidateProcesses.Count){throw 'P2_FOURTH_EXISTING_PRODUCT'}
 $r.diagnosticGuestRootExists=[bool](Test-Path -LiteralPath 'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-04')
 $r.outputRootExists=[bool](Test-Path -LiteralPath 'C:\Users\小李\Desktop\WB08只读诊断-P2-20261117-04')
 if($r.diagnosticGuestRootExists-or$r.outputRootExists){throw 'P2_FOURTH_ROOT_COLLISION'}
 $r.status='P2_FOURTH_OFFLINE_CONTEXT_PASS'
}catch{$r.error=Get-P2SafeError $_ 'NETWORK_PREREQUISITE'}
Write-P2NewJson (Join-Path $Root 'network-result.json') $r
