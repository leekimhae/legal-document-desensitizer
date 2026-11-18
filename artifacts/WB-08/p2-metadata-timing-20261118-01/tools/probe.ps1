param([Parameter(Mandatory=$true)][string]$Root,[Parameter(Mandatory=$true)][string]$ManifestSha256)
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'

function Get-P2TimingSafeError($Record,[string]$Stage,[string]$Code){
 $e=$Record.Exception;if($null-eq$e-and$Record-is[Exception]){$e=$Record};$type=$null;$hr=$null;$native=$null
 if($null-ne$e){$type=$e.GetType().FullName;$hr=$e.HResult;if($e-is[ComponentModel.Win32Exception]){$native=$e.NativeErrorCode}}
 [pscustomobject]@{stage=$Stage;code=$Code;errorType=$type;hresult=$hr;nativeErrorCode=$native}
}
function Read-P2TimingProperty($Object,[string]$Name){
 if($null-eq$Object){throw 'P2_TIMING_PROPERTY_UNAVAILABLE'}
 if($Object-is[Collections.IDictionary]){if(!$Object.Contains($Name)){throw 'P2_TIMING_PROPERTY_UNAVAILABLE'};return ,$Object[$Name]}
 $p=$Object.PSObject.Properties[$Name];if($null-eq$p){throw 'P2_TIMING_PROPERTY_UNAVAILABLE'}
 return ,$p.GetType().GetProperty('Value').GetValue($p,$null)
}
function Assert-P2TimingPlain([string]$Path){
 $item=Get-Item -LiteralPath $Path -Force -ErrorAction Stop;$first=$item
 while($null-ne$item){if($item.Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'P2_TIMING_REPARSE'};$item=if($item.PSIsContainer){$item.Parent}else{$item.Directory}}
 $first
}
function Get-P2TimingBytes([string]$Path){
 $item=Assert-P2TimingPlain $Path;if($item.PSIsContainer){throw 'P2_TIMING_FILE_REQUIRED'}
 $stream=[IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
 try{$bytes=New-Object byte[] $stream.Length;$at=0;while($at-lt$bytes.Length){$n=$stream.Read($bytes,$at,$bytes.Length-$at);if($n-le0){throw 'P2_TIMING_SHORT_READ'};$at+=$n};return ,$bytes}finally{$stream.Dispose()}
}
function Get-P2TimingSha([byte[]]$Bytes){
 $hash=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($hash.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}
}
function Write-P2TimingJson([string]$Path,$Value){
 $null=Assert-P2TimingPlain ([IO.Path]::GetDirectoryName($Path));$bytes=[Text.UTF8Encoding]::new($false,$true).GetBytes(($Value|ConvertTo-Json -Depth 20))
 $stream=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
}
function Read-P2TimingPinnedInputs([string]$Directory,[string]$ManifestSha256){
 if($ManifestSha256-cnotmatch'^[a-f0-9]{64}$'){throw 'P2_TIMING_MANIFEST_ARGUMENT'}
 $item=Assert-P2TimingPlain $Directory;if(!$item.PSIsContainer){throw 'P2_TIMING_DIRECTORY_REQUIRED'}
 $required=@('probe.ps1','timing.ps1','recorder.ps1','provider.ps1','window-metadata.cs');$allowed=$required+@('manifest.json','remote-root-proof.json')
 $files=@(Get-ChildItem -LiteralPath $Directory -Force -ErrorAction Stop)
 if($files.Count-notin@(6,7)-or@($files|Where-Object{$_.PSIsContainer-or$_.Name-cnotin$allowed}).Count){throw 'P2_TIMING_INITIAL_COLLISION'}
 foreach($file in $files){$null=Assert-P2TimingPlain $file.FullName}
 $manifestBytes=Get-P2TimingBytes (Join-Path $Directory 'manifest.json');if((Get-P2TimingSha $manifestBytes)-cne$ManifestSha256){throw 'P2_TIMING_MANIFEST_SHA'}
 $encoding=[Text.UTF8Encoding]::new($false,$true);$manifest=$encoding.GetString($manifestBytes)|ConvertFrom-Json
 if($manifest.schemaVersion-ne1-or$manifest.kind-cne'WB08_P2_METADATA_TIMING_MANIFEST'-or$manifest.run-cne'p2-metadata-timing-20261118-01'-or$manifest.files-isnot[array]-or$manifest.files.Count-ne5){throw 'P2_TIMING_MANIFEST_SCHEMA'}
 $sources=@{};foreach($pin in $manifest.files){
  if($pin.name-isnot[string]-or$pin.name-cnotin$required-or$sources.ContainsKey($pin.name)-or($pin.bytes-isnot[int]-and$pin.bytes-isnot[long])-or$pin.bytes-lt0-or$pin.sha256-cnotmatch'^[a-f0-9]{64}$'){throw 'P2_TIMING_MANIFEST_MEMBERS'}
  $bytes=Get-P2TimingBytes (Join-Path $Directory $pin.name);if($bytes.Length-ne$pin.bytes-or(Get-P2TimingSha $bytes)-cne$pin.sha256){throw 'P2_TIMING_SOURCE_SHA'};$sources[$pin.name]=$encoding.GetString($bytes)
 }
 [pscustomobject]@{sources=$sources;manifestSha256=$ManifestSha256}
}
function Assert-P2TimingContext($Context){
 if($Context.identity-cne'DESKTOP-NTBK127\小李'-or$Context.session-isnot[int]-or$Context.session-ne1-or$Context.elevated-isnot[bool]-or$Context.elevated-or$Context.psVersion-isnot[string]-or$Context.psVersion-notmatch'^5\.1\.'-or$Context.apartment-cne'STA'-or$Context.effectivePolicy-cne'Restricted'-or$null-ne$Context.processPolicy){throw 'P2_TIMING_ORDINARY_CONTEXT_REQUIRED'}
 $scopes=@($Context.scopes);if($scopes.Count-ne5-or@($scopes|Where-Object{$_.policy-cne'Undefined'}).Count-or(@($scopes.scope|Sort-Object)-join',')-cne'CurrentUser,LocalMachine,MachinePolicy,Process,UserPolicy'){throw 'P2_TIMING_POLICY_SCOPES_REQUIRED'}
 foreach($flag in @('noProfile','nonInteractive','sta','hidden','encodedCommand','noBypass')){if($Context.commandFlags[$flag]-isnot[bool]-or!$Context.commandFlags[$flag]){throw 'P2_TIMING_COMMAND_FLAGS_REQUIRED'}}
}
function Get-P2TimingContext {
 $identity=[Security.Principal.WindowsIdentity]::GetCurrent();$process=[Diagnostics.Process]::GetCurrentProcess()
 try{$principal=[Security.Principal.WindowsPrincipal]$identity;$line=[Environment]::CommandLine
  [pscustomobject]@{identity=$identity.Name;session=$process.SessionId;elevated=$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator);psVersion=$PSVersionTable.PSVersion.ToString();apartment=[Threading.Thread]::CurrentThread.GetApartmentState().ToString();effectivePolicy=(Get-ExecutionPolicy).ToString();processPolicy=$env:PSExecutionPolicyPreference;scopes=@(Get-ExecutionPolicy -List|ForEach-Object{[pscustomobject]@{scope=$_.Scope.ToString();policy=$_.ExecutionPolicy.ToString()}});commandFlags=@{noProfile=($line-match'(?i)-NoProfile\b');nonInteractive=($line-match'(?i)-NonInteractive\b');sta=($line-match'(?i)-STA\b');hidden=($line-match'(?i)-WindowStyle\s+Hidden\b');encodedCommand=($line-match'(?i)-EncodedCommand\b');noBypass=($line-notmatch'(?i)-(?:ExecutionPolicy|ep)\s+Bypass')}}
 }finally{$process.Dispose();$identity.Dispose()}
}
function Assert-P2TimingNetwork($Rows){
 if($Rows-isnot[array]-or!$Rows.Count-or@($Rows|Where-Object{$_.status-cne'Disconnected'}).Count){throw 'P2_TIMING_OFFLINE_REQUIRED'}
 $ethernet=@($Rows|Where-Object{$_.name-ceq'Ethernet0'});if($ethernet.Count-ne1-or$ethernet[0].status-cne'Disconnected'){throw 'P2_TIMING_ETHERNET_REQUIRED'}
}
function New-P2TimingProcess {
 $info=[Diagnostics.ProcessStartInfo]::new();$info.FileName=Join-Path $env:SystemRoot 'System32\cmd.exe';$info.Arguments='/d /q /c "set /p WB08_SAMPLE="';$info.UseShellExecute=$false;$info.CreateNoWindow=$true;$info.RedirectStandardInput=$true
 $process=[Diagnostics.Process]::new();$process.StartInfo=$info;$process
}
function Copy-P2TimingCoreResult($Raw){
 $status=Read-P2TimingProperty $Raw 'status';$scope=Read-P2TimingProperty $Raw 'scope';$schema=Read-P2TimingProperty $Raw 'schemaVersion';$timing=Read-P2TimingProperty $Raw 'timing';$calls=Read-P2TimingProperty $Raw 'calls';$code=Read-P2TimingProperty $Raw 'errorCode'
 if($schema-ne1-or$scope-cne'READ_P2_NATIVE_METADATA_ONLY'-or$status-cnotin@('OK','METADATA_TIMEOUT','ERROR')-or($null-ne$code-and($code-isnot[string]-or$code-cnotmatch'^[A-Z0-9_]{1,100}$'))){throw 'P2_TIMING_CORE_RESULT_INVALID'}
 $safeTiming=[ordered]@{};foreach($key in @('totalMs','queryMs','ownerMs','windowMs','otherMs')){$value=Read-P2TimingProperty $timing $key;if($null-ne$value-and(($value-isnot[int]-and$value-isnot[long])-or$value-lt0)){throw 'P2_TIMING_CORE_RESULT_INVALID'};$safeTiming[$key]=$value}
 $safeCalls=[ordered]@{};foreach($key in @('nativeReader','query','owner','window')){$value=Read-P2TimingProperty $calls $key;if(($value-isnot[int]-and$value-isnot[long])-or$value-notin@(0,1)){throw 'P2_TIMING_CORE_RESULT_INVALID'};$safeCalls[$key]=$value}
 [pscustomobject]@{schemaVersion=1;scope=$scope;status=$status;timing=[pscustomobject]$safeTiming;calls=[pscustomobject]$safeCalls;errorCode=$code}
}
function Close-P2TimingSample($Process,[bool]$Started){
 $result=[ordered]@{verified=$false;stdinClosed=$false;exitConfirmed=$false;disposed=$false;exitCode=$null;errors=@()}
 if($Started){
  try{$stream=Read-P2TimingProperty $Process 'StandardInput';$stream.Close();$result.stdinClosed=$true}catch{$result.errors+=@(Get-P2TimingSafeError $_ 'STDIN_EOF' 'SAMPLE_STDIN_UNVERIFIED')}
  try{$wait=$Process.WaitForExit(5000);$exited=Read-P2TimingProperty $Process 'HasExited';if($wait-isnot[bool]-or!$wait-or$exited-isnot[bool]-or!$exited){throw 'P2_TIMING_SAMPLE_EXIT_UNVERIFIED'};$result.exitConfirmed=$true;$exitCode=Read-P2TimingProperty $Process 'ExitCode';if($exitCode-isnot[int]){throw 'P2_TIMING_SAMPLE_EXIT_UNVERIFIED'};$result.exitCode=$exitCode}catch{$result.errors+=@(Get-P2TimingSafeError $_ 'WAIT_EXIT' 'SAMPLE_EXIT_UNVERIFIED')}
 }
 try{$Process.Dispose();$result.disposed=$true}catch{$result.errors+=@(Get-P2TimingSafeError $_ 'DISPOSE' 'SAMPLE_DISPOSE_UNVERIFIED')}
 $result.verified=($result.disposed-and$result.errors.Count-eq0-and(!$Started-or($result.stdinClosed-and$result.exitConfirmed)))
 [pscustomobject]$result
}
function Invoke-P2TimingOwnedSequence([string]$Directory,$Operations){
 $ErrorActionPreference='Stop';$run='p2-metadata-timing-20261118-01';$startedUtc=[DateTime]::UtcNow.ToString('o')
 Write-P2TimingJson (Join-Path $Directory 'measurement.claim.json') ([ordered]@{schemaVersion=1;run=$run;maxAttempts=3;utc=$startedUtc;scope='READ_P2_NATIVE_METADATA_ONLY';productStarts=0;uiaSamples=0})
 $attempts=[Collections.Generic.List[object]]::new();$recovery=[Collections.Generic.List[object]]::new();$sampleStarts=0
 for($index=1;$index-le3;$index++){
  $process=$null;$started=$false;$heldHandle=$null;$sample=$null;$timingResult=$null;$errorView=$null;$status='ERROR';$cleanup=[pscustomobject]@{verified=$true;stdinClosed=$false;exitConfirmed=$false;disposed=$true;exitCode=$null;errors=@()}
  try {
   $process=& $Operations.NewProcess;if($null-eq$process){throw 'P2_TIMING_SAMPLE_REQUIRED'}
   $sampleStarts++;$ok=$process.Start();if($ok-isnot[bool]-or!$ok){throw 'P2_TIMING_SAMPLE_START_FAILED'};$started=$true
   # The original Process wrapper owns this private handle through timing and EOF cleanup.
   $heldHandle=Read-P2TimingProperty $process 'Handle';if($heldHandle-isnot[IntPtr]-or$heldHandle-eq[IntPtr]::Zero){throw 'P2_TIMING_SAMPLE_HANDLE_REQUIRED'}
   $pidValue=Read-P2TimingProperty $process 'Id';$born=Read-P2TimingProperty $process 'StartTime';$session=Read-P2TimingProperty $process 'SessionId';$exited=Read-P2TimingProperty $process 'HasExited'
   if($pidValue-isnot[int]-or$pidValue-le0-or$born-isnot[DateTime]-or$session-isnot[int]-or$session-ne$Operations.ExpectedSession-or$exited-isnot[bool]-or$exited){throw 'P2_TIMING_SAMPLE_IDENTITY_UNPROVEN'}
   $sample=[pscustomobject]@{pid=$pidValue;startedUtc=$born.ToUniversalTime().ToString('o');session=$session;handleHeld=$true}
   $parameters=@{ProcessId=$pidValue;Query=$Operations.Query;Owner=$Operations.Owner;Window=$Operations.Window;Clock=$Operations.Clock;WindowApi=$Operations.WindowApi;ProviderPath=$Operations.ProviderPath}
   $raw=& $Operations.Attempt $parameters;$timingResult=Copy-P2TimingCoreResult $raw;$status=$timingResult.status
  }catch{$errorView=Get-P2TimingSafeError $_ 'ATTEMPT' 'SAMPLE_OR_METADATA_ERROR';$status='ERROR'}
  finally{if($null-ne$process){$cleanup=Close-P2TimingSample $process $started;if(!$cleanup.disposed){$recovery.Add($process)}};$heldHandle=$null}
  if(!$cleanup.verified){$status='CLEANUP_ERROR'}
  $attempt=[pscustomobject]@{schemaVersion=1;kind='WB08_P2_METADATA_TIMING_ATTEMPT';run=$run;index=$index;status=$status;sample=$sample;timingResult=$timingResult;cleanup=$cleanup;error=$errorView;productStarts=0;uiaSamples=0}
  $attempts.Add($attempt)
  Write-P2TimingJson (Join-Path $Directory ('attempt-'+$index.ToString('00')+'.json')) $attempt
  if($status-cne'METADATA_TIMEOUT'-or!$cleanup.verified){break}
 }
 $last=$attempts[$attempts.Count-1]
 $result=[pscustomobject]@{schemaVersion=1;kind='WB08_P2_METADATA_TIMING_RESULT';run=$run;scope='READ_P2_NATIVE_METADATA_ONLY';status=$last.status;attempts=@($attempts.ToArray());sampleStarts=$sampleStarts;maxAttempts=3;limitReached=($attempts.Count-eq3-and$last.status-ceq'METADATA_TIMEOUT');productStarts=0;uiaSamples=0;context=$Operations.Context;network=$Operations.Network;startedUtc=$startedUtc;completedUtc=[DateTime]::UtcNow.ToString('o');error=$last.error;retainedResourceCount=$recovery.Count;roleClassificationIncluded=$false;ownerRunspaceIncluded=$false;nextP2Allowed=$false;nextStageAllowed=$false}
 Write-P2TimingJson (Join-Path $Directory 'result.json') $result;$result
}
function Invoke-P2MetadataTimingProbe([string]$Root,[string]$ManifestSha256){
 $ErrorActionPreference='Stop';$canWrite=$false;$context=$null;$network=@();$stage='ADMISSION'
 if($Root-cne'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-metadata-timing-20261118-01'-or![IO.Path]::IsPathRooted($Root)-or[IO.Path]::GetFullPath($Root)-cne$Root){throw 'P2_TIMING_CANONICAL_ROOT_REQUIRED'}
 try {
  $inputs=Read-P2TimingPinnedInputs $Root $ManifestSha256;$canWrite=$true
  $stage='CONTEXT';$context=Get-P2TimingContext;Assert-P2TimingContext $context
  $stage='NETWORK';$network=@(Get-NetAdapter -ErrorAction Stop|ForEach-Object{[pscustomobject]@{name=$_.Name;status=[string]$_.Status}});Assert-P2TimingNetwork $network
  $stage='SOURCE_SETUP';$definitions=@(foreach($name in @('recorder.ps1','provider.ps1','timing.ps1')){$text=$inputs.sources[$name];$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$t,[ref]$e);if($e.Count-or@($a.EndBlock.Statements|Where-Object{$_-isnot[Management.Automation.Language.FunctionDefinitionAst]}).Count){throw 'P2_TIMING_DEFINITIONS_ONLY'};$text})
  . ([scriptblock]::Create(($definitions-join"`n")))
  $null=Add-Type -TypeDefinition $inputs.sources['window-metadata.cs'] -Language CSharp -ErrorAction Stop
  $api=[Wb08.P2Recorder.NativeWindowMetadataApi]::new();$watch=[Diagnostics.Stopwatch]::StartNew();$core=${function:Invoke-P2TimingAttempt};$factory=${function:New-P2TimingProcess}
  $operations=@{NewProcess={& $factory}.GetNewClosure();Attempt={param($parameters)& $core @parameters}.GetNewClosure();Context=$context;Network=$network;ExpectedSession=[int]1;ProviderPath=(Join-Path $Root 'provider.ps1');WindowApi=$api;Clock={$watch.ElapsedMilliseconds}.GetNewClosure();Query={param($id,$properties)Get-CimInstance -ClassName Win32_Process -Filter ('ProcessId = '+$id) -Property $properties -ErrorAction Stop};Owner={param($c)Invoke-CimMethod -InputObject $c -MethodName GetOwner -ErrorAction Stop};Window={param($Api,$ProcessId)[Wb08.P2Recorder.WindowMetadataReader]::Read($Api,$ProcessId)}}
  $stage='MEASUREMENT';$result=Invoke-P2TimingOwnedSequence $Root $operations
  return $result
 }catch{
  if($stage-ceq'MEASUREMENT'){throw}
  $result=[pscustomobject]@{schemaVersion=1;kind='WB08_P2_METADATA_TIMING_RESULT';run='p2-metadata-timing-20261118-01';scope='READ_P2_NATIVE_METADATA_ONLY';status='BLOCKED';attempts=@();sampleStarts=0;maxAttempts=3;limitReached=$false;productStarts=0;uiaSamples=0;context=$context;network=$network;error=(Get-P2TimingSafeError $_ $stage 'TIMING_SETUP_BLOCKED');roleClassificationIncluded=$false;ownerRunspaceIncluded=$false;nextP2Allowed=$false;nextStageAllowed=$false}
  if($canWrite){Write-P2TimingJson (Join-Path $Root 'result.json') $result};return $result
 }
}

Invoke-P2MetadataTimingProbe $Root $ManifestSha256
