$ErrorActionPreference='Stop'
$repo=Get-Location
$artifact=Join-Path $repo 'artifacts/WB-08/r4-full-candidate-20261113/full13-20261115-01/tool-preparation'
$brokerRoot='C:\VMs\WB08-Acceptance-20261113\guest-connection-r4-12-20261115'
$common=Join-Path $brokerRoot 'Common.ps1'
# Definitions only: this file has no top-level transport, credential or VM calls.
. $common
$source=Join-Path $repo '.task-work/r4-full13/stage-step03-package.ps1'
$tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($source),[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'STAGE_SYNTAX'}
$token='aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';$ArchivePath=Join-Path $artifact 'R13-step03-tools-01.zip';$ExistingInventoryPath=Join-Path $artifact 'existing-preparation-inventory.json';$extractor=Join-Path $repo '.task-work/r4-full13/extract-and-verify-step03.ps1'
function Eval-Assignment([string]$Name){$node=$ast.Find({param($n)$n -is [Management.Automation.Language.AssignmentStatementAst] -and $n.Left.Extent.Text -ceq ('$'+$Name)},$true);if(!$node){throw ('ASSIGNMENT_NOT_FOUND '+$Name)};& ([scriptblock]::Create($node.Right.Extent.Text))}
$guestBase=Eval-Assignment 'guestBase'
$foreach=$ast.Find({param($n)$n -is [Management.Automation.Language.ForEachStatementAst] -and $n.Variable.VariablePath.UserPath -ceq 'pair'},$true)
if(!$foreach){throw 'REAL_STAGE_PAIR_EXPRESSION_REQUIRED'}
$pairs=& ([scriptblock]::Create($foreach.Condition.Extent.Text))
$paths=@();foreach($pair in $pairs){
 if($pair.Count -ne 2 -or [IO.Path]::GetExtension($pair[0]) -cne [IO.Path]::GetExtension($pair[1])){throw 'ACTUAL_STAGE_PAIR_MUST_HAVE_TWO_ITEMS_AND_MATCHING_EXTENSION'}
 $outbox=Join-Path (Join-Path $brokerRoot 'outbox') ($token+'-'+[IO.Path]::GetFileName($pair[0]))
 $hostCanonical=Assert-HostPath $outbox (Join-Path $brokerRoot 'outbox');$guest=Assert-GuestPath $pair[1]
 $paths+=@{action='stage-file';host=$hostCanonical;guest=$guest}
}
if(@($paths.guest|Select-Object -Unique).Count -ne 3){throw 'THREE_DISTINCT_STAGE_TARGETS_REQUIRED'}
$inbox=Join-Path (Join-Path $brokerRoot 'inbox') ($token+'-remote-21-dependency-check.json')
$paths+=@{action='fetch-file';host=(Assert-HostPath $inbox (Join-Path $brokerRoot 'inbox'));guest=(Assert-GuestPath 'C:\Users\Public\Documents\WB08-Acceptance\results\full13-20261115-01\remote-21-dependency-check.json')}
function Quote([string]$s){"'"+$s.Replace("'","''")+"'"}
$archiveSha=(Get-FileHash -LiteralPath $ArchivePath -Algorithm SHA256).Hash.ToLowerInvariant();$extractorSha=(Get-FileHash -LiteralPath $extractor -Algorithm SHA256).Hash.ToLowerInvariant();$inventorySha=(Get-FileHash -LiteralPath $ExistingInventoryPath -Algorithm SHA256).Hash.ToLowerInvariant();$manifestSha=(Get-FileHash -LiteralPath (Join-Path $artifact 'step03-transfer/manifest.json') -Algorithm SHA256).Hash.ToLowerInvariant()
$bootstrap=Eval-Assignment 'bootstrap';$encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($bootstrap));if($encoded.Length -ge 7000){throw 'ACTUAL_STAGE_BOOTSTRAP_TOO_LONG'}
$oldPath='C:\Users\Public\Documents\r13-tools-'+$token+'.zip';$oldRejected=$false
try{$null=Assert-GuestPath $oldPath}catch{if($_.Exception.Message -ceq 'PATH_OUTSIDE_ALLOWED_ROOT'){$oldRejected=$true}else{throw}}
if(!$oldRejected){throw 'OLD_UNCONTAINED_PATH_WAS_ACCEPTED'}
$report=@{status='PASS';commonSha256=(Get-FileHash -LiteralPath $common -Algorithm SHA256).Hash.ToLowerInvariant();sourceSha256=(Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash.ToLowerInvariant();oldPathRejected=$oldRejected;paths=$paths;encodedLength=$encoded.Length;brokerCalls=0;vmCalls=0;businessCalls=0;productStarted=$false}
$destination=Join-Path $artifact 'transport-contract-green.json';[IO.File]::WriteAllText($destination,($report|ConvertTo-Json -Depth 8),[Text.UTF8Encoding]::new($false));$report|ConvertTo-Json -Depth 8
