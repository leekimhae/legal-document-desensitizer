$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$Root='C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-seventeenth-network-precheck-20261120-17';$source=Join-Path $Root 'context-source.ps1'
if((Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash.ToLowerInvariant()-cne'ffa36f1e99ad7f6738445582078220d1820bf04ffeb2aace3075e6af9b7492a6'){throw 'P2_SEVENTEENTH_NETWORK_SOURCE_SHA'}
$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($source,[Text.UTF8Encoding]::new($false,$true)),[ref]$t,[ref]$e);if($e.Count){throw 'P2_SEVENTEENTH_NETWORK_PARSE'}
foreach($name in @('Get-P2Sha','Assert-P2Plain','Get-P2FilePin','Write-P2NewJson','Get-P2SafeError','Get-P2Context','Assert-P2OrdinaryContext','Get-P2CandidateSnapshot','Assert-P2CandidateSnapshot')){$f=@($a.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]-and$n.Name-ceq$name},$true));if($f.Count-ne1){throw 'P2_SEVENTEENTH_NETWORK_FUNCTION'};. ([scriptblock]::Create($f[0].Extent.Text))}
function Get-P2SeventeenthFlatEvidencePins { @(foreach($path in @('C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-protection-paths-20261117-01-paths.json','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-protection-paths-20261117-01-collector.ps1','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-protection-paths-20261117-01-probe.ps1','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-protection-paths-20261117-01-manifest.json','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-protection-paths-20261117-01-stage-meta.json','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-protection-paths-20261117-01-measurement.claim.json','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-protection-paths-20261117-01-result.json','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-protection-paths-20261117-01-result-meta.json','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-protection-paths-20261117-01-task.xml','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-protection-paths-20261117-01-cleanup.json')){Get-P2FilePin $path}) }
$r=[ordered]@{kind='WB08_P2_SEVENTEENTH_NETWORK_PREREQUISITE';run='p2-readiness-diag-20261120-17';utc=[DateTime]::UtcNow.ToString('o');status='FAIL';computer=$env:COMPUTERNAME;context=$null;network=@();candidateProcesses=$null;productStarts=0;uiaSamples=0;networkChanged=$false;diagnosticGuestRootExists=$null;outputRootExists=$null;flatEvidenceFiles=$null;error=$null}
try{
 $r.context=Get-P2Context;Assert-P2OrdinaryContext $r.context
 $r.network=@(Get-NetAdapter -ErrorAction Stop|ForEach-Object{[ordered]@{name=$_.Name;status=[string]$_.Status}})
 $ethernet=@($r.network|Where-Object {$_.name -ceq 'Ethernet0'})
 if($ethernet.Count-ne1-or$ethernet[0].status-cne'Disconnected'-or@($r.network|Where-Object {$_.status -cne 'Disconnected'}).Count){throw 'P2_SEVENTEENTH_NETWORK_NOT_DISCONNECTED'}
 $snapshot=Get-P2CandidateSnapshot 'C:\PaddleCandidate-05\CaseRedactor-Paddle';Assert-P2CandidateSnapshot $snapshot;$r.candidateProcesses=$snapshot.remaining
 if($r.candidateProcesses.Count){throw 'P2_SEVENTEENTH_EXISTING_PRODUCT'}
 $r.diagnosticGuestRootExists=[bool](Test-Path -LiteralPath 'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261120-17')
 $r.outputRootExists=[bool](Test-Path -LiteralPath 'C:\Users\小李\Desktop\WB08只读诊断-P2-20261120-17')
 if($r.diagnosticGuestRootExists-or$r.outputRootExists){throw 'P2_SEVENTEENTH_ROOT_COLLISION'}
 $r.flatEvidenceFiles=@(Get-P2SeventeenthFlatEvidencePins)
 $r.status='P2_SEVENTEENTH_OFFLINE_CONTEXT_PASS'
}catch{$r.error=Get-P2SafeError $_ 'NETWORK_PREREQUISITE'}
if($null-ne$r.context){$r.context.Remove('commandLine')}
Write-P2NewJson (Join-Path $Root 'network-result.json') $r
