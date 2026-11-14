$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$runId='99e2d073-9370-4245-af5c-8feee74edd42'
$guestBase='C:\Users\Public\Documents\WB08-Acceptance'
$staging=Join-Path $guestBase ('tools\business-prep-'+$runId)
$target=Join-Path $guestBase ('tools\business-r4\'+$runId)
$reportPath=Join-Path $guestBase ('results\entrypoint-ready-'+$runId+'.json')
function Sha([byte[]]$bytes){$h=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($h.ComputeHash($bytes))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}}
function Plain([string]$p){
  for($q=$p;$q;$q=[IO.Path]::GetDirectoryName($q)){
    if(Test-Path -LiteralPath $q){if(((Get-Item -LiteralPath $q -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'REPARSE_PATH'}}
  }
}
if($env:COMPUTERNAME -cne 'DESKTOP-NTBK127'){throw 'MACHINE'}
Plain $staging;Plain $target;Plain $reportPath
if((Test-Path -LiteralPath $target) -or (Test-Path -LiteralPath $reportPath)){throw 'NEW_TARGET_REQUIRED'}
$packetBytes=[IO.File]::ReadAllBytes((Join-Path $staging 'entrypoint-packet.json'))
if((Sha $packetBytes)-cne 'dddba60688df04c665d56c0bb0625be5298747fd43db2eb0f200c5d2c886b4e0'){throw 'PACKET_SHA'}
$packet=[Text.Encoding]::UTF8.GetString($packetBytes)|ConvertFrom-Json
if($packet.runId -cne $runId -or $packet.entries.Count -ne 11 -or $packet.zip.sha256 -cne '19d29cba89a86b9904e6c014cfa93d0b079b432c0f0c0cc6985ce62ee4c82fbb'){throw 'PACKET_BINDING'}
$zipPath=Join-Path $staging 'business-entrypoint.zip'
if((Sha ([IO.File]::ReadAllBytes($zipPath))) -cne $packet.zip.sha256){throw 'ZIP_SHA'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=[IO.Compression.ZipFile]::OpenRead($zipPath)
$members=@{}
try{
  if($zip.Entries.Count -ne 11){throw 'ZIP_COUNT'}
  foreach($e in $zip.Entries){
    if($members.ContainsKey($e.FullName) -or $e.FullName -match '(^/|\\|(^|/)\.\.(/|$)|:)'){throw 'ZIP_PATH'}
    $rows=@($packet.entries|Where-Object {$_.path -ceq $e.FullName})
    if($rows.Count -ne 1 -or $e.Length -ne $rows[0].bytes){throw 'ZIP_ENTRY'}
    $stream=$e.Open();$memory=[IO.MemoryStream]::new()
    try{$stream.CopyTo($memory);$b=$memory.ToArray()}finally{$stream.Dispose();$memory.Dispose()}
    if((Sha $b)-cne $rows[0].sha256){throw 'ZIP_MEMBER_SHA'}
    $members[$e.FullName]=$b
  }
}finally{$zip.Dispose()}
[IO.Directory]::CreateDirectory($target)|Out-Null
foreach($name in $members.Keys){
  $p=Join-Path $target $name.Replace('/','\')
  if(-not ([IO.Path]::GetFullPath($p)).StartsWith($target+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'TARGET_ESCAPE'}
  [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($p))|Out-Null
  $f=[IO.File]::Open($p,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try{$f.Write($members[$name],0,$members[$name].Length);$f.Flush($true)}finally{$f.Dispose()}
}
$entries=@(foreach($row in $packet.entries){
  $b=[IO.File]::ReadAllBytes((Join-Path $target $row.path.Replace('/','\')))
  if((Sha $b)-cne $row.sha256 -or $b.Length -ne $row.bytes){throw 'DEPLOYED_SHA'}
  [ordered]@{path=$row.path;bytes=$b.Length;sha256=(Sha $b)}
})
$source=Join-Path $target 'tools\wb08\vm-full-batch'
$wrapper=Join-Path $source 'run-limited-gui.ps1'
if((Sha ([IO.File]::ReadAllBytes($wrapper)))-cne $packet.wrapperSha256){throw 'WRAPPER_SHA'}
# Dot-source only: the wrapper's guarded CLI footer is not executed.
. ([scriptblock]::Create([IO.File]::ReadAllText($wrapper)))
$r=Join-Path $target 'run-manifest.json';$l=Join-Path $target 'launch-manifest.json'
$plan=New-BusinessPlan -RunBytes ([IO.File]::ReadAllBytes($r)) -RunManifestPath $r -RunManifestSha256 $packet.runManifestSha256 -LaunchBytes ([IO.File]::ReadAllBytes($l)) -LaunchManifestPath $l -LaunchManifestSha256 $packet.launchManifestSha256 -ScriptRoot $source
Assert-BusinessSources $plan
$command=Get-BusinessTaskActionArguments $plan
if(@($plan.files.PSObject.Properties).Count -ne 8){throw 'SOURCE_COUNT'}
$manifest=Get-Content -LiteralPath $r -Raw -Encoding UTF8|ConvertFrom-Json
$prerequisites=@(foreach($prop in $manifest.prerequisites.PSObject.Properties){
  Plain $prop.Value.path
  $digest=Sha ([IO.File]::ReadAllBytes($prop.Value.path))
  if($digest -cne $prop.Value.sha256){throw 'PREREQUISITE_DRIFT'}
  [ordered]@{name=$prop.Name;sha256=$digest}
})
$bundle='C:\WB08独立验收-R4-20261113\WB08终测-20261112'
$inputChecks=@(foreach($inputRow in $manifest.inputs){
  $path=Join-Path $bundle $inputRow.relativePath.Replace('/','\');Plain $path
  $b=[IO.File]::ReadAllBytes($path)
  if($b.Length -ne $inputRow.bytes -or (Sha $b)-cne $inputRow.sha256){throw 'INPUT_DRIFT'}
  [ordered]@{relativePath=$inputRow.relativePath;bytes=$b.Length;sha256=(Sha $b)}
})
$workspace='C:\Users\小李\AppData\Local\CaseRedactor\workspaces';Plain $workspace
$workspaceEntries=@(if(Test-Path -LiteralPath $workspace){
  foreach($i in Get-ChildItem -LiteralPath $workspace -Force){
    $reparse=($i.Attributes -band [IO.FileAttributes]::ReparsePoint)-ne 0
    $children=$null
    if($i.PSIsContainer -and -not $reparse){$children=@(Get-ChildItem -LiteralPath $i.FullName -Force).Count}
    [ordered]@{name=$i.Name;directory=[bool]$i.PSIsContainer;reparse=$reparse;immediateChildren=$children}
  }
})
$taskAbsent=@(Get-ScheduledTask|Where-Object {$_.TaskName -ceq $plan.taskName}).Count -eq 0
$once=Join-Path $guestBase 'results\vm-full-batch-20261113.once.json.attempt-02'
$claimAbsent=-not (Test-Path -LiteralPath $plan.claimPath)
$hostReceiptAbsent=-not (Test-Path -LiteralPath $plan.hostBudgetReceiptPath)
$guestBudgetAbsent=(-not (Test-Path -LiteralPath $once)) -and (-not (Test-Path -LiteralPath ($once+'.negative')))
if(-not $taskAbsent -or -not $claimAbsent -or -not $hostReceiptAbsent -or -not $guestBudgetAbsent){throw 'UNEXPECTED_EXECUTION_STATE'}
$report=[ordered]@{schemaVersion=1;status='ENTRYPOINT_DEPLOYED_PLAN_VERIFIED_PENDING_HOST_CONSUMPTION';machine=$env:COMPUTERNAME;runId=$runId;utc=[DateTime]::UtcNow.ToString('o');runManifestSha256=$packet.runManifestSha256;launchManifestSha256=$packet.launchManifestSha256;wrapperSha256=$packet.wrapperSha256;entries=$entries;prerequisites=$prerequisites;inputs=$inputChecks;sourceCount=@($plan.files.PSObject.Properties).Count;taskCommandCharacters=($plan.powershell.Length+$command.Length+3);argumentCharacters=$command.Length;workspaceEntries=$workspaceEntries;taskAbsent=$taskAbsent;claimAbsent=$claimAbsent;hostReceiptAbsent=$hostReceiptAbsent;guestBudgetAbsent=$guestBudgetAbsent;schedulerInvoked=$false;businessStarted=$false;ocr=$false;budgetConsumed=$false;executionReady=$false}
$bytes=[Text.UTF8Encoding]::new($false).GetBytes(($report|ConvertTo-Json -Depth 12))
$f=[IO.File]::Open($reportPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
try{$f.Write($bytes,0,$bytes.Length);$f.Flush($true)}finally{$f.Dispose()}
[ordered]@{status=$report.status;runId=$runId;reportPath=$reportPath;reportSha256=(Sha $bytes)}|ConvertTo-Json -Compress
