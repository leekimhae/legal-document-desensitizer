param(
 [Parameter(Mandatory=$true)][string]$ModuleRoot,
 [ValidateSet('live','new','exit')][string]$Scenario='live',
 [ValidateRange(1,288)][int]$Count=1,
 [ValidateRange(0,288)][int]$Priming=0,
 [int]$SyntheticGapMs=0,
 [switch]$WarmupTiming
)
$ErrorActionPreference='Stop'
$principal=[Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if($PSVersionTable.PSVersion.Major-ne5-or$PSVersionTable.PSVersion.Minor-ne1-or
   [Threading.Thread]::CurrentThread.ApartmentState-ne'STA'-or
   $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'FIXTURE_REQUIRES_NON_ELEVATED_WINDOWS_POWERSHELL_51_STA'}
. (Join-Path $ModuleRoot 'recorder.ps1')
. (Join-Path $ModuleRoot 'provider.ps1')

function Measure-NativeExitFrame($Run,$Provider,$Config,$Observe,[string]$Case,[int]$GapMs){
 $child=[Diagnostics.Process]::new()
 $child.StartInfo=$Run.StartInfo
 $Observe.ms=@{}
 $Observe.lastBirthLeadMs=$null
 $Observe.lastExitLeadMs=$null
 $Observe.frameworkExitLeadMs=$null
 $Observe.proofPath=$null
 $state=New-P2RecorderState $Config
 $failure=$null
 $total=$preExit=$null
 $started=$false
 try{
  $started=$child.Start()
  if(!$started){throw 'FIXTURE_CMD_NOT_STARTED'}
  $Observe.child=$child
  $Observe.targetPid=$child.Id
  $Observe.scenario=$Case
  if($Case-ne'new'){if($child.StandardOutput.ReadLine()-cne'READY'){throw 'FIXTURE_CMD_NOT_READY'}}
  $state.captureStart=& $Provider.Clock
  $start=[Diagnostics.Stopwatch]::GetTimestamp()
  try{
   Read-P2RecorderFrame $state $Provider
   $preExit=([Diagnostics.Stopwatch]::GetTimestamp()-$start)*$Run.TickMs
   if($GapMs){$state.lastFrame=$state.lastClock-$GapMs}
   Update-P2RecorderExits $state $Provider
  }catch{
   $total=([Diagnostics.Stopwatch]::GetTimestamp()-$start)*$Run.TickMs
   Set-P2RecorderFailure $state 'CAPTURE_UNPROVEN' $state.stage $_ $state.activePid
   $reason=$state.failure.reasonCode
   # Decode only exact constant throws for the archived version, which has no EXIT reason code.
   if($null-eq$reason-and$_.Exception.Message-cin@('P2_RECORDER_POLL_LAGGED','P2_RECORDER_CALL_LAGGED','P2_RECORDER_CAPTURE_DEADLINE','P2_PROVIDER_EXIT_CLOCK_INVALID','P2_PROVIDER_EXIT_FUTURE','P2_PROVIDER_EXIT_UNAVAILABLE','P2_RECORDER_EXIT_UNAVAILABLE')){
    $reason=$_.Exception.Message
   }
   $failure=[pscustomobject]@{stage=$state.failure.stage;exitSubstage=$state.failure.exitSubstage;exitOperation=$state.failure.exitOperation;reasonCode=$reason;fieldCode=$state.failure.fieldCode}
  }
  if($null-eq$total){$total=([Diagnostics.Stopwatch]::GetTimestamp()-$start)*$Run.TickMs}
  $records=@($state.records.ToArray())
  $snapshot=$records | Where-Object kind -CEQ 'SNAPSHOT' | Select-Object -First 1
  $pin=$records | Where-Object kind -CEQ 'PIN' | Select-Object -First 1
  $meta=$records | Where-Object kind -CEQ 'METADATA' | Select-Object -First 1
  $exit=$records | Where-Object kind -CEQ 'EXIT_CHECK' | Select-Object -First 1
  Stop-P2Recorder $state $Provider
  $node=if($state.nodes.Count-eq1){$state.nodes[0]}
  $pinAt=$metaAt=$exitAt=$null
  if($pin){$pinAt=$pin.atMs-$snapshot.atMs}
  if($meta){$metaAt=$meta.atMs-$snapshot.atMs}
  if($exit){$exitAt=$exit.atMs-$snapshot.atMs}
  [pscustomobject]@{
   scenario=$Case;totalMs=$total;preExitMs=$preExit;snapshotMs=$Observe.ms.Snapshot;pinMs=$Observe.ms.Pin;metadataMs=$Observe.ms.Metadata;exitMs=$Observe.ms.Exit;utcNowMs=$Observe.ms.UtcNow;transitionMs=$Observe.ms.Transition
   sinceSnapshotAtPinMs=$pinAt;sinceSnapshotAtMetadataMs=$metaAt;sinceSnapshotAtExitMs=$exitAt
   birthLeadMs=$Observe.lastBirthLeadMs;exitLeadMs=$Observe.lastExitLeadMs;frameworkExitLeadMs=$Observe.frameworkExitLeadMs;proofPath=$Observe.proofPath
   exited=$node.exited;verified=$state.cleanup.verified;exitChecked=($null-ne$exit);failure=$failure
   exactFiletimeUtc=($Case-ceq'exit'-and$node.exited-eq$true-and
    $node.exitUtc-ceq$child.ExitTime.ToUniversalTime().ToString('o',[Globalization.CultureInfo]::InvariantCulture))
  }
 }finally{
  try{if(!$state.stopped){Stop-P2Recorder $state $Provider}}
  finally{
   try{if($started-and!$child.HasExited){$child.StandardInput.WriteLine('done');if(!$child.WaitForExit(3000)){throw 'FIXTURE_CMD_NOT_REAPED'}}}finally{$child.Dispose()}
  }
 }
}

$root=Join-Path ([IO.Path]::GetTempPath()) ('wb08-p2-exit-'+[guid]::NewGuid().ToString('N'))
$null=[IO.Directory]::CreateDirectory($root)
$account=[Security.Principal.WindowsIdentity]::GetCurrent().Name
$current=[Diagnostics.Process]::GetCurrentProcess()
try{$session=$current.SessionId}finally{$current.Dispose()}
$config=@{install=$root;account=$account;session=$session;pollMs=20;maxGapMs=100;maxCallMs=100;maxCaptureMs=1500;maxFrames=50;maxPins=32;maxRecords=200}
try{
 [IO.File]::WriteAllText((Join-Path $root 'start-portable.cmd'),"@echo off`r`necho READY`r`nset /p fixture=`r`nexit /b 0`r`n",[Text.Encoding]::ASCII)
 $startInfo=[Diagnostics.ProcessStartInfo]::new((Join-Path $env:SystemRoot 'System32\cmd.exe'),'/d /c start-portable.cmd')
 $startInfo.WorkingDirectory=$root
 $startInfo.UseShellExecute=$false
 $startInfo.CreateNoWindow=$true
 $startInfo.RedirectStandardInput=$true
 $startInfo.RedirectStandardOutput=$true
 $tickMs=1000.0/[Diagnostics.Stopwatch]::Frequency
 $run=@{StartInfo=$startInfo;TickMs=$tickMs}
 $provider=New-P2NativeProvider $config -ModuleRoot $ModuleRoot
 $warmupSegments=$null
 $warmStart=[Diagnostics.Stopwatch]::GetTimestamp()
 $warmed=if($WarmupTiming){& $provider.MetadataWarmup ([ref]$warmupSegments)}else{& $provider.MetadataWarmup}
 $warmMs=([Diagnostics.Stopwatch]::GetTimestamp()-$warmStart)*$tickMs
 $warmRemaining=& $provider.Remaining
 if(!$warmed-or!$warmRemaining.complete-or$warmRemaining.remaining.Count-or$warmRemaining.errors.Count){throw 'FIXTURE_WARMUP_LEAK'}
 $observe=@{targetPid=0;ms=@{}}
 foreach($method in @('Snapshot','Pin','Metadata','Exit','UtcNow')){
  $original=$provider[$method]
  $provider[$method]={
   $callArgs=$args
   if($method-ceq'Exit'-and$observe.scenario-ceq'exit'){
    $transition=[Diagnostics.Stopwatch]::GetTimestamp()
    $observe.child.StandardInput.WriteLine('done')
    if(!$observe.child.WaitForExit(3000)){throw 'FIXTURE_CMD_EXIT_TIMEOUT'}
    $observe.ms.Transition=([Diagnostics.Stopwatch]::GetTimestamp()-$transition)*$tickMs
   }
   $start=[Diagnostics.Stopwatch]::GetTimestamp()
   if($method-ceq'Exit'){$before=[DateTime]::UtcNow}
   try{$result=& $original @callArgs}
   finally{
    $observe.ms[$method]=([Diagnostics.Stopwatch]::GetTimestamp()-$start)*$tickMs
    if($method-ceq'Exit'-and$observe.scenario-ceq'exit'){
     $after=[DateTime]::UtcNow
     $observe.frameworkExitLeadMs=($observe.child.ExitTime.ToUniversalTime()-$after).TotalMilliseconds
    }
   }
   if($method-ceq'Snapshot'){
    # Keep the real enumeration and row audit, while excluding any other processes from pin acquisition.
    foreach($row in $result.rows){if($row.pid-ne$observe.targetPid-and$row.name-in@('cmd.exe','electron.exe')){$row.name='fixture-excluded.exe'}}
   }
   if($method-ceq'Exit'){
    $pin=$callArgs[0]
    $styles=[Globalization.DateTimeStyles]::RoundtripKind
    $culture=[Globalization.CultureInfo]::InvariantCulture
    $observe.lastBirthLeadMs=([DateTime]::ParseExact($pin.StartedUtc,'o',$culture,$styles)-$before).TotalMilliseconds
    if($result.exited){
     $exitValue=[DateTime]::ParseExact($result.exitUtc,'o',$culture,$styles)
     $checkValue=[DateTime]::ParseExact($result.checkedUtc,'o',$culture,$styles)
     $observe.lastExitLeadMs=($exitValue-$checkValue).TotalMilliseconds
    }
    $observe.proofPath=if($result.exited){'EXITED'}else{'LIVE'}
   }
   $result
  }.GetNewClosure()
 }
 $baseline=New-P2RecorderState $config
 Initialize-P2Recorder $baseline $provider
 if($baseline.status-cne'READY'){throw ('FIXTURE_BASELINE_BLOCKED_'+$baseline.failure.stage)}
 $rows=@(for($i=0;$i-lt($Priming+$Count);$i++){
  $case=if($Count-eq1){$Scenario}else{@('live','new','exit')[$i%3]}
  $sample=Measure-NativeExitFrame $run $provider $config $observe $case $SyntheticGapMs
  if($i-ge$Priming){$sample}
 })
 [pscustomobject]@{warmMs=$warmMs;warmupSegments=$warmupSegments;warmupRemaining=$warmRemaining.remaining.Count;rows=$rows} | ConvertTo-Json -Depth 8 -Compress
}finally{
 [IO.File]::Delete((Join-Path $root 'start-portable.cmd'))
 [IO.Directory]::Delete($root)
}
