. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'))))
$bound=Read-StepJson (Join-Path $RunDir 'step01-materials.json')
$case=$bound.workspace
$traceRoot=Join-Path (Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces\.mineru-diagnostics') $case.workspaceId
$captures=@();$failures=@();$streamLogs=@();$routes=@();$missingStreams=@()
function Read-R13RawSource([string]$Path){
 $before=Get-Item -LiteralPath $Path -ErrorAction Stop
 $stream=[IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::ReadWrite)
 $memory=[IO.MemoryStream]::new()
 try{$stream.CopyTo($memory);$bytes=$memory.ToArray()}finally{$stream.Dispose();$memory.Dispose()}
 $after=Get-Item -LiteralPath $Path -ErrorAction Stop
 $sha=[Security.Cryptography.SHA256]::Create();try{$digest=[BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-','').ToLowerInvariant()}finally{$sha.Dispose()}
 [pscustomobject]@{path=$Path;bytes=$bytes.Length;sha256=$digest;base64=[Convert]::ToBase64String($bytes);stable=($before.Length -eq $bytes.Length -and $after.Length -eq $bytes.Length -and $before.LastWriteTimeUtc.Ticks -eq $after.LastWriteTimeUtc.Ticks)}
}
$workspaces=Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces'
$parseRoot=Join-Path $case.caseRoot '02_解析中间产物'
$jobs=@()
if(Test-Path -LiteralPath $parseRoot){foreach($dir in (Get-ChildItem -LiteralPath $parseRoot -Directory)){
 $routePath=Join-Path $dir.FullName 'route.json'
 if(![IO.File]::Exists($routePath)){continue}
 try{
  $r=Read-StepJson $routePath
  $materials=@($bound.materials|Where-Object {$_.materialId -ceq $r.materialId})
  if($materials.Count -ne 1){continue}
  if($r.workspaceId -cne $case.workspaceId -or $r.sourceSha256 -cne $materials[0].sourceSha256){throw 'ROUTE_SOURCE_BINDING_DIFFERS'}
  $routes+=@([ordered]@{materialId=$r.materialId;materialName=$materials[0].name;route=$r;raw=(Read-R13RawSource $routePath)})
  if($r.routeJobId -match $Uuid){$jobs+=@([pscustomobject]@{jobId=$r.routeJobId;engine='sidecar';materialId=$r.materialId;binding='route-job'})}
  foreach($attempt in $r.attempts){if($attempt.jobId -match $Uuid){$jobs+=@([pscustomobject]@{jobId=$attempt.jobId;engine=$(if($attempt.engine -ceq 'mineru'){'mineru'}else{'sidecar'});materialId=$r.materialId;binding='engine-attempt'})}}
 }catch{$failures+=@([ordered]@{path=$routePath;error=$_.Exception.Message})}
}}
foreach($job in $jobs){foreach($kind in @('stdout','stderr')){
 $logRoot=Join-Path $workspaces ('.'+$job.engine+'-runtime.logs')
 $path=Join-Path $logRoot ($job.jobId+'.'+$kind+'.log')
 if(![IO.File]::Exists($path)){$missingStreams+=@([ordered]@{path=$path;materialId=$job.materialId;jobId=$job.jobId;engine=$job.engine;kind=$kind;binding=$job.binding});continue}
 try{$streamLogs+=@([ordered]@{engine=$job.engine;jobId=$job.jobId;materialId=$job.materialId;kind=$kind;binding=$job.binding;raw=(Read-R13RawSource $path)})}catch{$failures+=@([ordered]@{path=$path;error=$_.Exception.Message})}
}}
if(Test-Path -LiteralPath $traceRoot){foreach($file in (Get-ChildItem -LiteralPath $traceRoot -File -Filter '*.jsonl')){
 if($file.BaseName -notmatch $Uuid){continue}
 try{
  $before=Get-Item -LiteralPath $file.FullName
  $stream=[IO.File]::Open($file.FullName,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::ReadWrite)
  $memory=[IO.MemoryStream]::new()
  try{$stream.CopyTo($memory);$bytes=$memory.ToArray()}finally{$stream.Dispose();$memory.Dispose()}
  $after=Get-Item -LiteralPath $file.FullName
  $text=[Text.Encoding]::UTF8.GetString($bytes)
  $records=@(foreach($line in ($text -split "`n")){if($line.Trim()){$line|ConvertFrom-Json}})
  if(@($records|Where-Object {$_.workspaceId -cne $case.workspaceId -or $_.jobId -cne $file.BaseName}).Count){throw 'NATIVE_TRACE_CASE_OR_JOB_DIFFERS'}
  $sha=[Security.Cryptography.SHA256]::Create();try{$digest=[BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-','').ToLowerInvariant()}finally{$sha.Dispose()}
  $captures+=@([ordered]@{path=$file.FullName;jobId=$file.BaseName;bytes=$bytes.Length;sha256=$digest;base64=[Convert]::ToBase64String($bytes);stable=($before.Length -eq $bytes.Length -and $after.Length -eq $bytes.Length -and $before.LastWriteTimeUtc.Ticks -eq $after.LastWriteTimeUtc.Ticks);records=$records;nativePids=@($records|Where-Object {$_.pid -and $_.source -in 'main','native'}|Select-Object source,phase,pid);exits=@($records|Where-Object {$_.phase -eq 'exited'});streamEvidence=@($records|Where-Object {$null -ne $_.stderrBytes}|Select-Object source,phase,stderrBytes,terminalState)})
 }catch{$failures+=@([ordered]@{path=$file.FullName;error=$_.Exception.Message})}
}}
# A crashed/in-flight MinerU attempt can have a case-bound trace before route.json
# settles. Retain that trace's exact job streams without enumerating other jobs.
foreach($capture in $captures){foreach($kind in @('stdout','stderr')){
 if(@($streamLogs|Where-Object {$_.jobId -ceq $capture.jobId -and $_.engine -ceq 'mineru' -and $_.kind -ceq $kind}).Count){continue}
 $path=Join-Path (Join-Path $workspaces '.mineru-runtime.logs') ($capture.jobId+'.'+$kind+'.log')
 if(![IO.File]::Exists($path)){
  if(!@($missingStreams|Where-Object {$_.path -ieq $path}).Count){$missingStreams+=@([ordered]@{path=$path;jobId=$capture.jobId;engine='mineru';kind=$kind;binding='case-scoped-diagnostic'})}
  continue
 }
 try{$streamLogs+=@([ordered]@{engine='mineru';jobId=$capture.jobId;materialId=$null;kind=$kind;binding='case-scoped-diagnostic';raw=(Read-R13RawSource $path)})}catch{$failures+=@([ordered]@{path=$path;error=$_.Exception.Message})}
}}
$report=[ordered]@{utc=[datetime]::UtcNow.ToString('o');workspaceId=$case.workspaceId;traceRoot=$traceRoot;sources=$captures;routes=$routes;streamLogs=$streamLogs;missingStreams=$missingStreams;errors=$failures;dumps=@(if(Test-Path -LiteralPath (Join-Path $RunDir 'dumps')){Get-ChildItem -LiteralPath (Join-Path $RunDir 'dumps') -File|Select-Object Name,Length,LastWriteTimeUtc});limits=@('Streams are read only for job IDs bound by this case route/attempt or workspace-scoped MinerU trace. Absent candidate paths are recorded; route sampling may not create streams under the route ID.','Running snapshots can be unstable; collect again after settlement without rerunning business.')}
Save-StepEvidence ('native-capture-'+[datetime]::UtcNow.ToString('yyyyMMddTHHmmssfffffffZ')+'.json') $report
$report
