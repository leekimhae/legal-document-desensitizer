param([string]$SpecPath,[string]$RunDirectory,[string]$NodeExe,[switch]$UseEtw,[ValidateSet('codec','control','session')][string]$Probe)
$ErrorActionPreference='Stop'
$toolDir=Join-Path $PSScriptRoot '../../../tools/wb08/b09'
. (Join-Path $toolDir 'capture-state.ps1')
. (Join-Path $toolDir 'process-recorder.ps1')
Import-B09ProcessRecorder
if($Probe -eq 'control'){
 try{[void][B09KernelProcessTrace]::ReadControlLine(1);throw 'B09_EXPECTED_TEST_TIMEOUT'}
 catch{if($_.Exception.GetBaseException().Message -cne 'B09_RECORDER_FINISH_TIMEOUT'){throw}}
 'B09_RECORDER_FINISH_TIMEOUT'
 exit 0
}
if($Probe -eq 'session'){
 $query=[B09KernelProcessTrace].GetMethod('SessionAbsent',[Reflection.BindingFlags]'NonPublic,Static')
 if(!$query.Invoke($null,@())){throw 'B09_ETW_SESSION_REMAINS'}
 'ABSENT'
 exit 0
}
if($Probe -eq 'codec'){
 $decode=[B09KernelProcessTrace].GetMethod('Decode',[Reflection.BindingFlags]'NonPublic,Static')
 function Read-Layout([uint16]$EventId,[byte]$Version,[byte[]]$Bytes){
  $p=[Runtime.InteropServices.Marshal]::AllocHGlobal($Bytes.Length)
  try{
   [Runtime.InteropServices.Marshal]::Copy($Bytes,0,$p,$Bytes.Length)
   $decode.Invoke($null,[object[]]@($EventId,$Version,$p,$Bytes.Length))
  }finally{[Runtime.InteropServices.Marshal]::FreeHGlobal($p)}
 }
 function Assert-BadLayout([uint16]$EventId,[byte]$Version,[byte[]]$Bytes,[string]$Code){
  try{[void](Read-Layout $EventId $Version $Bytes);throw 'B09_TEST_EXPECTED_DECODER_FAILURE'}
  catch{if($_.Exception.GetBaseException().Message -cne $Code){throw}}
 }
 $born=[DateTime]::UtcNow.ToFileTimeUtc()
 $schemas=@{}
 foreach($id in 1,2){
  $lastVersion=if($id -eq 1){4}else{2}
  for($v=0;$v -le $lastVersion;$v++){
   $sequenced=($id -eq 1 -and $v -ge 3) -or ($id -eq 2 -and $v -eq 2)
   $mem=[IO.MemoryStream]::new()
   $w=[IO.BinaryWriter]::new($mem)
   try{
    $names=@('ProcessID');$w.Write([uint32]60)
    if($sequenced){$names+='ProcessSequenceNumber';$w.Write([uint64]4294967301)}
    $names+='CreateTime';$w.Write([long]$born)
    if($id -eq 1){
     $names+='ParentProcessID';$w.Write([uint32]30)
     if($sequenced){$names+='ParentProcessSequenceNumber';$w.Write([uint64]4294967299)}
     $names+='SessionID';$w.Write([uint32]429)
     if($v -ge 1){$names+='Flags';$w.Write([uint32]1)}
     if($sequenced){
      $names+=@('ProcessTokenElevationType','ProcessTokenIsElevated','MandatoryLabel')
      $w.Write([uint32]3);$w.Write([uint32]0)
      $w.Write([byte[]]@(1,1,0,0,0,0,0,16,0,32,0,0))
     }
     $names+='ImageName';$w.Write([Text.Encoding]::Unicode.GetBytes("synthetic.exe`0"))
     if($v -ge 2){
      $names+=@('ImageChecksum','TimeDateStamp','PackageFullName','PackageRelativeAppId')
      $w.Write([uint32]5);$w.Write([uint32]6);$w.Write([uint32]0)
     }
     if($v -eq 4){$names+='SecurityMitigations';$w.Write([uint32]7)}
    }else{
     $names+=@('ExitTime','ExitCode','TokenElevationType','HandleCount','CommitCharge','CommitPeak')
     $w.Write([long]($born+234));$w.Write([int]-1073741510)
     $w.Write([uint32]1);$w.Write([uint32]10);$w.Write([uint64]11);$w.Write([uint64]12)
     if($v -ge 1){
      $names+=@('CPUCycleCount','ReadOperationCount','WriteOperationCount','ReadTransferKiloBytes','WriteTransferKiloBytes','HardFaultCount')
      $w.Write([uint64]13);foreach($n in 14..18){$w.Write([uint32]$n)}
     }
     $names+='ImageName';$w.Write([Text.Encoding]::ASCII.GetBytes("synthetic.exe`0"))
    }
    $bytes=$mem.ToArray()
   }finally{$w.Dispose()}
   $row=Read-Layout $id $v $bytes
   $sequence=if($sequenced){4294967301}else{0}
   if($row.Pid -ne 60 -or $row.Born -ne $born -or $row.Sequence -ne $sequence){throw 'B09_TEST_DECODE_IDENTITY'}
   if($id -eq 1){
    $parentSeq=if($sequenced){4294967299}else{0}
    if($row.ParentPid -ne 30 -or $row.ParentSequence -ne $parentSeq){throw 'B09_TEST_DECODE_PARENT'}
   }elseif($row.Exit -ne ($born+234) -or $row.ExitCode -ne -1073741510){throw 'B09_TEST_DECODE_EXIT'}
   Assert-BadLayout $id $v $bytes[0..($bytes.Length-2)] 'B09_ETW_EVENT_SCHEMA'
   Assert-BadLayout $id 255 $bytes 'B09_ETW_EVENT_SCHEMA'
   [Array]::Clear($bytes,0,4)
   Assert-BadLayout $id $v $bytes 'B09_ETW_EVENT_DECODE'
   $schema=@(foreach($name in $names){
    $kind=switch($name){
     {$_ -in 'CreateTime','ExitTime'}{'FILETIME';break}
     {$_ -in 'ProcessSequenceNumber','ParentProcessSequenceNumber','CommitCharge','CommitPeak','CPUCycleCount'}{'UInt64';break}
     'MandatoryLabel'{'SID';break}
     'ImageName'{if($id -eq 1){'UnicodeString'}else{'AnsiString'};break}
     {$_ -in 'PackageFullName','PackageRelativeAppId'}{'UnicodeString';break}
     default{'UInt32'}
    }
    "$name=win:$kind"
   })
   $schemas["$id-$v"]=$schema -join ','
  }
 }
 $meta=[Diagnostics.Eventing.Reader.ProviderMetadata]::new('Microsoft-Windows-Kernel-Process')
 $checked=0
 try{
  foreach($event in ($meta.Events | Where-Object {$_.Id -in 1,2})){
   $fields=([xml]$event.Template).DocumentElement.ChildNodes
   $actual=@(foreach($field in $fields){"$($field.name)=$($field.inType)"}) -join ','
   if($actual -cne $schemas["$($event.Id)-$($event.Version)"]){throw 'B09_TEST_REGISTERED_PROVIDER_LAYOUT'}
   $checked++
  }
 }finally{$meta.Dispose()}
 if($checked -lt 2){throw 'B09_TEST_REGISTERED_PROVIDER_MISSING'}
 Write-B09RecorderMessage @{synthetic=$schemas.Count;registered=$checked}
 exit 0
}
$spec=Get-Content -LiteralPath $SpecPath -Raw -Encoding UTF8|ConvertFrom-Json
$spec.accountSid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$install=Join-Path $RunDirectory 'synthetic-install'
$outside=Join-Path $RunDirectory 'outside-install'
foreach($p in @($install,$outside)+@($spec.roots)+@($spec.aclPaths)){[void][IO.Directory]::CreateDirectory($p)}
$provider=New-B09WindowsProvider
$tree=[B09RetainedProcessTree]::new()
$missingStop=[B09RetainedProcessTree]::new()
$pidReuse=[B09RetainedProcessTree]::new()
$trace=$null
$launches=@()
$exitWitnesses=@{}
function Get-MarkerPath([string]$Name) {Join-Path $RunDirectory ($Name+'.json')}
function Set-Marker([string]$Name) {[IO.File]::WriteAllText((Get-MarkerPath $Name),'{}')}
function Read-Marker([string]$Name) {
 $file=Get-MarkerPath $Name
 $watch=[Diagnostics.Stopwatch]::StartNew()
 while(![IO.File]::Exists($file)){
  if($watch.ElapsedMilliseconds -gt 5000){throw ('B09_SYNTHETIC_MARKER_'+$Name)}
  Start-Sleep -Milliseconds 5
 }
 Get-Content -LiteralPath $file -Raw -Encoding UTF8|ConvertFrom-Json
}
function Get-Now {[DateTime]::UtcNow.ToString('o')}
function Start-Cohort([string]$Role) {
 $script=Join-Path $PSScriptRoot 'wb08-b09-real-tree.mjs'
 $info=[Diagnostics.ProcessStartInfo]::new($NodeExe,('"'+$script+'" "'+$RunDirectory+'" '+$Role))
 $info.UseShellExecute=$false
 # Share PowerShell's console so Windows does not add a conhost child to each root.
 $info.CreateNoWindow=$false
 $info.WorkingDirectory=$install
 [Diagnostics.Process]::Start($info)
}
function Receive-Birth([string]$Role,[uint32]$Parent,[string]$WorkingDirectory) {
 $child=Read-Marker $Role
 if($child.ppid -ne $Parent -or $child.cwd -ine $WorkingDirectory){throw 'B09_SYNTHETIC_PARENT_OR_PATH'}
 $identity=[B09RetainedProcessTree]::GetIdentity([uint32]$child.pid)
 if(!$UseEtw){
  $tree.BirthEvent($identity.Pid,$identity.FileTime,$Parent,0,0)
  $witness=[Diagnostics.Process]::GetProcessById($child.pid)
  $null=$witness.Handle
  $exitWitnesses[$Role]=@{process=$witness;identity=$identity}
 }
 $identity
}
function Get-CohortProcesses([uint32[]]$MemberIds) {
 # The root is first. Include every child of every member, even unmarked children.
 $parents=foreach($id in $MemberIds){"ParentProcessId=$id"}
 $filter="ProcessId=$($MemberIds[0]) OR "+($parents -join ' OR ')
 foreach($row in (Get-CimInstance Win32_Process -Filter $filter -Property ProcessId,ParentProcessId,Name)){
  [ordered]@{pid=$row.ProcessId;parentPid=$row.ParentProcessId;name=$row.Name}
 }
}
function Wait-RootExit($Process) {
 if(!$Process.WaitForExit(5000) -or $Process.ExitCode -ne 0){throw 'B09_SYNTHETIC_ROOT_EXIT'}
}
function Assert-ChildExit([string]$Role,[int]$Code) {
 Set-Marker ('exit-'+$Role)
 if((Read-Marker ('reaped-'+$Role)).code -ne $Code){throw 'B09_SYNTHETIC_CHILD_EXIT'}
}
function Add-StopWitness([string]$Role) {
 if($UseEtw){return}
 $row=$exitWitnesses[$Role]
 if(!$row.process.HasExited){throw 'B09_SYNTHETIC_WITNESS_RUNNING'}
 $tree.StopEvent($row.identity.Pid,$row.identity.FileTime,0,$row.process.ExitTime.ToFileTimeUtc(),$row.process.ExitCode)
}

try {
 $frozen=Get-Now
 if($UseEtw){
  $trace=[B09KernelProcessTrace]::new()
  $started=$trace.Started
  try{
   $duplicate=[B09KernelProcessTrace]::new()
   $duplicate.Dispose()
   throw 'B09_TEST_DUPLICATE_SESSION_ALLOWED'
  }catch{if($_.Exception.GetBaseException().Message -cne 'B09_ETW_START_183'){throw}}
 }else{$started=[DateTime]::UtcNow.ToFileTimeUtc()}
 $before=Get-B09BoundSnapshot -Spec $spec -Provider $provider -Phase before
 $first=Start-Cohort original
 $launches+=@($first)
 $original=Receive-Birth original $PID $install
 if($original.Pid -ne $first.Id){throw 'B09_SYNTHETIC_ROOT_PID'}
 $missingStop.BirthEvent($original.Pid,$original.FileTime,[uint32]$PID,0,0)
 Set-Marker start-host
 $hostProcess=Receive-Birth host $original.Pid $outside
 # A later instance of the same PID must never take an earlier child. Also
 # keep a contradictory sequence to exercise fail-closed in-lifetime binding.
 $pidReuse.BirthEvent($original.Pid,$original.FileTime,[uint32]$PID,100,99)
 $pidReuse.BirthEvent($hostProcess.Pid,$hostProcess.FileTime,$original.Pid,101,900)
 $created=Get-Now
 $target=$spec.dynamicAclPaths[0]
 [void][IO.Directory]::CreateDirectory($target)
 # Establish the synthetic DACL first: writing an inherited DACL can set
 # AUTO_INHERITED even after removing the test ACE. The protected baseline
 # lets the fixture exercise a byte-for-byte restoration on the same file ID.
 $setupAcl=[IO.Directory]::GetAccessControl($target)
 $setupAcl.SetAccessRuleProtection($true,$true)
 [IO.Directory]::SetAccessControl($target,$setupAcl)
 $checkpoint=Get-B09AclCheckpoint -Spec $spec -JobId $spec.jobs[0].jobId -Provider $provider
 Start-Sleep -Milliseconds 30
 $firstGrant=Get-Now
 $expectedAcl=[IO.Directory]::GetAccessControl($target)
 $changedAcl=[IO.Directory]::GetAccessControl($target)
 $sid=[Security.Principal.SecurityIdentifier]::new($spec.jobs[0].sid)
 $changedAcl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,'Read','Allow'))
 [IO.Directory]::SetAccessControl($target,$changedAcl)
 $prepared=Get-Now
 $oldCall=Get-Now
 Set-Marker start-worker
 $worker=Receive-Birth worker $hostProcess.Pid $outside
 $liveProcesses=@(Get-CohortProcesses @($original.Pid,$hostProcess.Pid,$worker.Pid))
 Assert-ChildExit worker 7
 Add-StopWitness worker
 $workerReceipt=Get-Now
 $cleaned=Get-Now
 Assert-ChildExit host 0
 Add-StopWitness host
 $originalClose=Get-Now
 Set-Marker exit-original
 Wait-RootExit $first
 Add-StopWitness original
 $originalExit=$first.ExitTime.ToFileTimeUtc()
 $pidReuse.StopEvent($original.Pid,$original.FileTime,100,$originalExit,0)

 $second=Start-Cohort reopened
 $launches+=@($second)
 $reopened=Receive-Birth reopened $PID $install
 if($reopened.Pid -ne $second.Id){throw 'B09_SYNTHETIC_ROOT_PID'}
 Set-Marker start-helper
 $helper=Receive-Birth helper $reopened.Pid $outside
 $liveProcesses+=@(Get-CohortProcesses @($reopened.Pid,$helper.Pid))
 Assert-ChildExit helper 259
 Add-StopWitness helper
 $newCall=Get-Now
 $reopenedClose=Get-Now
 Set-Marker exit-reopened
 Wait-RootExit $second
 Add-StopWitness reopened
 $pidReuse.BirthEvent($original.Pid,$reopened.FileTime,[uint32]$PID,900,99)
 $pidReuse.BirthEvent($helper.Pid,$helper.FileTime,$original.Pid,901,900)
 Start-Sleep -Milliseconds 30
 $drifted=Get-B09BoundSnapshot -Spec $spec -Provider $provider -Phase after
 $restoredAcl=[IO.Directory]::GetAccessControl($target)
 $restoredAcl.RemoveAccessRuleSpecific([Security.AccessControl.FileSystemAccessRule]::new($sid,'Read','Allow'))
 [IO.Directory]::SetAccessControl($target,$restoredAcl)
 if([IO.Directory]::GetAccessControl($target).Sddl -cne $expectedAcl.Sddl){throw 'B09_SYNTHETIC_ACL_RESTORE'}
 $after=Get-B09BoundSnapshot -Spec $spec -Provider $provider -Phase after
 [B09RetainedProcessTree+Identity[]]$roots=@($original,$reopened)
 if($UseEtw){$result=$trace.Finish($roots);$ended=$trace.Ended}
 else{$ended=[DateTime]::UtcNow.ToFileTimeUtc();$result=$tree.Complete($roots,$started,$ended,0,[string[]]@())}
 $report=ConvertTo-B09ProcessReport $result $started $ended
 if($UseEtw){
  $trace.Dispose()
  $query=[B09KernelProcessTrace].GetMethod('SessionAbsent',[Reflection.BindingFlags]'NonPublic,Static')
  if(!$query.Invoke($null,@())){throw 'B09_ETW_SESSION_REMAINS'}
 }
 $reuseReport=ConvertTo-B09ProcessReport ($pidReuse.Complete(@($original),$started,$ended,0,[string[]]@())) $started $ended

 # Check an actual rename under a pinned root, then force checkpoint failure
 # at its second target and confirm the first target was released.
 $scope=$spec.roots[0]
 $moved=$scope+'-moved'
 $binding=& $provider.BindRoots @($scope)
 try {
  $blocked=$false
  try{[IO.Directory]::Move($scope,$moved)}catch [IO.IOException]{$blocked=$true}
  if(!$blocked){[IO.Directory]::Move($moved,$scope);throw 'B09_TEST_ROOT_RENAME_ALLOWED'}
  $missingPath=Join-Path $scope 'does-not-exist'
  try{[void]$binding.ReadCheckpoint(@($target,$missingPath));throw 'B09_TEST_CHECKPOINT_ACCEPTED_MISSING_TARGET'}
  catch{if($_.Exception.GetBaseException() -isnot [ComponentModel.Win32Exception]){throw}}
  [IO.Directory]::Move($target,($target+'-moved'))
  [IO.Directory]::Move(($target+'-moved'),$target)
  $originalFile=Join-Path $scope 'test-file.txt'
  $hardLink=Join-Path $scope 'linked-file.txt'
  [IO.File]::WriteAllText($originalFile,'synthetic')
  $null=New-Item -ItemType HardLink -Path $hardLink -Target $originalFile
  try{[void]$binding.ReadCheckpoint(@($target,$hardLink));throw 'B09_TEST_CHECKPOINT_ACCEPTED_HARD_LINK'}
  catch{if($_.Exception.GetBaseException().Message -cne 'B09_HARD_LINK'){throw}}
  $reparse=Join-Path $scope 'linked-directory'
  $null=New-Item -ItemType Junction -Path $reparse -Target $target
  try{[void]$binding.ReadCheckpoint(@($target,$reparse));throw 'B09_TEST_CHECKPOINT_ACCEPTED_REPARSE'}
  catch{if($_.Exception.GetBaseException().Message -cne 'B09_REPARSE'){throw}}
 }finally{& $provider.ReleaseRoots $binding}
 [IO.Directory]::Move($scope,$moved)
 [IO.Directory]::Move($moved,$scope)

 $bad=[B09RetainedProcessTree]::new()
 try {
  $fake=[B09RetainedProcessTree+Identity]::new([uint32]$PID,$started+1)
  $bad.BirthEvent($fake.Pid,$fake.FileTime,0,0,0)
  $badReport=ConvertTo-B09ProcessReport ($bad.Complete(@($fake),$started,$ended,0,[string[]]@())) $started $ended
 } finally {$bad.Dispose()}
 $missing=$missingStop.Complete(@($original),$started,$ended,0,[string[]]@())
 $missingReport=ConvertTo-B09ProcessReport $missing $started $ended
 $retained=[B09RetainedProcessTree].GetField('births',[Reflection.BindingFlags]'Instance,NonPublic')
 $rows=@($retained.GetValue($missingStop).Values)
 if($rows.Count -ne 1 -or $null -eq $rows[0].Handle -or $rows[0].Handle.IsClosed){throw 'B09_TEST_MISSING_RETAINED_HANDLE'}
 $missingStop.Dispose()
 if(!$rows[0].Handle.IsClosed){throw 'B09_TEST_RETAINED_HANDLE_LEAK'}
 Write-B09RecorderMessage ([ordered]@{report=$report;unpinned=$badReport;missingStop=$missingReport;reuse=$reuseReport;before=$before;after=$after;drifted=$drifted;checkpoint=$checkpoint;
  frozenUtc=$frozen;created=$created;firstGrant=$firstGrant;prepared=$prepared;workerReceipt=$workerReceipt;cleaned=$cleaned;
  originalClose=$originalClose;reopenedClose=$reopenedClose;oldCall=$oldCall;newCall=$newCall;outsideVerified=$true;pinChecks=$true;
  liveProcesses=$liveProcesses;processes=[ordered]@{original=(ConvertTo-B09ProcessRef $original);host=(ConvertTo-B09ProcessRef $hostProcess);worker=(ConvertTo-B09ProcessRef $worker);
   reopened=(ConvertTo-B09ProcessRef $reopened);helper=(ConvertTo-B09ProcessRef $helper)}})
} finally {
 foreach($role in @('worker','host','original','helper','reopened')){Set-Marker ('exit-'+$role)}
 foreach($launch in $launches){[void]$launch.WaitForExit(5000);$launch.Dispose()}
 foreach($witness in $exitWitnesses.Values){$witness.process.Dispose()}
 if($null -ne $trace){$trace.Dispose()}
 $pidReuse.Dispose()
 $missingStop.Dispose()
 $tree.Dispose()
}
