$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$expectedRun='C:\Users\Public\Documents\WB08-Acceptance\tool-checks\button-visibility-20261116-01'
$expectedCase='C:\Users\小李\AppData\Local\CaseRedactor\workspaces\a6c58330-7a8d-4ee1-be72-cef26ec76f4d'
$expectedId='a6c58330-7a8d-4ee1-be72-cef26ec76f4d'
$expectedPublish='C:\Users\小李\Desktop\WB08-ButtonVisibility-20261116-01\positive\02_Agent脱敏材料'
$expectedScanSha='7a16daada1722ce4d4969e8fcff1c48f140a7521def8c6568a7d70ac9d005cfd'
if([IO.Path]::GetFullPath($RunDir).TrimEnd('\')-cne$expectedRun-or$Install-cne'C:\PaddleCandidate-05\CaseRedactor-Paddle'){throw 'ONLY_CURRENT_SPECIAL_RUN_ALLOWED'}
function Sha-File([string]$Path){$h=[Security.Cryptography.SHA256]::Create();$s=[IO.File]::OpenRead($Path);try{([BitConverter]::ToString($h.ComputeHash($s))).Replace('-','').ToLowerInvariant()}finally{$s.Dispose();$h.Dispose()}}
function Read-Json([string]$Path){[IO.File]::ReadAllText($Path,[Text.Encoding]::UTF8)|ConvertFrom-Json}
function Write-NewJson([string]$Path,$Value){$b=[Text.UTF8Encoding]::new($false).GetBytes(($Value|ConvertTo-Json -Depth 18));$s=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$s.Write($b,0,$b.Length);$s.Flush($true)}finally{$s.Dispose()}}
function Plain([string]$Path){$p=[IO.Path]::GetFullPath($Path);while($p){if([IO.File]::GetAttributes($p)-band[IO.FileAttributes]::ReparsePoint){throw 'SPECIAL_CLOSEOUT_REPARSE_FORBIDDEN'};$p=[IO.Path]::GetDirectoryName($p)}}
function Processes{@(Get-CimInstance Win32_Process|Where-Object{$_.ExecutablePath-like'C:\PaddleCandidate-05\*'-or$_.Name-in@('electron.exe','法律文书脱敏助手.exe','MineruHost.exe','SidecarHost.exe','PathBroker.exe')}|Select-Object ProcessId,ParentProcessId,Name,ExecutablePath)}
function Files([string]$Root,[int]$Maximum){Plain $Root;$stack=[Collections.Generic.Stack[string]]::new();$stack.Push($Root);$count=0;while($stack.Count){foreach($p in [IO.Directory]::EnumerateFileSystemEntries($stack.Pop())){if(-not[IO.Path]::GetFullPath($p).StartsWith($Root+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'SPECIAL_CLOSEOUT_PATH_ESCAPE'};Plain $p;$a=[IO.File]::GetAttributes($p);if($a-band[IO.FileAttributes]::Directory){$stack.Push($p)}else{if(++$count-gt$Maximum){throw 'SPECIAL_CLOSEOUT_FILE_LIMIT'};$p}}}}
$child=Join-Path $RunDir 'closeout-20261116-01'
if(Test-Path -LiteralPath $child){throw 'SPECIAL_CLOSEOUT_EXISTS_READ_ONLY_NO_REPLAY'}
$step=Read-Json (Join-Path $RunDir 'step01-materials.json');$parse=Read-Json (Join-Path $RunDir 'parse-proof.json');$close=Read-Json (Join-Path $RunDir 'normal-close.json');$old=Read-Json (Join-Path $RunDir 'old14-postcheck-baseline.json')
if($step.status-cne'PASS'-or$step.workspace.workspaceId-cne$expectedId-or$step.workspace.caseRoot-cne$expectedCase-or$step.workspace.publishRoot-cne$expectedPublish-or$step.materials.Count-ne1-or$step.product.mainPid-ne5180-or$step.product.exe-cne'C:\PaddleCandidate-05\CaseRedactor-Paddle\runtime\electron\electron.exe'-or$expectedCase-ieq$old.protectedCase.source){throw 'ONLY_NEW_SPECIAL_POSITIVE_CASE_ALLOWED'}
if($parse.status-cne'PASS'-or$parse.workspaceId-cne$expectedId-or$parse.materialId-cne$step.materials[0].materialId-or$parse.noOCR-ne$true-or$parse.finalEngine-cne'markitdown'){throw 'SPECIAL_ACTUAL_TXT_PARSE_REQUIRED'}
if($close.forceUsed-ne$false-or$close.normalCloseRequested-ne$true-or$close.status-notin@('CLOSED','UNKNOWN')-or$close.product.mainPid-ne5180-or$close.product.exe-cne$step.product.exe-or$close.product.startedUtc-cne$step.product.startedUtc){throw 'SPECIAL_BOUND_NORMAL_CLOSE_REQUIRED'}
$remaining=@(Processes);if($remaining.Count){throw 'SPECIAL_NATURAL_CLOSE_REQUIRED_NO_COPY'}
$network=@(Get-NetAdapter|Select-Object Name,Status);if($network.Count-eq0-or@($network|Where-Object Status -ne 'Disconnected').Count){throw 'SPECIAL_OFFLINE_REQUIRED'}
$intentPaths=@((Join-Path $RunDir 'import-intent.json'),(Join-Path $RunDir 'step02-activation-intent.json'),(Join-Path $RunDir 'step03-tools\step03-recognition.intent.json'))
$intents=@(foreach($p in $intentPaths){$v=Read-Json $p;if($v.workspaceId-cne$expectedId){throw 'SPECIAL_ONCE_INTENT_SCOPE_DIFFERS'};[ordered]@{path=$p;sha256=(Sha-File $p);workspaceId=$v.workspaceId}})
$submission=@(foreach($f in Get-ChildItem -LiteralPath $RunDir -File -Filter 'bridge-*.json'){$v=Read-Json $f.FullName;if($v.success-and@($v.output|Where-Object status -CEQ 'SUBMITTED_ON02_ONCE').Count){[ordered]@{path=$f.FullName;sha256=(Sha-File $f.FullName)}}})
if($submission.Count-ne1){throw 'SPECIAL_EXACT_ONE_SUBMISSION_RECEIPT_REQUIRED'}
$scanRoot=Join-Path $expectedCase '04_审计与恢复\state-v2\scan'
$heads=@(Get-ChildItem -LiteralPath (Join-Path $scanRoot 'successors') -File -Filter 'next-*.json'|ForEach-Object{[pscustomobject]@{path=$_.FullName;sha256=(Sha-File $_.FullName);value=(Read-Json $_.FullName)}}|Sort-Object{$_.value.sequence})
if($heads.Count-eq0){throw 'SPECIAL_SCAN_HEAD_REQUIRED'}
for($i=1;$i-lt$heads.Count;$i++){if($heads[$i].value.sequence-ne($heads[$i-1].value.sequence+1)-or$heads[$i].value.predecessorDigest-cne$heads[$i-1].sha256){throw 'SPECIAL_SCAN_CHAIN_CHANGED'}}
$head=$heads[-1].value
if($head.resourceKey-cne'scan'-or$head.object.generationId-cnotmatch'^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'){throw 'SPECIAL_SCAN_HEAD_INVALID'}
$containerPath=Join-Path $scanRoot ('objects\'+$head.object.generationId+'\container.json');Plain $containerPath
if((Sha-File $containerPath)-cne$expectedScanSha-or(Get-Item -LiteralPath $containerPath).Length-ne6100-or$head.object.sha256-cne$expectedScanSha){throw 'SPECIAL_OBSERVED_SCAN_CHANGED'}
$container=Read-Json $containerPath
if($container.operationId-cne'd5b55464-57b2-49fc-83da-5a80a2b2d495'-or$container.operationId-cne$head.operationId-or$container.payload.documents.Count-ne1-or$container.payload.documents[0].documentId-cne$step.materials[0].materialId){throw 'SPECIAL_SCAN_OPERATION_DOCUMENT_DIFFERS'}
$caseFiles=@(Files $expectedCase 256)
$runtimeFiles=@(Files $RunDir 512|Where-Object{[IO.Path]::GetExtension($_)-in@('.json','.jsonl','.ps1','.mjs','.txt','.log','.png')})
if(@(@($caseFiles)+@($runtimeFiles)|Where-Object{[IO.Path]::GetFileName($_)-ieq'recovered-mapping.json'}).Count){throw 'SPECIAL_UNEXPECTED_RAW_MAPPING_NO_COPY'}
[void][IO.Directory]::CreateDirectory($child)
$rows=@();$total=0
foreach($group in @(@{root=$expectedCase;prefix='new-case';paths=$caseFiles},@{root=$RunDir;prefix='runtime';paths=$runtimeFiles})){
 foreach($source in $group.paths){$relative=$group.prefix+'/'+$source.Substring($group.root.Length+1).Replace('\','/');$size=(Get-Item -LiteralPath $source).Length;$total+=$size;if($total-gt268435456){throw 'SPECIAL_CLOSEOUT_TOTAL_BYTES_LIMIT'};$hash=Sha-File $source;$destination=Join-Path $child $relative;[void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination));$from=[IO.File]::OpenRead($source);$to=[IO.File]::Open($destination,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$from.CopyTo($to);$to.Flush($true)}finally{$to.Dispose();$from.Dispose()};if((Sha-File $source)-cne$hash-or(Sha-File $destination)-cne$hash-or(Get-Item -LiteralPath $source).Length-ne$size){throw 'SPECIAL_CLOSEOUT_SOURCE_CHANGED'};$rows+=@([ordered]@{path=$relative;bytes=$size;sha256=$hash;sourceStable=$true})}
}
if(@(Processes).Count){throw 'SPECIAL_PRODUCT_REAPPEARED_DURING_CAPTURE'}
$report=[ordered]@{status='SPECIAL_CLOSED_EVIDENCE_COPIED';utc=[DateTime]::UtcNow.ToString('o');run='button-visibility-20261116-01';workspaceId=$expectedId;sourceCase=$expectedCase;publishRoot=$expectedPublish;product=$step.product;closeProof=[ordered]@{status='CLOSED';initialStatus=$close.status;normalCloseRequested=$true;forceUsed=$false;remaining=@()};intentRecords=$intents;intentCounts=@{import=1;parse=1;recognition=1};submissionReceipts=$submission;scan=@{path=$containerPath;sha256=$expectedScanSha;bytes=6100;operationId=$container.operationId;documents=1;observedUiFindingsFromRoot=4};files=$rows;sourceFilesNotRemoved=$true;externalPublishRootArchived=$false;old14CaseNotCopied=$true;rawRecoveredMappingCopied=$false;fullR4=$false;round15Started=$false;network=$network;limits='New positive case and known runtime JSON/PS/log/image evidence only; excluded runtime ZIP/DMP/C5/release trees. Intent counts identify consumed records; no new business action is performed.'}
$reportPath=Join-Path $child 'capture-report.json';Write-NewJson $reportPath $report
$rows+=@([ordered]@{path='capture-report.json';bytes=(Get-Item -LiteralPath $reportPath).Length;sha256=(Sha-File $reportPath);sourceStable=$true})
Add-Type -AssemblyName System.IO.Compression;Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=Join-Path $child 'button-visibility-evidence-20261116-01.zip';$stream=[IO.File]::Open($archive,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);$zip=[IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Create,$false)
try{foreach($row in $rows){[void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,(Join-Path $child $row.path),$row.path,[IO.Compression.CompressionLevel]::Optimal)}}finally{$zip.Dispose();$stream.Dispose()}
$manifest=$archive+'.manifest.json';Write-NewJson $manifest ([ordered]@{run='button-visibility-20261116-01';workspaceId=$expectedId;archive=$archive;bytes=(Get-Item -LiteralPath $archive).Length;sha256=(Sha-File $archive);files=$rows;sourceFilesNotRemoved=$true;old14CaseNotCopied=$true;rawRecoveredMappingArchived=$false;fullR4=$false;round15Started=$false})
[ordered]@{status='SPECIAL_CLOSED_ARCHIVE_PREPARED';archive=$archive;manifest=$manifest;captureReport=$reportPath;files=$rows.Count;bytes=(Get-Item -LiteralPath $archive).Length;sha256=(Sha-File $archive);sourceFilesNotRemoved=$true;businessActions=0}
