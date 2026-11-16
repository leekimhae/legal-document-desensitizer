param([Parameter(Mandatory)][string]$ExpectedBindingSha256)
$R14ExpectedBindingSha256=$ExpectedBindingSha256
$ErrorActionPreference='Stop'
function Get-R14Sha([byte[]]$Bytes){$h=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($h.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}}
function Write-R14CloseoutJsonNew([string]$Path,$Data){
 $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($Data|ConvertTo-Json -Depth 24))
 $s=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$s.Write($bytes,0,$bytes.Length);$s.Flush($true)}finally{$s.Dispose()}
}
function Assert-R14PlainPath([string]$Path){
 $p=[IO.Path]::GetFullPath($Path)
 while($p){if([IO.File]::GetAttributes($p)-band[IO.FileAttributes]::ReparsePoint){throw 'CLOSEOUT_REPARSE_FORBIDDEN'};$p=[IO.Path]::GetDirectoryName($p)}
}
function Read-R14CheckedJson([string]$Path,[string]$ExpectedSha256){
 Assert-R14PlainPath $Path
 $bytes=[IO.File]::ReadAllBytes($Path)
 if($ExpectedSha256-cnotmatch'^[a-f0-9]{64}$'-or(Get-R14Sha $bytes)-cne$ExpectedSha256){throw 'CLOSEOUT_BOUND_INPUT_SHA256_DIFFERS'}
 [Text.Encoding]::UTF8.GetString($bytes).TrimStart([char]0xfeff)|ConvertFrom-Json
}
function Assert-R14BoundFacts($Binding,$Step01,$Preflight){
 if($Binding.run-cne'full14-20261116-01'-or$Binding.round-ne14-or$Binding.runDir-cne'C:\Users\Public\Documents\WB08-Acceptance\results\full14-20261116-01'){throw 'ONLY_CURRENT_R14_RUN_ALLOWED'}
 if($Preflight.run-cne$Binding.run-or$Preflight.round-ne$Binding.round-or$Preflight.status-cne'PREFLIGHT_PASS_NO_PRODUCT_START'-or$Preflight.install-cne$Binding.install-or$Preflight.output-cne$Binding.output){throw 'CURRENT_PREFLIGHT_BINDING_REQUIRED'}
 if(@($Preflight.frozenDirectories).Count-ne$Preflight.frozenDirectoryCount-or$Preflight.frozenDirectoryCount-ne$Binding.expectedFrozenDirectoryCount-or@($Preflight.frozenDirectories.path|Select-Object -Unique).Count-ne$Preflight.frozenDirectoryCount){throw 'ALL_PREFLIGHT_FROZEN_PATHS_REQUIRED'}
 if($Binding.oldPinnedFiles.Count-ne4-or@($Binding.oldPinnedFiles.path|Select-Object -Unique).Count-ne4){throw 'FOUR_OLD_PINNED_FILES_REQUIRED'}
 foreach($pin in $Binding.oldPinnedFiles){if($pin.expectedSha256-cnotmatch'^[a-f0-9]{64}$'){throw 'OLD_PIN_SHA256_REQUIRED'}}
 if($Step01.status-cne'PASS'-or@($Step01.errors).Count-ne0-or$Step01.workspace.workspaceId-cnotmatch'^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'){throw 'CURRENT_STEP01_BINDING_REQUIRED'}
 $desktop=[IO.Path]::GetDirectoryName($Preflight.output)
 if([IO.Path]::GetFileName($Preflight.output)-cne'WB08虚拟机输出-R4-20261113-第14次'){throw 'ONLY_R14_OUTPUT_ALLOWED'}
 $userProfileRoot=[IO.Path]::GetDirectoryName($desktop)
 $caseParent=Join-Path $userProfileRoot 'AppData\Local\CaseRedactor\workspaces'
 $expectedCase=Join-Path $caseParent $Step01.workspace.workspaceId
 $expectedPublish=Join-Path $Preflight.output '正例\02_Agent脱敏材料'
 if($Step01.workspace.caseRoot-ine$expectedCase-or$Step01.workspace.publishRoot-ine$expectedPublish-or@($Preflight.frozenDirectories|Where-Object path -IEQ $expectedCase).Count-ne0){throw 'ONLY_THIS_NEW_R14_CASE_ALLOWED'}
 if($Step01.product.mainPid-lt1-or$Step01.product.exe-ine(Join-Path $Binding.install 'runtime\electron\electron.exe')-or$Step01.product.session-ne1-or$Step01.product.identity-cne'DESKTOP-NTBK127\小李'){throw 'BOUND_R14_PRODUCT_REQUIRED'}
 $null=[DateTime]::Parse($Step01.product.startedUtc).ToUniversalTime()
 [pscustomobject]@{binding=$Binding;step01=$Step01;preflight=$Preflight;caseRoot=$expectedCase;publishRoot=$expectedPublish;mainPid=[int]$Step01.product.mainPid;startedUtc=$Step01.product.startedUtc;exe=$Step01.product.exe}
}
function Get-R14BoundState {
 $b=Read-R14CheckedJson (Join-Path $RunDir 'closeout-binding.json') $R14ExpectedBindingSha256
 if([IO.Path]::GetFullPath($RunDir).TrimEnd('\')-cne$b.runDir-or$Install-cne$b.install){throw 'CURRENT_CLOSEOUT_CONTEXT_REQUIRED'}
 $s=Read-R14CheckedJson (Join-Path $RunDir 'step01-materials.json') $b.step01Sha256
 $p=Read-R14CheckedJson (Join-Path $RunDir 'preflight-binding.json') $b.preflightSha256
 Assert-R14BoundFacts $b $s $p
}
function Get-R14CandidateProcesses {
 @(Get-CimInstance Win32_Process|Where-Object{$_.ExecutablePath-like'C:\PaddleCandidate-05\*'-or$_.Name-in@('electron.exe','法律文书脱敏助手.exe','CaseRedactor.exe','MineruHost.exe','SidecarHost.exe','PathBroker.exe')}|Select-Object ProcessId,ParentProcessId,Name,ExecutablePath)
}
function Assert-R14MainProcess($Bound,$Facts){
 if($Facts.pid-ne$Bound.mainPid-or$Facts.path-ine$Bound.exe-or$Facts.session-ne1){throw 'ONLY_BOUND_R14_MAIN_PROCESS_ALLOWED'}
 $expected=[DateTime]::Parse($Bound.startedUtc).ToUniversalTime()
 $actual=[DateTime]::Parse($Facts.startedUtc).ToUniversalTime()
 if([Math]::Abs(($actual-$expected).TotalMilliseconds)-gt1){throw 'BOUND_R14_PROCESS_START_TIME_DIFFERS'}
 if($Facts.windowHandle-eq0){throw 'BOUND_R14_MAIN_WINDOW_REQUIRED'}
}
function Assert-R14NaturalClose($Bound,$Close,[object[]]$Remaining){
 if($Close.run-cne$Bound.binding.run-or$Close.round-ne$Bound.binding.round-or$Close.workspaceId-cne$Bound.step01.workspace.workspaceId-or$Close.forceUsed-ne$false-or$Close.normalCloseRequested-ne$true-or$Close.status-notin@('CLOSED','UNKNOWN')){throw 'NORMAL_CLOSE_REQUEST_PROOF_REQUIRED'}
 Assert-R14MainProcess $Bound $Close.before
 if(@($Remaining).Count-ne0){throw 'NATURAL_CLOSE_REQUIRED_BEFORE_SNAPSHOT'}
}
function Test-R14RecoveryPath([string]$Relative){[IO.Path]::GetFileName($Relative.Replace('/','\'))-ieq'recovered-mapping.json'}
function Get-R14RecoveryMetadata([string]$Path,[string]$Relative){
 $bytes=[IO.File]::ReadAllBytes($Path)
 $record=[ordered]@{relativePath=$Relative.Replace('\','/');bytes=$bytes.Length;sha256=(Get-R14Sha $bytes);reason='RECOVERED_MAPPING_METADATA_ONLY';fields=@();recordFields=@();recordCount=$null;valueCount=$null;metadataParseStatus='UNAVAILABLE'}
 try{
  $data=[Text.Encoding]::UTF8.GetString($bytes).TrimStart([char]0xfeff)|ConvertFrom-Json
  $record.fields=@($data.PSObject.Properties.Name|Where-Object{$_-cmatch'^[A-Za-z][A-Za-z0-9_]{0,79}$'}|Sort-Object -Unique)
  if($data.records-isnot[array]){throw 'RECOVERY_RECORD_ARRAY_UNAVAILABLE'}
  $records=@($data.records);$record.recordCount=$records.Count;$valueCount=0
  $record.recordFields=@(@(foreach($row in $records){$row.PSObject.Properties.Name})|Where-Object{$_-cmatch'^[A-Za-z][A-Za-z0-9_]{0,79}$'}|Sort-Object -Unique)
  foreach($row in $records){if($null-ne$row.values){$valueCount+=@($row.values).Count}}
  $record.valueCount=$valueCount;$record.metadataParseStatus='FIELDS_AND_COUNTS_ONLY'
 }catch{$record.metadataParseStatus='UNAVAILABLE'}
 if((Get-R14Sha ([IO.File]::ReadAllBytes($Path)))-cne$record.sha256){throw 'RECOVERY_METADATA_SOURCE_CHANGED'}
 [pscustomobject]$record
}
function Get-R14SafeRecoveryMetadata($Entry){
 $allowed=@('relativePath','bytes','sha256','reason','fields','recordFields','recordCount','valueCount','metadataParseStatus')
 foreach($property in $Entry.PSObject.Properties){if($property.Name-cnotin$allowed){throw 'UNSAFE_RECOVERY_METADATA_PROPERTY'}}
 if($Entry.relativePath-isnot[string]-or-not(Test-R14RecoveryPath $Entry.relativePath)-or$Entry.relativePath-match'(^[/\\]|:|(^|[/\\])\.\.([/\\]|$))'){throw 'UNSAFE_RECOVERY_METADATA_PATH'}
 if(($Entry.bytes-isnot[int]-and$Entry.bytes-isnot[long])-or$Entry.bytes-lt0-or$Entry.sha256-cnotmatch'^[a-f0-9]{64}$'-or$Entry.reason-cne'RECOVERED_MAPPING_METADATA_ONLY'){throw 'UNSAFE_RECOVERY_METADATA_SCALAR'}
 foreach($name in @('fields','recordFields')){if($Entry.$name-isnot[array]){throw 'UNSAFE_RECOVERY_METADATA_FIELDS'};foreach($field in $Entry.$name){if($field-isnot[string]-or$field-cnotmatch'^[A-Za-z][A-Za-z0-9_]{0,79}$'){throw 'UNSAFE_RECOVERY_METADATA_FIELDS'}}}
 foreach($name in @('recordCount','valueCount')){if(($Entry.$name-isnot[int]-and$Entry.$name-isnot[long])-or$Entry.$name-lt0){throw 'RECOVERY_METADATA_COUNTS_UNAVAILABLE'}}
 if($Entry.metadataParseStatus-cne'FIELDS_AND_COUNTS_ONLY'){throw 'RECOVERY_METADATA_COUNTS_UNAVAILABLE'}
 [pscustomobject][ordered]@{relativePath=$Entry.relativePath.Replace('\','/');bytes=$Entry.bytes;sha256=$Entry.sha256;reason=$Entry.reason;fields=@($Entry.fields);recordFields=@($Entry.recordFields);recordCount=$Entry.recordCount;valueCount=$Entry.valueCount;metadataParseStatus=$Entry.metadataParseStatus}
}
function Get-R14PlainFiles([string]$Root){
 Assert-R14PlainPath $Root
 $full=[IO.Path]::GetFullPath($Root).TrimEnd('\')
 $stack=[Collections.Generic.Stack[string]]::new();$stack.Push($full)
 while($stack.Count){$directory=$stack.Pop();foreach($p in [IO.Directory]::EnumerateFileSystemEntries($directory)){
  if(-not[IO.Path]::GetFullPath($p).StartsWith($full+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'CLOSEOUT_SOURCE_ESCAPE'}
  $a=[IO.File]::GetAttributes($p);if($a-band[IO.FileAttributes]::ReparsePoint){throw 'CLOSEOUT_REPARSE_FORBIDDEN'}
  if($a-band[IO.FileAttributes]::Directory){$stack.Push($p)}else{$p}
 }}
}
