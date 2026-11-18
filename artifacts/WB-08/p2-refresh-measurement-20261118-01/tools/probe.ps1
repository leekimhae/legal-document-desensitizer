param([Parameter(Mandatory=$true)][string]$Root,[Parameter(Mandatory=$true)][string]$ManifestSha256)
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'

function Get-P2RefreshSafeError($Record,[string]$Stage,[string]$Code){
 $e=$Record.Exception;if($null-eq$e-and$Record-is[Exception]){$e=$Record};$type=$null;$hr=$null;$native=$null
 if($null-ne$e){$type=$e.GetType().FullName;$hr=$e.HResult;if($e-is[ComponentModel.Win32Exception]){$native=$e.NativeErrorCode}}
 [pscustomobject]@{stage=$Stage;code=$Code;errorType=$type;hresult=$hr;nativeErrorCode=$native}
}
function Read-P2RefreshProperty($Object,[string]$Name){
 if($null-eq$Object){throw 'P2_REFRESH_PROPERTY_UNAVAILABLE'}
 if($Object-is[Collections.IDictionary]){if(!$Object.Contains($Name)){throw 'P2_REFRESH_PROPERTY_UNAVAILABLE'};return ,$Object[$Name]}
 $p=$Object.PSObject.Properties[$Name];if($null-eq$p){throw 'P2_REFRESH_PROPERTY_UNAVAILABLE'}
 return ,$p.GetType().GetProperty('Value').GetValue($p,$null)
}
function Assert-P2RefreshPlain([string]$Path){
 $item=Get-Item -LiteralPath $Path -Force -ErrorAction Stop;$first=$item
 while($null-ne$item){if($item.Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'P2_REFRESH_REPARSE'};$item=if($item.PSIsContainer){$item.Parent}else{$item.Directory}}
 $first
}
function Get-P2RefreshBytes([string]$Path){
 $item=Assert-P2RefreshPlain $Path;if($item.PSIsContainer){throw 'P2_REFRESH_FILE_REQUIRED'}
 $stream=[IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
 try{$bytes=New-Object byte[] $stream.Length;$at=0;while($at-lt$bytes.Length){$n=$stream.Read($bytes,$at,$bytes.Length-$at);if($n-le0){throw 'P2_REFRESH_SHORT_READ'};$at+=$n};return ,$bytes}finally{$stream.Dispose()}
}
function Get-P2RefreshSha([byte[]]$Bytes){
 $hash=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($hash.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}
}
function Write-P2RefreshJson([string]$Path,$Value){
 $null=Assert-P2RefreshPlain ([IO.Path]::GetDirectoryName($Path));$bytes=[Text.UTF8Encoding]::new($false,$true).GetBytes(($Value|ConvertTo-Json -Depth 20))
 $stream=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
}
function Read-P2RefreshPinnedInputs([string]$Directory,[string]$ManifestSha256){
 if($ManifestSha256-cnotmatch'^[a-f0-9]{64}$'){throw 'P2_REFRESH_MANIFEST_ARGUMENT'}
 $item=Assert-P2RefreshPlain $Directory;if(!$item.PSIsContainer){throw 'P2_REFRESH_DIRECTORY_REQUIRED'}
 $required=@('probe.ps1','observation.ps1','recorder.ps1','runner.ps1','provider.ps1','query-pin.cs','process-snapshot.cs','window-metadata.cs');$allowed=$required+@('manifest.json','remote-root-proof.json')
 $files=@(Get-ChildItem -LiteralPath $Directory -Force -ErrorAction Stop)
 if($files.Count-notin@(9,10)-or@($files|Where-Object{$_.PSIsContainer-or$_.Name-cnotin$allowed}).Count){throw 'P2_REFRESH_INITIAL_COLLISION'}
 foreach($file in $files){$null=Assert-P2RefreshPlain $file.FullName}
 $manifestBytes=Get-P2RefreshBytes (Join-Path $Directory 'manifest.json');if((Get-P2RefreshSha $manifestBytes)-cne$ManifestSha256){throw 'P2_REFRESH_MANIFEST_SHA'}
 $encoding=[Text.UTF8Encoding]::new($false,$true);$manifest=$encoding.GetString($manifestBytes)|ConvertFrom-Json
 if($manifest.schemaVersion-ne1-or$manifest.kind-cne'WB08_P2_REFRESH_MEASUREMENT_MANIFEST'-or$manifest.run-cne'p2-refresh-measurement-20261118-01'-or$manifest.files-isnot[array]-or$manifest.files.Count-ne8){throw 'P2_REFRESH_MANIFEST_SCHEMA'}
 $fixed=@{'recorder.ps1'='e2b9251dec1eee562b733d491f46fc6cef608a14f319addf5f822a096ff8d33d';'runner.ps1'='0bb5493c20660c88f5e9f40529d94e8ad571e6b888d894e708aa156b9bfc0573';'provider.ps1'='c926f90f71ae9549e1bf4396a3de455943109ae2caf29d041ab20e20445418f7';'query-pin.cs'='99a7b62709d06ffbe394d4b98f45a62b33d5f1f0279711d43d6a2f45d815694e';'process-snapshot.cs'='f1db60b92a4071585863fff7a1bc3a2431c6dfc6ca75fefdb943e9230a7e6a03';'window-metadata.cs'='4461e8efc27a9b7b09fb50f993196e31dfa75da63f9df1c7397bb82b19ae33ac'}
 $sources=@{};$index=0;foreach($pin in $manifest.files){
  if($pin.name-isnot[string]-or$pin.name-cne$required[$index++]-or$pin.name-cnotin$required-or$sources.ContainsKey($pin.name)-or($pin.bytes-isnot[int]-and$pin.bytes-isnot[long])-or$pin.bytes-lt0-or$pin.sha256-cnotmatch'^[a-f0-9]{64}$'){throw 'P2_REFRESH_MANIFEST_MEMBERS'}
  if($fixed.ContainsKey($pin.name)-and$pin.sha256-cne$fixed[$pin.name]){throw 'P2_REFRESH_FROZEN_SOURCE_PIN'}
  $bytes=Get-P2RefreshBytes (Join-Path $Directory $pin.name);if($bytes.Length-ne$pin.bytes-or(Get-P2RefreshSha $bytes)-cne$pin.sha256){throw 'P2_REFRESH_SOURCE_SHA'};$sources[$pin.name]=$encoding.GetString($bytes)
 }
 [pscustomobject]@{sources=$sources;manifestSha256=$ManifestSha256}
}
function Assert-P2RefreshContext($Context){
 if($Context.identity-cne'DESKTOP-NTBK127\小李'-or$Context.session-isnot[int]-or$Context.session-ne1-or$Context.elevated-isnot[bool]-or$Context.elevated-or$Context.psVersion-isnot[string]-or$Context.psVersion-notmatch'^5\.1\.'-or$Context.apartment-cne'STA'-or$Context.effectivePolicy-cne'Restricted'-or$null-ne$Context.processPolicy){throw 'P2_REFRESH_ORDINARY_CONTEXT_REQUIRED'}
 $scopes=@($Context.scopes);if($scopes.Count-ne5-or@($scopes|Where-Object{$_.policy-cne'Undefined'}).Count-or(@($scopes.scope|Sort-Object)-join',')-cne'CurrentUser,LocalMachine,MachinePolicy,Process,UserPolicy'){throw 'P2_REFRESH_POLICY_SCOPES_REQUIRED'}
 foreach($flag in @('noProfile','nonInteractive','sta','hidden','encodedCommand','noBypass')){if($Context.commandFlags[$flag]-isnot[bool]-or!$Context.commandFlags[$flag]){throw 'P2_REFRESH_COMMAND_FLAGS_REQUIRED'}}
}
function Get-P2RefreshContext {
 $identity=[Security.Principal.WindowsIdentity]::GetCurrent();$process=[Diagnostics.Process]::GetCurrentProcess()
 try{$principal=[Security.Principal.WindowsPrincipal]$identity;$line=[Environment]::CommandLine
  [pscustomobject]@{identity=$identity.Name;session=$process.SessionId;elevated=$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator);psVersion=$PSVersionTable.PSVersion.ToString();apartment=[Threading.Thread]::CurrentThread.GetApartmentState().ToString();effectivePolicy=(Get-ExecutionPolicy).ToString();processPolicy=$env:PSExecutionPolicyPreference;scopes=@(Get-ExecutionPolicy -List|ForEach-Object{[pscustomobject]@{scope=$_.Scope.ToString();policy=$_.ExecutionPolicy.ToString()}});commandFlags=@{noProfile=($line-match'(?i)-NoProfile\b');nonInteractive=($line-match'(?i)-NonInteractive\b');sta=($line-match'(?i)-STA\b');hidden=($line-match'(?i)-WindowStyle\s+Hidden\b');encodedCommand=($line-match'(?i)-EncodedCommand\b');noBypass=($line-notmatch'(?i)-(?:ExecutionPolicy|ep)\s+Bypass')}}
 }finally{$process.Dispose();$identity.Dispose()}
}
function Assert-P2RefreshNetwork($Rows){
 if($Rows-isnot[array]-or!$Rows.Count-or@($Rows|Where-Object{$_.status-cne'Disconnected'}).Count){throw 'P2_REFRESH_OFFLINE_REQUIRED'}
 $ethernet=@($Rows|Where-Object{$_.name-ceq'Ethernet0'});if($ethernet.Count-ne1-or$ethernet[0].status-cne'Disconnected'){throw 'P2_REFRESH_ETHERNET_REQUIRED'}
}
function Copy-P2RefreshFailure($Failure){
 if($null-eq$Failure){return $null}
 $safe=[ordered]@{};foreach($key in @('code','stage','pid','errorType','hresult','nativeErrorCode')){$safe[$key]=Read-P2RefreshProperty $Failure $key};[pscustomobject]$safe
}
function Copy-P2RefreshSummary($Value){
 if($null-eq$Value){return $null}
 $cleanup=Read-P2RefreshProperty $Value 'cleanup';$remaining=Read-P2RefreshProperty $cleanup 'remaining';$errors=Read-P2RefreshProperty $cleanup 'errors'
 $safeErrors=@(foreach($errorView in @($errors)){Copy-P2RefreshFailure $errorView})
 $ready=$null;if($Value-is[Collections.IDictionary]){if($Value.Contains('readyMs')){$ready=$Value.readyMs}}elseif($null-ne$Value.PSObject.Properties['readyMs']){$ready=Read-P2RefreshProperty $Value 'readyMs'}
 [pscustomobject]@{status=(Read-P2RefreshProperty $Value 'status');failure=(Copy-P2RefreshFailure (Read-P2RefreshProperty $Value 'failure'));frameCount=(Read-P2RefreshProperty $Value 'frameCount');stopped=(Read-P2RefreshProperty $Value 'stopped');readyMs=$ready;cleanup=[pscustomobject]@{verified=(Read-P2RefreshProperty $cleanup 'verified');checked=(Read-P2RefreshProperty $cleanup 'checked');remainingCount=$(if($null-eq$remaining){$null}else{@($remaining).Count});errors=$safeErrors}}
}
function Invoke-P2RefreshCycle([string]$ModuleRoot){
 $ErrorActionPreference='Stop';$state=$null;$provider=$null;$observation=$null;$original=$null;$startup=$null;$refreshed=$null;$stopped=$null;$errorView=$null;$stage='STARTUP';$retained=$false
 $calls=[ordered]@{warmup=0;initialize=0;startupReport=0;refresh=0;stop=0}
 try {
  $config=@{install='C:\PaddleCandidate-05\CaseRedactor-Paddle';account='DESKTOP-NTBK127\小李';session=[int]1;pollMs=20;maxGapMs=100;maxCallMs=100;maxCaptureMs=1500;maxFrames=50;maxPins=32;maxRecords=200}
  $state=New-P2RecorderState $config;$observation=New-P2RefreshMeasurementState;$state.refreshMeasurement=$observation
  $provider=New-P2NativeProvider -Config $config -Dependencies $null -ModuleRoot $ModuleRoot
  # Candidates are rejected before Pin by the observation transform; this guard must remain unreachable.
  $provider.Pin={throw 'P2_REFRESH_BASELINE_CANDIDATE'}
  $stage='METADATA_WARMUP';if($provider.MetadataWarmup-isnot[scriptblock]){throw 'P2_REFRESH_WARMUP_REQUIRED'}
  $calls.warmup++;$warm=& $provider.MetadataWarmup;if($warm-isnot[bool]-or!$warm){throw 'P2_REFRESH_WARMUP_UNPROVEN'}
  $stage='INITIALIZE';$calls.initialize++;Initialize-P2Recorder $state $provider
  # One original report includes startup's JSON clone. Later summaries do not repeat it.
  $stage='STARTUP_REPORT';$calls.startupReport++;$original=Get-P2RecorderReport $state
  if($state.status-ceq'READY'){$stage='READY_REFRESH';$calls.refresh++;Update-P2RecorderRunnerReady $state $provider;$refreshed=Copy-P2RefreshSummary $state}
 }catch{
  if($null-ne$state){Set-P2RecorderFailure $state 'RUNNER_STARTUP_UNPROVEN' $stage $_}
  $errorView=Get-P2RefreshSafeError $_ $stage 'REFRESH_CYCLE_BLOCKED'
 }finally{
  if($null-ne$state-and$null-ne$provider){try{$calls.stop++;Stop-P2Recorder $state $provider}catch{if($null-eq$errorView){$errorView=Get-P2RefreshSafeError $_ 'STOP' 'REFRESH_STOP_UNVERIFIED'}}}
  if($null-ne$state){$stopped=Copy-P2RefreshSummary $state}
  if($null-ne$original){$startup=Copy-P2RefreshSummary $original}
  if($null-ne$state-and$null-ne$provider-and($null-eq$stopped-or!$stopped.cleanup.verified)){$script:P2RefreshCycleRecovery=@{state=$state;provider=$provider};$retained=$true}
 }
 $safeObservation=$null;if($null-ne$observation){try{$safeObservation=Get-P2RefreshMeasurementReport $observation}catch{if($null-eq$errorView){$errorView=Get-P2RefreshSafeError $_ 'OBSERVATION_REPORT' 'REFRESH_OBSERVATION_UNVERIFIED'}}}
 $status='BLOCKED';if($null-ne$startup-and$startup.status-ceq'READY'-and$null-ne$refreshed-and$refreshed.status-ceq'READY'-and$null-eq$errorView-and$null-ne$stopped-and$null-eq$stopped.failure){$status='OBSERVED'}
 if($null-eq$stopped-or!$stopped.cleanup.verified){$status='CLEANUP_ERROR'}
 [pscustomobject]@{status=$status;startup=$startup;refreshed=$refreshed;stopped=$stopped;observation=$safeObservation;calls=[pscustomobject]$calls;error=$errorView;recoveryRetained=$retained}
}
function Invoke-P2RefreshOwnerRunspace($Sources,[string]$ModuleRoot){
 $ErrorActionPreference='Stop';$runspace=$null;$pipeline=$null;$cycle=$null;$errorView=$null;$completed=$false
 $cleanup=[ordered]@{pipelineDisposed=$false;runspaceClosed=$false;runspaceDisposed=$false;ownerResourcesVerified=$false;recorderVerified=$false;verified=$false}
 $helperNames=@('Get-P2RefreshSafeError','Read-P2RefreshProperty','Copy-P2RefreshFailure','Copy-P2RefreshSummary','Invoke-P2RefreshCycle')
 $helpers=@(foreach($name in $helperNames){'function '+$name+' {'+(Get-Command $name -CommandType Function).Definition+'}'})-join"`n"
 $worker={
  param($Sources,$ModuleRoot,$Helpers)
  $ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
  foreach($sourceName in @('observation.ps1','provider.ps1','runner.ps1')){
   $source=$Sources[$sourceName];$t=$null;$e=$null;$ast=[Management.Automation.Language.Parser]::ParseInput($source,[ref]$t,[ref]$e)
   if($e.Count-or@($ast.EndBlock.Statements|Where-Object{$_-isnot[Management.Automation.Language.FunctionDefinitionAst]}).Count){throw 'P2_REFRESH_DEFINITIONS_ONLY'}
   . ([scriptblock]::Create($source))
  }
  $instrumented=New-P2RefreshMeasurementRecorderSource $Sources['recorder.ps1']
  $t=$null;$e=$null;$ast=[Management.Automation.Language.Parser]::ParseInput($instrumented,[ref]$t,[ref]$e)
  if($e.Count-or@($ast.EndBlock.Statements|Where-Object{$_-isnot[Management.Automation.Language.FunctionDefinitionAst]}).Count){throw 'P2_REFRESH_RECORDER_DEFINITIONS_ONLY'}
  . ([scriptblock]::Create($instrumented))
  $units=@(foreach($name in @('query-pin.cs','process-snapshot.cs','window-metadata.cs')){$Sources[$name]})
  $usingRows=@(foreach($unit in $units){[regex]::Matches($unit,'(?m)^using [^;\r\n]+;')|ForEach-Object{$_.Value}});$using=($usingRows|Select-Object -Unique)-join"`n"
  $body=@(foreach($unit in $units){[regex]::Replace($unit,'(?m)^using [^;\r\n]+;','')})-join"`n"
  $null=Add-Type -TypeDefinition ($using+"`n"+$body) -Language CSharp -ErrorAction Stop
  . ([scriptblock]::Create($Helpers))
  Invoke-P2RefreshCycle $ModuleRoot
 }
 try {
  $runspace=[RunspaceFactory]::CreateRunspace();$runspace.ApartmentState='STA';$runspace.ThreadOptions='ReuseThread';$runspace.Open()
  $pipeline=[PowerShell]::Create();$pipeline.Runspace=$runspace
  $null=$pipeline.AddScript($worker.ToString()).AddArgument($Sources).AddArgument($ModuleRoot).AddArgument($helpers)
  $values=@($pipeline.Invoke());if($pipeline.HadErrors-or$values.Count-ne1){throw 'P2_REFRESH_OWNER_UNPROVEN'}
  $cycle=$values[0];$completed=$true
 }catch{$errorView=Get-P2RefreshSafeError $_ 'OWNER_RUNSPACE' 'REFRESH_OWNER_BLOCKED'}
 finally{
  $retainOwner=($null-ne$cycle-and$cycle.recoveryRetained-eq$true)
  if(!$retainOwner){
   if($null-ne$pipeline){try{$pipeline.Dispose();$cleanup.pipelineDisposed=$true}catch{if($null-eq$errorView){$errorView=Get-P2RefreshSafeError $_ 'PIPELINE_DISPOSE' 'REFRESH_OWNER_CLEANUP_UNVERIFIED'}}}else{$cleanup.pipelineDisposed=$true}
   if($null-ne$runspace){try{$runspace.Close();$cleanup.runspaceClosed=$true}catch{if($null-eq$errorView){$errorView=Get-P2RefreshSafeError $_ 'RUNSPACE_CLOSE' 'REFRESH_OWNER_CLEANUP_UNVERIFIED'}};try{$runspace.Dispose();$cleanup.runspaceDisposed=$true}catch{if($null-eq$errorView){$errorView=Get-P2RefreshSafeError $_ 'RUNSPACE_DISPOSE' 'REFRESH_OWNER_CLEANUP_UNVERIFIED'}}}else{$cleanup.runspaceClosed=$true;$cleanup.runspaceDisposed=$true}
  }
  $cleanup.ownerResourcesVerified=($cleanup.pipelineDisposed-and$cleanup.runspaceClosed-and$cleanup.runspaceDisposed)
  $cleanup.recorderVerified=($null-ne$cycle-and$null-ne$cycle.stopped-and$cycle.stopped.cleanup.verified-eq$true)
  $cleanup.verified=($cleanup.ownerResourcesVerified-and$cleanup.recorderVerified)
  if(!$cleanup.ownerResourcesVerified){if($null-eq$script:P2RefreshRecovery){$script:P2RefreshRecovery=[Collections.Generic.List[object]]::new()};$script:P2RefreshRecovery.Add(@{pipeline=$pipeline;runspace=$runspace})}
 }
 [pscustomobject]@{cycle=$cycle;owner=[pscustomobject]@{apartment='STA';threadOptions='ReuseThread';completed=$completed;recoveryRetained=(!$cleanup.ownerResourcesVerified)};cleanup=[pscustomobject]$cleanup;error=$errorView}
}
function Invoke-P2RefreshOwnedSequence([string]$Directory,$Operations){
 $ErrorActionPreference='Stop';$started=[DateTime]::UtcNow.ToString('o');$run='p2-refresh-measurement-20261118-01'
 Write-P2RefreshJson (Join-Path $Directory 'measurement.claim.json') ([ordered]@{schemaVersion=1;run=$run;maxMeasurements=1;scope='READY_REFRESH_ONLY';productStarts=0;uiaSamples=0;permits=0;utc=$started})
 $owned=$null;$errorView=$null;$measurements=0;$status='BLOCKED'
 try{$measurements=1;$owned=& $Operations.Observe $Operations.Sources $Directory;if($null-eq$owned-or$null-eq$owned.cycle){throw 'P2_REFRESH_RESULT_UNPROVEN'};$status=$owned.cycle.status;if($null-ne$owned.error){$errorView=$owned.error;$status='BLOCKED'};if(!$owned.cleanup.verified){$status='CLEANUP_ERROR'}}
 catch{$errorView=Get-P2RefreshSafeError $_ 'MEASUREMENT' 'REFRESH_MEASUREMENT_BLOCKED'}
 $result=[pscustomobject]@{schemaVersion=1;kind='WB08_P2_REFRESH_MEASUREMENT_RESULT';run=$run;scope='READY_REFRESH_ONLY';branch='NO_QUEUE_PERIODIC_TAIL';original07Branch='UNKNOWN';status=$status;measurements=$measurements;maxMeasurements=1;context=$Operations.Context;network=$Operations.Network;measurement=$(if($null-ne$owned){$owned.cycle}else{$null});owner=$(if($null-ne$owned){$owned.owner}else{$null});cleanup=$(if($null-ne$owned){$owned.cleanup}else{$null});error=$errorView;productStarts=0;uiaSamples=0;permits=0;nextP2Allowed=$false;nextStageAllowed=$false;startedUtc=$started;completedUtc=[DateTime]::UtcNow.ToString('o')}
 Write-P2RefreshJson (Join-Path $Directory 'result.json') $result;$result
}
function Invoke-P2RefreshMeasurementProbe([string]$Root,[string]$ManifestSha256){
 $ErrorActionPreference='Stop';$canWrite=$false;$context=$null;$network=@();$stage='ADMISSION'
 if($Root-cne'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-refresh-measurement-20261118-01'-or![IO.Path]::IsPathRooted($Root)-or[IO.Path]::GetFullPath($Root)-cne$Root){throw 'P2_REFRESH_CANONICAL_ROOT_REQUIRED'}
 try{
  $inputs=Read-P2RefreshPinnedInputs $Root $ManifestSha256;$canWrite=$true
  $stage='CONTEXT';$context=Get-P2RefreshContext;Assert-P2RefreshContext $context
  $stage='NETWORK';$network=@(Get-NetAdapter -ErrorAction Stop|ForEach-Object{[pscustomobject]@{name=$_.Name;status=[string]$_.Status}});Assert-P2RefreshNetwork $network
  $stage='MEASUREMENT';$owner=${function:Invoke-P2RefreshOwnerRunspace};$sources=$inputs.sources
  $operations=@{Context=$context;Network=$network;Sources=$sources;Observe=$owner}
  Invoke-P2RefreshOwnedSequence $Root $operations
 }catch{
  if($stage-ceq'MEASUREMENT'){throw}
  $result=[pscustomobject]@{schemaVersion=1;kind='WB08_P2_REFRESH_MEASUREMENT_RESULT';run='p2-refresh-measurement-20261118-01';scope='READY_REFRESH_ONLY';branch='NO_QUEUE_PERIODIC_TAIL';original07Branch='UNKNOWN';status='BLOCKED';measurements=0;maxMeasurements=1;context=$context;network=$network;measurement=$null;owner=$null;cleanup=$null;error=(Get-P2RefreshSafeError $_ $stage 'REFRESH_SETUP_BLOCKED');productStarts=0;uiaSamples=0;permits=0;nextP2Allowed=$false;nextStageAllowed=$false;startedUtc=$null;completedUtc=[DateTime]::UtcNow.ToString('o')}
  if($canWrite){Write-P2RefreshJson (Join-Path $Root 'result.json') $result};$result
 }
}

Invoke-P2RefreshMeasurementProbe $Root $ManifestSha256
