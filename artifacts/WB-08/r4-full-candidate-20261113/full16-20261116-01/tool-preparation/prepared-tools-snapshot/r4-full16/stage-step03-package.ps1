param([Parameter(Mandatory)][string]$ArchivePath,[Parameter(Mandatory)][string]$ManifestPath,[Parameter(Mandatory)][string]$ExistingInventoryPath,[Parameter(Mandatory)][string]$EvidenceRoot,[string]$BrokerRoot='C:\VMs\WB08-Acceptance-20261113\guest-connection-session-20261113')
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
if($PSVersionTable.PSVersion.Major -lt 7){throw 'R16_HOST_PREPARATION_REQUIRES_POWERSHELL_7'}
$EvidenceRoot=[IO.Path]::GetFullPath($EvidenceRoot)
if(Test-Path -LiteralPath $EvidenceRoot){throw 'R16_STAGE_EVIDENCE_EXISTS_NO_REPLAY'}
[void][IO.Directory]::CreateDirectory($EvidenceRoot)
function Save-New([string]$Name,[string]$Text){$bytes=[Text.UTF8Encoding]::new($false).GetBytes($Text);$stream=[IO.File]::Open((Join-Path $EvidenceRoot $Name),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}}
function Conn([string]$Label,[string]$Action,$Payload){$raw=& (Join-Path $BrokerRoot 'Invoke-GuestConnection.ps1') -Action $Action -PayloadJson ($Payload|ConvertTo-Json -Depth 8 -Compress) -TimeoutSeconds 90;Save-New ('transport-'+$Label+'.json') ($raw -join [Environment]::NewLine);$response=$raw|ConvertFrom-Json;if(!$response.ok -or ($Action -ceq 'run-guest' -and $response.data.exitCode -ne 0)){throw ('R16_TRANSPORT_FAILED '+$Label)};$response}
function Sha([string]$Path){(Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()}
function Quote([string]$s){"'"+$s.Replace("'","''")+"'"}
$ArchivePath=[IO.Path]::GetFullPath($ArchivePath);$ManifestPath=[IO.Path]::GetFullPath($ManifestPath);$ExistingInventoryPath=[IO.Path]::GetFullPath($ExistingInventoryPath)
$extractor=Join-Path $PSScriptRoot 'extract-and-verify-step03.ps1'
$archiveSha=Sha $ArchivePath;$manifestSha=Sha $ManifestPath;$extractorSha=Sha $extractor;$inventorySha=Sha $ExistingInventoryPath
$token=[guid]::NewGuid().ToString('N');$guestBase='C:\Users\Public\Documents\WB08-Acceptance\r16-tools-'+$token
foreach($pair in @(@($ArchivePath,($guestBase+'.zip')),@($extractor,($guestBase+'.ps1')),@($ExistingInventoryPath,($guestBase+'.json')))){$outbox=Join-Path (Join-Path $BrokerRoot 'outbox') ($token+'-'+[IO.Path]::GetFileName($pair[0]));[IO.File]::Copy($pair[0],$outbox,$false);$null=Conn ('stage-'+[IO.Path]::GetExtension($pair[0]).TrimStart('.')) 'stage-file' @{hostPath=$outbox;guestPath=$pair[1]}}
$bootstrap='$ErrorActionPreference=''Stop'';$p='+ (Quote ($guestBase+'.ps1'))+';if((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()-cne'+(Quote $extractorSha)+'){throw ''EXTRACTOR_SHA_DIFFERS''};& ([scriptblock]::Create([IO.File]::ReadAllText($p))) -ArchivePath '+(Quote ($guestBase+'.zip'))+' -ArchiveSha256 '+(Quote $archiveSha)+' -ManifestSha256 '+(Quote $manifestSha)+' -ExistingInventoryPath '+(Quote ($guestBase+'.json'))+' -ExistingInventorySha256 '+(Quote $inventorySha)
$encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($bootstrap));if($encoded.Length -ge 7000){throw 'R16_BOOTSTRAP_TOO_LONG'}
Save-New 'stage-plan.json' (@{run='full16-20261116-01';archivePath=$ArchivePath;archiveSha256=$archiveSha;manifestSha256=$manifestSha;extractorSha256=$extractorSha;existingInventorySha256=$inventorySha;encodedLength=$encoded.Length;businessStarted=$false}|ConvertTo-Json -Depth 6)
$null=Conn 'extract-check' 'run-guest' @{arguments=@('-NoProfile','-NonInteractive','-EncodedCommand',$encoded);wait=$true}
$inbox=Join-Path (Join-Path $BrokerRoot 'inbox') ($token+'-remote-21-dependency-check.json')
$null=Conn 'fetch-check' 'fetch-file' @{guestPath='C:\Users\Public\Documents\WB08-Acceptance\results\full16-20261116-01\remote-21-dependency-check.json';hostPath=$inbox}
[IO.File]::Copy($inbox,(Join-Path $EvidenceRoot 'remote-21-dependency-check.json'),$false)
$report=[IO.File]::ReadAllText($inbox)|ConvertFrom-Json
if($report.status -cne 'REMOTE_21_DEPENDENCIES_PASS' -or $report.run -cne 'full16-20261116-01' -or $report.archiveSha256 -cne $archiveSha -or $report.manifestSha256 -cne $manifestSha -or $report.existingInventorySha256 -cne $inventorySha -or $report.existingPreparationFilesVerified -ne 35 -or @($report.alreadyIdentical21Members).Count -ne 4 -or $report.loadedBusinessScripts -ne 0 -or $report.businessStarted -ne $false -or $report.productStarted -ne $false){throw 'R16_REMOTE_REPORT_BINDING_DIFFERS'}
$report|ConvertTo-Json -Depth 15
