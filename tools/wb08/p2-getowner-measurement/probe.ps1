param([Parameter(Mandatory=$true)][string]$Root,[Parameter(Mandatory=$true)][string]$ManifestSha256)
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'

function Get-P2GetOwnerSafeError($Record,[string]$Stage,[string]$Code){
 $e=$Record.Exception;if($null-eq$e-and$Record-is[Exception]){$e=$Record};$type=$null;$hr=$null;$native=$null
 if($null-ne$e){
  $type=$e.GetType().FullName;if($type-cnotin@('System.InvalidOperationException','System.ArgumentException','System.ArgumentOutOfRangeException','System.ObjectDisposedException','System.TimeoutException','System.IO.IOException','System.UnauthorizedAccessException','System.ComponentModel.Win32Exception','System.Management.Automation.RuntimeException','System.Management.Automation.MethodInvocationException','System.Management.Automation.PropertyNotFoundException','Microsoft.Management.Infrastructure.CimException','Wb08.P2Recorder.QueryPinException')){$type='OTHER'}
  $value=$e.HResult;if($value-in@(-2147467259,-2147024891,-2147024809,-2146233079,-2146233087,-2146233088,-2146232798,-2146232800,-2146233083,-2147217406,-2147217405,-2147023728)){$hr=$value}
  if($e-is[ComponentModel.Win32Exception]){$value=$e.NativeErrorCode;if($value-in@(0,2,3,5,6,8,14,87,109,122,258,299,1314)){$native=$value}}
 }
 [pscustomobject]@{stage=$Stage;code=$Code;errorType=$type;hresult=$hr;nativeErrorCode=$native}
}
function Read-P2GetOwnerEntryProperty($Object,[string]$Name){
 if($null-eq$Object){throw 'P2_GETOWNER_PROPERTY_UNAVAILABLE'}
 if($Object-is[Collections.IDictionary]){if(!$Object.Contains($Name)){throw 'P2_GETOWNER_PROPERTY_UNAVAILABLE'};return ,$Object[$Name]}
 $p=$Object.PSObject.Properties[$Name];if($null-eq$p){throw 'P2_GETOWNER_PROPERTY_UNAVAILABLE'}
 return ,$p.GetType().GetProperty('Value').GetValue($p,$null)
}
function Assert-P2GetOwnerPlain([string]$Path){
 $item=Get-Item -LiteralPath $Path -Force -ErrorAction Stop;$first=$item
 while($null-ne$item){if($item.Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'P2_GETOWNER_REPARSE'};$item=if($item.PSIsContainer){$item.Parent}else{$item.Directory}}
 $first
}
function Get-P2GetOwnerBytes([string]$Path){
 $item=Assert-P2GetOwnerPlain $Path;if($item.PSIsContainer){throw 'P2_GETOWNER_FILE_REQUIRED'}
 $stream=[IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
 try{$bytes=New-Object byte[] $stream.Length;$at=0;while($at-lt$bytes.Length){$n=$stream.Read($bytes,$at,$bytes.Length-$at);if($n-le0){throw 'P2_GETOWNER_SHORT_READ'};$at+=$n};return ,$bytes}finally{$stream.Dispose()}
}
function Get-P2GetOwnerSha([byte[]]$Bytes){
 $hash=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($hash.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}
}
function Write-P2GetOwnerJson([string]$Path,$Value){
 $null=Assert-P2GetOwnerPlain ([IO.Path]::GetDirectoryName($Path));$bytes=[Text.UTF8Encoding]::new($false,$true).GetBytes(($Value|ConvertTo-Json -Depth 20))
 $stream=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
}
function Read-P2GetOwnerPinnedInputs([string]$Directory,[string]$ManifestSha256){
 if($ManifestSha256-cnotmatch'^[a-f0-9]{64}$'){throw 'P2_GETOWNER_MANIFEST_ARGUMENT'}
 $item=Assert-P2GetOwnerPlain $Directory;if(!$item.PSIsContainer){throw 'P2_GETOWNER_DIRECTORY_REQUIRED'}
 $required=@('probe.ps1','timing.ps1','query-pin.cs');$allowed=$required+@('manifest.json','remote-root-proof.json')
 $files=@(Get-ChildItem -LiteralPath $Directory -Force -ErrorAction Stop)
 if($files.Count-notin@(4,5)-or@($files|Where-Object{$_.PSIsContainer-or$_.Name-cnotin$allowed}).Count){throw 'P2_GETOWNER_INITIAL_COLLISION'}
 foreach($file in $files){$null=Assert-P2GetOwnerPlain $file.FullName}
 $manifestBytes=Get-P2GetOwnerBytes (Join-Path $Directory 'manifest.json');if((Get-P2GetOwnerSha $manifestBytes)-cne$ManifestSha256){throw 'P2_GETOWNER_MANIFEST_SHA'}
 $encoding=[Text.UTF8Encoding]::new($false,$true);$manifest=$encoding.GetString($manifestBytes)|ConvertFrom-Json
 if($manifest.schemaVersion-ne1-or$manifest.kind-cne'WB08_P2_GETOWNER_MEASUREMENT_MANIFEST'-or$manifest.run-cne'p2-getowner-measurement-20261119-01'-or$manifest.files-isnot[array]-or$manifest.files.Count-ne3){throw 'P2_GETOWNER_MANIFEST_SCHEMA'}
 $sources=@{};$index=0;foreach($pin in $manifest.files){
  if($pin.name-isnot[string]-or$pin.name-cne$required[$index++]-or$pin.name-cnotin$required-or$sources.ContainsKey($pin.name)-or($pin.bytes-isnot[int]-and$pin.bytes-isnot[long])-or$pin.bytes-lt0-or$pin.sha256-cnotmatch'^[a-f0-9]{64}$'){throw 'P2_GETOWNER_MANIFEST_MEMBERS'}
  if($pin.name-ceq'query-pin.cs'-and$pin.sha256-cne'99a7b62709d06ffbe394d4b98f45a62b33d5f1f0279711d43d6a2f45d815694e'){throw 'P2_GETOWNER_QUERY_PIN_SOURCE'}
  $bytes=Get-P2GetOwnerBytes (Join-Path $Directory $pin.name);if($bytes.Length-ne$pin.bytes-or(Get-P2GetOwnerSha $bytes)-cne$pin.sha256){throw 'P2_GETOWNER_SOURCE_SHA'};$sources[$pin.name]=$encoding.GetString($bytes)
 }
 [pscustomobject]@{sources=$sources;manifestSha256=$ManifestSha256}
}
function Assert-P2GetOwnerContext($Context){
 if($Context.identity-cne'DESKTOP-NTBK127\小李'-or$Context.session-isnot[int]-or$Context.session-ne1-or$Context.elevated-isnot[bool]-or$Context.elevated-or$Context.psVersion-isnot[string]-or$Context.psVersion-notmatch'^5\.1\.'-or$Context.apartment-cne'STA'-or$Context.effectivePolicy-cne'Restricted'-or$null-ne$Context.processPolicy){throw 'P2_GETOWNER_ORDINARY_CONTEXT_REQUIRED'}
 $scopes=@($Context.scopes);if($scopes.Count-ne5-or@($scopes|Where-Object{$_.policy-cne'Undefined'}).Count-or(@($scopes.scope|Sort-Object)-join',')-cne'CurrentUser,LocalMachine,MachinePolicy,Process,UserPolicy'){throw 'P2_GETOWNER_POLICY_SCOPES_REQUIRED'}
 foreach($flag in @('noProfile','nonInteractive','sta','hidden','encodedCommand','noBypass')){if($Context.commandFlags[$flag]-isnot[bool]-or!$Context.commandFlags[$flag]){throw 'P2_GETOWNER_COMMAND_FLAGS_REQUIRED'}}
}
function Get-P2GetOwnerContext {
 $identity=[Security.Principal.WindowsIdentity]::GetCurrent();$process=[Diagnostics.Process]::GetCurrentProcess()
 try{$principal=[Security.Principal.WindowsPrincipal]$identity;$line=[Environment]::CommandLine
  [pscustomobject]@{identity=$identity.Name;session=$process.SessionId;elevated=$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator);psVersion=$PSVersionTable.PSVersion.ToString();apartment=[Threading.Thread]::CurrentThread.GetApartmentState().ToString();effectivePolicy=(Get-ExecutionPolicy).ToString();processPolicy=$env:PSExecutionPolicyPreference;scopes=@(Get-ExecutionPolicy -List|ForEach-Object{[pscustomobject]@{scope=$_.Scope.ToString();policy=$_.ExecutionPolicy.ToString()}});commandFlags=@{noProfile=($line-match'(?i)-NoProfile\b');nonInteractive=($line-match'(?i)-NonInteractive\b');sta=($line-match'(?i)-STA\b');hidden=($line-match'(?i)-WindowStyle\s+Hidden\b');encodedCommand=($line-match'(?i)-EncodedCommand\b');noBypass=($line-notmatch'(?i)-(?:ExecutionPolicy|ep)\s+Bypass')}}
 }finally{$process.Dispose();$identity.Dispose()}
}
function Assert-P2GetOwnerNetwork($Rows){
 if($Rows-isnot[array]-or!$Rows.Count-or@($Rows|Where-Object{$_.status-cne'Disconnected'}).Count){throw 'P2_GETOWNER_OFFLINE_REQUIRED'}
 $ethernet=@($Rows|Where-Object{$_.name-ceq'Ethernet0'});if($ethernet.Count-ne1-or$ethernet[0].status-cne'Disconnected'){throw 'P2_GETOWNER_ETHERNET_REQUIRED'}
}
function New-P2GetOwnerProcess {
 $info=[Diagnostics.ProcessStartInfo]::new();$info.FileName='C:\Windows\System32\cmd.exe';$info.Arguments='/d /q /c "set /p WB08_GETOWNER_SAMPLE="';$info.UseShellExecute=$false;$info.CreateNoWindow=$true;$info.RedirectStandardInput=$true
 $process=[Diagnostics.Process]::new();$process.StartInfo=$info;$process
}
function Read-P2GetOwnerPinProof($Pin,$Life){
 if($Pin-isnot[Wb08.P2Recorder.QueryPin]-or!$Pin.IdentityVerified-or$Pin.IsClosed-or$Pin.Pid-ne$Life.pid-or$Pin.StartedUtc-cne$Life.startedUtc){throw 'P2_GETOWNER_PIN_IDENTITY_UNPROVEN'}
 $proof=$Pin.ExitProof()
 if($proof.Checked-isnot[bool]-or!$proof.Checked-or$proof.Exited-isnot[bool]){throw 'P2_GETOWNER_PIN_PROOF_UNPROVEN'}
 if($proof.Exited){if($proof.Source-cne'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE'-or$proof.ExitUtc-isnot[string]-or[DateTime]::Parse($proof.ExitUtc).ToUniversalTime()-lt[DateTime]::Parse($Life.startedUtc).ToUniversalTime()){throw 'P2_GETOWNER_PIN_EXIT_UNPROVEN'}}
 [pscustomobject]@{checked=$proof.Checked;exited=$proof.Exited;exitUtc=$proof.ExitUtc}
}
function Request-P2GetOwnerSampleExit($Pin,$Life){
 if($Life.exitAttempted){return $Life.exitResult};$Life.exitAttempted=$true
 $Life.exitResult=[pscustomobject]@{checked=$false;exited=$false;exitUtc=$null}
 try{$Life.process.StandardInput.Close();$Life.stdinClosed=$true}catch{$Life.errors.Add((& $Life.SafeError $_ 'STDIN_EOF' 'SAMPLE_STDIN_UNVERIFIED'))}
 try{
  $wait=$Life.process.WaitForExit(5000);$exited=$Life.process.HasExited
  if($wait-isnot[bool]-or!$wait-or$exited-isnot[bool]-or!$exited){throw 'P2_GETOWNER_SAMPLE_EXIT_UNVERIFIED'}
  $Life.processExitConfirmed=$true;$code=$Life.process.ExitCode;if($code-isnot[int]){throw 'P2_GETOWNER_SAMPLE_EXIT_CODE_UNPROVEN'};$Life.exitCode=$(if($code-in@(0,1)){$code}else{'OTHER'})
  if($null-ne$Pin){$proof=& $Life.ReadProof $Pin $Life;if(!$proof.checked-or!$proof.exited){throw 'P2_GETOWNER_PIN_EXIT_UNPROVEN'};$Life.pinExitConfirmed=$true;$Life.exitResult=$proof}
 }catch{$Life.errors.Add((& $Life.SafeError $_ 'WAIT_EXIT' 'SAMPLE_EXIT_UNVERIFIED'))}
 $Life.exitResult
}
function Close-P2GetOwnerSample($Process,$Pin,$Life,[bool]$StartAttempted){
 if($null-ne$Process-and$StartAttempted-and!$Life.exitAttempted){$null=Request-P2GetOwnerSampleExit $Pin $Life}
 $pinReleased=($null-eq$Pin);$wrapperDisposed=($null-eq$Process)
 if($null-ne$Pin){try{$Pin.Dispose();if(!$Pin.IsClosed){throw 'P2_GETOWNER_PIN_RELEASE_UNVERIFIED'};$pinReleased=$true}catch{$Life.errors.Add((Get-P2GetOwnerSafeError $_ 'PIN_RELEASE' 'SAMPLE_PIN_RELEASE_UNVERIFIED'))}}
 if($null-ne$Process){try{$Process.Dispose();$wrapperDisposed=$true}catch{$Life.errors.Add((Get-P2GetOwnerSafeError $_ 'WRAPPER_DISPOSE' 'SAMPLE_WRAPPER_DISPOSE_UNVERIFIED'))}}
 $verified=($pinReleased-and$wrapperDisposed-and$Life.errors.Count-eq0-and(!$StartAttempted-or($Life.stdinClosed-and$Life.processExitConfirmed)))
 if(!$pinReleased-or!$wrapperDisposed){if($null-eq$script:P2GetOwnerRecovery){$script:P2GetOwnerRecovery=[Collections.Generic.List[object]]::new()};$script:P2GetOwnerRecovery.Add(@{process=$(if(!$wrapperDisposed){$Process}else{$null});pin=$(if(!$pinReleased){$Pin}else{$null})})}
 [pscustomobject]@{verified=$verified;stdinClosed=$Life.stdinClosed;processExitConfirmed=$Life.processExitConfirmed;pinExitConfirmed=$Life.pinExitConfirmed;pinReleased=$pinReleased;wrapperDisposed=$wrapperDisposed;exitCode=$Life.exitCode;errors=@($Life.errors.ToArray());retainedResourceCount=([int](!$pinReleased)+[int](!$wrapperDisposed))}
}
function Read-P2GetOwnerCoreEnum($Object,[string]$Name,[string[]]$Allowed){
 $v=Read-P2GetOwnerEntryProperty $Object $Name;if($v-isnot[string]-or$v-cnotin$Allowed){throw 'P2_GETOWNER_CORE_SCHEMA'};$v
}
function Read-P2GetOwnerCoreNumber($Object,[string]$Name,[bool]$Nullable=$true){
 $v=Read-P2GetOwnerEntryProperty $Object $Name;if($null-eq$v-and$Nullable){return $null};if(($v-isnot[int]-and$v-isnot[long]-and$v-isnot[uint32])-or$v-lt0){throw 'P2_GETOWNER_CORE_SCHEMA'};$v
}
function Copy-P2GetOwnerCoreError($Raw){
 if($null-eq$Raw){return $null};$r=[ordered]@{}
 foreach($key in @('stage','code','errorType','hresult','cimStatusCode','cimNativeErrorCode')){
  $v=Read-P2GetOwnerEntryProperty $Raw $key
  if($null-ne$v){if($key-in@('hresult','cimStatusCode')){if($v-isnot[int]-and$v-isnot[long]-and$v-isnot[uint32]){throw 'P2_GETOWNER_CORE_SCHEMA'}}elseif($v-isnot[string]-or$v-cnotmatch'^[A-Za-z0-9_.]{1,128}$'){throw 'P2_GETOWNER_CORE_SCHEMA'}}
  $r[$key]=$v
 };[pscustomobject]$r
}
function Copy-P2GetOwnerCoreProof($Raw){
 if($null-eq$Raw){return $null};$checked=Read-P2GetOwnerEntryProperty $Raw 'checked';$exited=Read-P2GetOwnerEntryProperty $Raw 'exited';$utc=Read-P2GetOwnerEntryProperty $Raw 'exitUtc'
 if($checked-isnot[bool]-or($null-ne$exited-and$exited-isnot[bool])-or($null-ne$utc-and($utc-isnot[string]-or$utc-cnotmatch'^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{7}Z$'))){throw 'P2_GETOWNER_CORE_SCHEMA'}
 [pscustomobject]@{checked=$checked;exited=$exited;exitUtc=$utc;elapsedMs=(Read-P2GetOwnerCoreNumber $Raw 'elapsedMs');error=(Copy-P2GetOwnerCoreError (Read-P2GetOwnerEntryProperty $Raw 'error'))}
}
function Copy-P2GetOwnerCoreSample($Raw){
 $value=Read-P2GetOwnerEntryProperty $Raw 'returnValue';$type=Read-P2GetOwnerEntryProperty $Raw 'returnValueClrType'
 if($null-ne$value-and!(($value-is[uint32]-and$value-in@(0,2,3,8,9,21,22))-or($value-is[string]-and$value-ceq'OTHER'))){throw 'P2_GETOWNER_CORE_SCHEMA'}
 if($null-ne$type-and($type-isnot[string]-or$type-cnotmatch'^[A-Za-z0-9_.]{1,128}$')){throw 'P2_GETOWNER_CORE_SCHEMA'}
 [pscustomobject]@{status=(Read-P2GetOwnerCoreEnum $Raw 'status' @('NOT_RUN','OK','ERROR','SKIPPED'));before=(Copy-P2GetOwnerCoreProof (Read-P2GetOwnerEntryProperty $Raw 'before'));after=(Copy-P2GetOwnerCoreProof (Read-P2GetOwnerEntryProperty $Raw 'after'));lifetime=(Read-P2GetOwnerCoreEnum $Raw 'lifetime' @('ACTIVE_BRACKET','EXIT_OVERLAPS_CALL_OR_POSTCHECK','EXITED_BRACKET','UNPROVEN'));elapsedMs=(Read-P2GetOwnerCoreNumber $Raw 'elapsedMs');returnReadMs=(Read-P2GetOwnerCoreNumber $Raw 'returnReadMs');returnValue=$value;returnValueClrType=$type;error=(Copy-P2GetOwnerCoreError (Read-P2GetOwnerEntryProperty $Raw 'error'))}
}
function Copy-P2GetOwnerCoreResult($Raw){
 $schema=Read-P2GetOwnerEntryProperty $Raw 'schemaVersion';if($schema-isnot[int]-or$schema-ne1){throw 'P2_GETOWNER_CORE_SCHEMA'}
 $identity=Read-P2GetOwnerEntryProperty $Raw 'identity';$pidValue=Read-P2GetOwnerEntryProperty $identity 'pid';$birth=Read-P2GetOwnerEntryProperty $identity 'startedUtc'
 if($pidValue-isnot[int]-or$pidValue-le0-or($null-ne$birth-and($birth-isnot[string]-or$birth-cnotmatch'^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{7}Z$'))){throw 'P2_GETOWNER_CORE_SCHEMA'}
 $matched=[ordered]@{};foreach($key in @('queryPidMatched','queryBirthMatched')){$v=Read-P2GetOwnerEntryProperty $identity $key;if($null-ne$v-and$v-isnot[bool]){throw 'P2_GETOWNER_CORE_SCHEMA'};$matched[$key]=$v}
 $callsRaw=Read-P2GetOwnerEntryProperty $Raw 'calls';$calls=[ordered]@{};foreach($key in @('query','ownerActive','requestExit','ownerExited','checkLive')){$v=Read-P2GetOwnerCoreNumber $callsRaw $key $false;if($v-gt4-or($key-cne'checkLive'-and$v-gt1)){throw 'P2_GETOWNER_CORE_SCHEMA'};$calls[$key]=$v}
 $query=Read-P2GetOwnerEntryProperty $Raw 'query';$exit=Read-P2GetOwnerEntryProperty $Raw 'exit'
 [pscustomobject]@{schemaVersion=1;status=(Read-P2GetOwnerCoreEnum $Raw 'status' @('OBSERVED','PARTIAL','ERROR'));identity=[pscustomobject]@{pid=$pidValue;startedUtc=$birth;queryPidMatched=$matched.queryPidMatched;queryBirthMatched=$matched.queryBirthMatched};calls=[pscustomobject]$calls;query=[pscustomobject]@{status=(Read-P2GetOwnerCoreEnum $query 'status' @('NOT_RUN','OK','ERROR'));rowCount=(Read-P2GetOwnerCoreNumber $query 'rowCount');elapsedMs=(Read-P2GetOwnerCoreNumber $query 'elapsedMs');error=(Copy-P2GetOwnerCoreError (Read-P2GetOwnerEntryProperty $query 'error'))};active=(Copy-P2GetOwnerCoreSample (Read-P2GetOwnerEntryProperty $Raw 'active'));exit=[pscustomobject]@{status=(Read-P2GetOwnerCoreEnum $exit 'status' @('NOT_RUN','OK','ERROR'));elapsedMs=(Read-P2GetOwnerCoreNumber $exit 'elapsedMs');proof=(Copy-P2GetOwnerCoreProof (Read-P2GetOwnerEntryProperty $exit 'proof'));error=(Copy-P2GetOwnerCoreError (Read-P2GetOwnerEntryProperty $exit 'error'))};exited=(Copy-P2GetOwnerCoreSample (Read-P2GetOwnerEntryProperty $Raw 'exited'));totalMs=(Read-P2GetOwnerCoreNumber $Raw 'totalMs');firstError=(Copy-P2GetOwnerCoreError (Read-P2GetOwnerEntryProperty $Raw 'firstError'));exitSequence=(Read-P2GetOwnerCoreEnum $Raw 'exitSequence' @('NOT_REACHED','ACTIVE_TO_EXITED','EXITED_BEFORE_REQUEST','EXIT_UNPROVEN'))}
}
function Invoke-P2GetOwnerOwnedSequence([string]$Directory,$Operations){
 $ErrorActionPreference='Stop';$startedUtc=[DateTime]::UtcNow.ToString('o');$run='p2-getowner-measurement-20261119-01'
 Write-P2GetOwnerJson (Join-Path $Directory 'measurement.claim.json') ([ordered]@{schemaVersion=1;run=$run;maxMeasurements=1;scope='SAME_CMD_GETOWNER_PAIR';productStarts=0;uiaSamples=0;permits=0;utc=$startedUtc})
 $process=$null;$pin=$null;$sample=$null;$observation=$null;$startAttempted=$false;$sampleStarts=0;$coreAttempts=0;$errorView=$null;$status='BLOCKED'
 $life=@{process=$null;pid=$null;startedUtc=$null;exitAttempted=$false;exitResult=$null;stdinClosed=$false;processExitConfirmed=$false;pinExitConfirmed=$false;exitCode=$null;errors=[Collections.Generic.List[object]]::new();SafeError=${function:Get-P2GetOwnerSafeError};ReadProof=${function:Read-P2GetOwnerPinProof}}
 try{
  $process=& $Operations.NewProcess;$life.process=$process
  if($process-isnot[Diagnostics.Process]){throw 'P2_GETOWNER_TYPED_PROCESS_REQUIRED'}
  $info=$process.StartInfo;if($info.FileName-cne'C:\Windows\System32\cmd.exe'-or$info.Arguments-cne'/d /q /c "set /p WB08_GETOWNER_SAMPLE="'-or$info.UseShellExecute-or!$info.CreateNoWindow-or!$info.RedirectStandardInput){throw 'P2_GETOWNER_SAMPLE_COMMAND_REQUIRED'}
  $sampleStarts++;$startAttempted=$true;$ok=$process.Start();if($ok-isnot[bool]-or!$ok){throw 'P2_GETOWNER_SAMPLE_START_UNPROVEN'}
  $held=$process.Handle;if($held-isnot[IntPtr]-or$held-eq[IntPtr]::Zero){throw 'P2_GETOWNER_PROCESS_HANDLE_REQUIRED'}
  $id=$process.Id;$born=$process.StartTime;$session=$process.SessionId
  if($id-isnot[int]-or$id-le0-or$born-isnot[DateTime]-or$session-isnot[int]-or$session-ne1-or$process.HasExited){throw 'P2_GETOWNER_SAMPLE_IDENTITY_UNPROVEN'}
  $life.pid=$id;$life.startedUtc=$born.ToUniversalTime().ToString('o')
  $sample=[pscustomobject]@{pid=$id;startedUtc=$life.startedUtc;session=$session;pinSource=$null;pinIdentityVerified=$false}
  $pin=[Wb08.P2Recorder.QueryPin]::Acquire($Operations.QueryApi,$id)
  if(!$pin.IdentityVerified-or$pin.IsClosed-or$pin.Pid-ne$id-or$pin.StartedUtc-cne$life.startedUtc){throw 'P2_GETOWNER_PIN_IDENTITY_UNPROVEN'}
  $sample.pinSource='OPEN_PROCESS_QUERY_LIMITED_SYNCHRONIZE';$sample.pinIdentityVerified=$true
  $proof=${function:Read-P2GetOwnerPinProof};$exitFunction=${function:Request-P2GetOwnerSampleExit}
  $check={param($p)& $proof $p $life}.GetNewClosure();$request={param($p)& $exitFunction $p $life}.GetNewClosure()
  $parameters=@{ProcessId=$id;StartedUtc=$life.startedUtc;Pin=$pin;Query=$Operations.Query;Owner=$Operations.Owner;CheckLive=$check;RequestExit=$request;Clock=$Operations.Clock}
  $coreAttempts++;$raw=& $Operations.Attempt @parameters;$observation=Copy-P2GetOwnerCoreResult $raw
  if($observation.status-ceq'OBSERVED'-and$observation.calls.ownerActive-eq1-and$observation.calls.ownerExited-eq1-and$life.pinExitConfirmed){$status='OBSERVED'}
  if($null-ne$observation.firstError){$errorView=$observation.firstError}
 }catch{
  $e=$_.Exception;for($i=0;$i-lt9-and$null-ne$e;$i++){if($e-is[Wb08.P2Recorder.QueryPinException]){$recovered=$e.TakeRecoveryPin();if($null-ne$recovered){$pin=$recovered};break};$e=$e.InnerException}
  if($null-eq$errorView){$errorView=Get-P2GetOwnerSafeError $_ 'MEASUREMENT' 'GETOWNER_SAMPLE_OR_SOURCE_BLOCKED'}
 }finally{$cleanup=Close-P2GetOwnerSample $process $pin $life $startAttempted}
 if(!$cleanup.verified){$status='CLEANUP_ERROR'}
 $measurement=[pscustomobject]@{sample=$sample;observation=$observation;sampleStarts=$sampleStarts;coreAttempts=$coreAttempts}
 $result=[pscustomobject]@{schemaVersion=1;kind='WB08_P2_GETOWNER_MEASUREMENT_RESULT';run=$run;scope='SAME_CMD_GETOWNER_PAIR';status=$status;measurements=$coreAttempts;maxMeasurements=1;context=$Operations.Context;network=$Operations.Network;measurement=$measurement;owner=$null;cleanup=$cleanup;error=$errorView;productStarts=0;uiaSamples=0;permits=0;nextP2Allowed=$false;nextStageAllowed=$false;startedUtc=$startedUtc;completedUtc=[DateTime]::UtcNow.ToString('o')}
 Write-P2GetOwnerJson (Join-Path $Directory 'result.json') $result;$result
}
function Invoke-P2GetOwnerMeasurementProbe([string]$Root,[string]$ManifestSha256){
 $ErrorActionPreference='Stop';$canWrite=$false;$context=$null;$network=@();$stage='ADMISSION'
 if($Root-cne'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-getowner-measurement-20261119-01'-or![IO.Path]::IsPathRooted($Root)-or[IO.Path]::GetFullPath($Root)-cne$Root){throw 'P2_GETOWNER_CANONICAL_ROOT_REQUIRED'}
 try{
  $inputs=Read-P2GetOwnerPinnedInputs $Root $ManifestSha256;$canWrite=$true
  $stage='CONTEXT';$context=Get-P2GetOwnerContext;Assert-P2GetOwnerContext $context
  $stage='NETWORK';$network=@(Get-NetAdapter -ErrorAction Stop|ForEach-Object{[pscustomobject]@{name=$_.Name;status=[string]$_.Status}});Assert-P2GetOwnerNetwork $network
  $stage='SOURCE_SETUP';$source=$inputs.sources['timing.ps1'];$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput($source,[ref]$t,[ref]$e)
  if($e.Count-or@($a.EndBlock.Statements|Where-Object{$_-isnot[Management.Automation.Language.FunctionDefinitionAst]}).Count){throw 'P2_GETOWNER_DEFINITIONS_ONLY'}
  . ([scriptblock]::Create($source))
  $null=Add-Type -TypeDefinition $inputs.sources['query-pin.cs'] -Language CSharp -ErrorAction Stop
  $watch=[Diagnostics.Stopwatch]::StartNew()
  $operations=@{NewProcess=${function:New-P2GetOwnerProcess};Attempt=${function:Invoke-P2GetOwnerTimingAttempt};QueryApi=[Wb08.P2Recorder.NativeQueryApi]::new();Context=$context;Network=$network;Clock={$watch.ElapsedMilliseconds}.GetNewClosure();Query={param($id,$properties)Get-CimInstance -ClassName Win32_Process -Filter ('ProcessId = '+$id) -Property $properties -OperationTimeoutSec 5 -ErrorAction Stop};Owner={param($row)Invoke-CimMethod -InputObject $row -MethodName GetOwner -OperationTimeoutSec 5 -ErrorAction Stop}}
  $stage='MEASUREMENT';Invoke-P2GetOwnerOwnedSequence $Root $operations
 }catch{
  if($stage-ceq'MEASUREMENT'){throw}
  $cleanup=[pscustomobject]@{verified=$true;stdinClosed=$false;processExitConfirmed=$false;pinExitConfirmed=$false;pinReleased=$true;wrapperDisposed=$true;exitCode=$null;errors=@();retainedResourceCount=0}
  $result=[pscustomobject]@{schemaVersion=1;kind='WB08_P2_GETOWNER_MEASUREMENT_RESULT';run='p2-getowner-measurement-20261119-01';scope='SAME_CMD_GETOWNER_PAIR';status='BLOCKED';measurements=0;maxMeasurements=1;context=$context;network=$network;measurement=$null;owner=$null;cleanup=$cleanup;error=(Get-P2GetOwnerSafeError $_ $stage 'GETOWNER_SETUP_BLOCKED');productStarts=0;uiaSamples=0;permits=0;nextP2Allowed=$false;nextStageAllowed=$false;startedUtc=$null;completedUtc=[DateTime]::UtcNow.ToString('o')}
  if($canWrite){Write-P2GetOwnerJson (Join-Path $Root 'result.json') $result};$result
 }
}

Invoke-P2GetOwnerMeasurementProbe $Root $ManifestSha256
