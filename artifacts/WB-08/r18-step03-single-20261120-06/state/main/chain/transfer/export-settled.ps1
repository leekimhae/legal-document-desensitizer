param([string]$GuestRunDir=$RunDir,[string]$OutputPath)
$ErrorActionPreference='Stop'
if(!$GuestRunDir){throw 'GUEST_RUN_DIR_REQUIRED'}
$GuestRunDir=[IO.Path]::GetFullPath($GuestRunDir).TrimEnd('\')
if(!$OutputPath){$OutputPath=Join-Path $GuestRunDir ('step02-settled-'+[DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfffffffZ')+'.json')}
$OutputPath=[IO.Path]::GetFullPath($OutputPath)
if([IO.File]::Exists($OutputPath)){throw 'OUTPUT_ALREADY_EXISTS'}
$uuid='^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'
$utf8=[Text.UTF8Encoding]::new($false,$true)
function HashBytes([byte[]]$Bytes){$h=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($h.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}}
function PlainPath([string]$Path){
 $full=[IO.Path]::GetFullPath($Path);$current=$full
 while($current){$info=Get-Item -LiteralPath $current -Force -ErrorAction Stop;if($info.Attributes -band [IO.FileAttributes]::ReparsePoint){throw ('REPARSE_PATH '+$current)};$parent=[IO.Path]::GetDirectoryName($current);if($parent -eq $current){break};$current=$parent}
 return $full
}
function ReadRaw([string]$Path){
 $full=PlainPath $Path;$info=Get-Item -LiteralPath $full -Force
 if($info.PSIsContainer -or $info.Length -gt 33554432){throw ('INVALID_SOURCE_FILE '+$full)}
 $write=$info.LastWriteTimeUtc.Ticks;$stream=[IO.File]::Open($full,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete));$memory=[IO.MemoryStream]::new()
 try{$before=$stream.Length;$remaining=$before;$buffer=New-Object byte[] 65536;while($remaining -gt 0){$n=$stream.Read($buffer,0,[int][Math]::Min($buffer.Length,$remaining));if(!$n){break};$memory.Write($buffer,0,$n);$remaining-=$n};$after=$stream.Length;$bytes=$memory.ToArray()}finally{$stream.Dispose();$memory.Dispose()}
 $info.Refresh();[pscustomobject]@{path=$full;bytes=$bytes.Length;sha256=(HashBytes $bytes);base64=[Convert]::ToBase64String($bytes);stable=($remaining -eq 0 -and $before -eq $after -and $before -eq $bytes.Length -and $write -eq $info.LastWriteTimeUtc.Ticks);observedLengthBefore=$before;observedLengthAfter=$after;readComplete=($remaining -eq 0)}
}
function RawJson($Source){$utf8.GetString([Convert]::FromBase64String($Source.base64)).TrimStart([char]0xfeff)|ConvertFrom-Json}
$bindingRaw=ReadRaw (Join-Path $GuestRunDir 'step01-materials.json');$binding=RawJson $bindingRaw
if($binding.status -cne 'PASS' -or $binding.workspace.workspaceId -notmatch $uuid -or @($binding.materials).Count -ne 1){throw 'SPECIAL_STEP01_BINDING_NOT_ONE_PASS'}
$case=$binding.workspace;$caseRoot=[IO.Path]::GetFullPath($case.caseRoot).TrimEnd('\')
$expectedCase=Join-Path (Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces') $case.workspaceId
if($caseRoot -ine [IO.Path]::GetFullPath($expectedCase).TrimEnd('\')){throw 'CASE_ROOT_NOT_CURRENT_ACCOUNT_WORKSPACE'}
$parseName='02_'+[char]0x89e3+[char]0x6790+[char]0x4e2d+[char]0x95f4+[char]0x4ea7+[char]0x7269
$parseRoot=PlainPath (Join-Path $caseRoot $parseName)
if($OutputPath.StartsWith($caseRoot+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'OUTPUT_MUST_BE_OUTSIDE_CASE'}
$report=[ordered]@{schemaVersion=1;run='r18-step03-single-20261120-06';scope='settled-step2-case-bound-originals';capturedUtc=$null;workspaceId=$case.workspaceId;caseRoot=$caseRoot;parseRoot=$parseRoot;publishRoot=$case.publishRoot;binding=$bindingRaw;runConfig=$null;materials=@();sources=@();errors=@();missing=@();optionalAbsent=@();unboundRoutes=@();complete=$false;limits=@('No business action, retry, OCR, UI action or production write. Only this case parse root and route/attempt/artifact job IDs are read.','job.json/result.json are exported when present. This production version commonly has route attempts and ocr-complete.json instead; absent optional filenames are reported.','Native streams/diagnostics are collected separately by capture-native.ps1. Original source identity is inherited from the raw step01 binding, not re-read here.')}
$configPath=Join-Path $GuestRunDir 'special-config.json'
if([IO.File]::Exists($configPath)){$report.runConfig=ReadRaw $configPath;$cfg=RawJson $report.runConfig;if($cfg.run -cne $report.run -or $cfg.kind -cne 'WB08_STEP03_CHAIN_SPECIAL' -or $cfg.expectedMaterialCount -ne 1 -or [IO.Path]::GetFullPath($cfg.guestToolRoot).TrimEnd('\') -ine $GuestRunDir){throw 'R18_RUN_CONFIG_MISMATCH'}}
$byMaterial=New-Object 'Collections.Generic.Dictionary[string,object]' ([StringComparer]::Ordinal)
foreach($m in $binding.materials){if($m.status -cne 'PASS' -or $m.materialId -notmatch $uuid -or $m.sourceSha256 -cnotmatch '^[a-f0-9]{64}$' -or $byMaterial.ContainsKey([string]$m.materialId)){throw 'INVALID_IMPORTED_MATERIAL_BINDING'};$row=[ordered]@{name=$m.name;materialId=$m.materialId;sourceSha256=$m.sourceSha256;sourceBytes=$m.sourceBytes;routes=@()};$byMaterial.Add([string]$m.materialId,$row);$report.materials+=@($row)}
$sources=New-Object 'Collections.Generic.Dictionary[string,object]' ([StringComparer]::OrdinalIgnoreCase)
$totalBytes=[long]0
function AddSource([string]$Path,[string]$MaterialId,[string]$JobId,[string]$Kind){
 $full=[IO.Path]::GetFullPath($Path)
 if(!$full.StartsWith($parseRoot+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'SOURCE_ESCAPES_CASE_PARSE_ROOT'}
 if($sources.ContainsKey($full)){return $sources[$full]}
 $raw=ReadRaw $full;$script:totalBytes+=$raw.bytes;if($script:totalBytes -gt 268435456){throw 'CAPTURE_BYTES_EXCEED_256_MIB'}
 $raw|Add-Member -NotePropertyName materialId -NotePropertyValue $MaterialId;$raw|Add-Member -NotePropertyName jobId -NotePropertyValue $JobId;$raw|Add-Member -NotePropertyName kind -NotePropertyValue $Kind
 $raw|Add-Member -NotePropertyName relativePath -NotePropertyValue ($full.Substring($parseRoot.Length+1).Replace('\','/'))
 $sources.Add($full,$raw);return $raw
}
foreach($dir in (Get-ChildItem -LiteralPath $parseRoot -Directory -Force)){
 if($dir.Name -notmatch $uuid){continue}
 $routePath=Join-Path $dir.FullName 'route.json';if(![IO.File]::Exists($routePath)){continue}
 try{
  $candidate=ReadRaw $routePath;$r=RawJson $candidate
  if($r.workspaceId -cne $case.workspaceId -or !$byMaterial.ContainsKey([string]$r.materialId)){$report.unboundRoutes+=@([ordered]@{path=$routePath;workspaceId=$r.workspaceId;materialId=$r.materialId});continue}
  $row=$byMaterial[[string]$r.materialId]
  if($r.routeJobId -cne $dir.Name -or $r.sourceSha256 -cne $row.sourceSha256){throw 'ROUTE_SOURCE_OR_JOB_BINDING_MISMATCH'}
  $raw=AddSource $routePath $r.materialId $r.routeJobId 'route'
  $route=[ordered]@{routePath=$raw.path;routeJobId=$r.routeJobId;status=$r.status;mode=$r.mode;completedAt=$r.completedAt;durationMs=$r.durationMs;startedUtcDerived=$(if($r.completedAt -and $r.durationMs -ge 0){[DateTimeOffset]::Parse($r.completedAt).AddMilliseconds(-[double]$r.durationMs).ToString('o')});finalEngine=$r.finalEngine;errorCode=$r.errorCode;failureStage=$r.failureStage;attempts=@($r.attempts);artifact=$r.artifact;jobs=@()};$row.routes+=@($route)
  $jobs=New-Object 'Collections.Generic.Dictionary[string,object]' ([StringComparer]::Ordinal)
  $jobs.Add([string]$r.routeJobId,'route')
  foreach($a in @($r.attempts)){if($a.jobId){if($a.jobId -notmatch $uuid){throw 'INVALID_ATTEMPT_JOB_ID'};if(!$jobs.ContainsKey([string]$a.jobId)){$jobs.Add([string]$a.jobId,'attempt')}}}
  if($r.artifact){if($r.artifact.jobId -notmatch $uuid -or $r.artifact.output -cnotin @('document.md','ocr.json')){throw 'INVALID_ARTIFACT_ID_OR_OUTPUT'};if(!$jobs.ContainsKey([string]$r.artifact.jobId)){$jobs.Add([string]$r.artifact.jobId,'artifact')}}
  foreach($jobId in $jobs.Keys){
   $jobDir=Join-Path $parseRoot $jobId;$jobRow=[ordered]@{jobId=$jobId;binding=$jobs[$jobId];files=@()};$route.jobs+=@($jobRow)
   if(![IO.Directory]::Exists($jobDir)){$report.missing+=@([ordered]@{path=$jobDir;reason='BOUND_JOB_DIRECTORY_ABSENT'});continue};$null=PlainPath $jobDir
   foreach($name in @('job.json','result.json','document.md','ocr.json','ocr-complete.json','pdf-sample.json','mineru-request.json')){
    $p=Join-Path $jobDir $name
    if(![IO.File]::Exists($p)){if($name -in 'job.json','result.json'){$report.optionalAbsent+=@([ordered]@{materialId=$row.materialId;jobId=$jobId;path=$p})};continue}
    $s=AddSource $p $row.materialId $jobId $name;$jobRow.files+=@($s.path)
    if($name -ceq 'ocr.json'){
     $ocr=RawJson $s;if($ocr.sourceSha256 -cne $row.sourceSha256){throw 'OCR_SOURCE_SHA_MISMATCH'}
     $assets=@($ocr.markdown)+@($ocr.pages|ForEach-Object {$_.image})+@($ocr.blocks|Where-Object {$_.crop}|ForEach-Object {$_.crop})
     foreach($asset in $assets){if($asset.path -cnotmatch '^(?:document\.md|pages/page-[0-9]{4}\.png|crops/p[0-9]{4}-b[0-9]{4}\.png)$'){throw 'INVALID_OCR_ASSET_PATH'};$s2=AddSource (Join-Path $jobDir $asset.path) $row.materialId $jobId 'ocr-asset';$jobRow.files+=@($s2.path);if($s2.sha256 -cne $asset.sha256 -or $s2.bytes -ne $asset.bytes){throw 'OCR_ASSET_IDENTITY_MISMATCH'}}
    }
   }
  }
  if($r.status -ceq 'succeeded'){
   if(!$r.artifact){throw 'SUCCESS_WITHOUT_ARTIFACT'};$p=[IO.Path]::GetFullPath((Join-Path (Join-Path $parseRoot $r.artifact.jobId) $r.artifact.output))
   if(!$sources.ContainsKey($p) -or $sources[$p].sha256 -cne $r.artifact.sha256 -or $sources[$p].bytes -ne $r.artifact.bytes){throw 'FINAL_ARTIFACT_NOT_CAPTURED_OR_MISMATCH'}
  }
 }catch{$report.errors+=@([ordered]@{path=$routePath;message=$_.Exception.Message;line=$_.InvocationInfo.ScriptLineNumber})}
}
foreach($m in $report.materials){if($m.routes.Count -ne 1){$report.missing+=@([ordered]@{materialId=$m.materialId;reason='EXPECTED_ONE_ROUTE';actual=$m.routes.Count})}}
$report.sources=@($sources.Values|Sort-Object relativePath)
$report.complete=(!$report.errors.Count -and !$report.missing.Count -and !$report.unboundRoutes.Count -and $bindingRaw.stable -and !@($report.sources|Where-Object {!$_.stable}).Count)
$report.capturedUtc=[DateTime]::UtcNow.ToString('o')
$bytes=$utf8.GetBytes(($report|ConvertTo-Json -Depth 64));$stream=[IO.File]::Open($OutputPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
[ordered]@{path=$OutputPath;workspaceId=$case.workspaceId;complete=$report.complete;materials=$report.materials.Count;sources=$report.sources.Count;sourceBytes=$totalBytes;sha256=(HashBytes $bytes);errors=$report.errors;missing=$report.missing;optionalAbsent=$report.optionalAbsent.Count;businessStarted=$false}
