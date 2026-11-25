param([string]$SpecPath,[string]$RunDirectory,[string]$NodeExe,[switch]$UseEtw)
$ErrorActionPreference='Stop'
$toolDir=Join-Path $PSScriptRoot '../../../tools/wb08/b09'
. (Join-Path $toolDir 'capture-state.ps1')
. (Join-Path $toolDir 'process-recorder.ps1')
Import-B09ProcessRecorder
$spec=Get-Content -LiteralPath $SpecPath -Raw -Encoding UTF8|ConvertFrom-Json
$spec.accountSid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$install=Join-Path $RunDirectory 'synthetic-install'
$outside=Join-Path $RunDirectory 'outside-install'
foreach($p in @($install,$outside)+@($spec.roots)+@($spec.aclPaths)){[void][IO.Directory]::CreateDirectory($p)}
$provider=New-B09WindowsProvider
$tree=[B09RetainedProcessTree]::new()
$missingStop=[B09RetainedProcessTree]::new()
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
 $info.CreateNoWindow=$true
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
 if($UseEtw){$trace=[B09KernelProcessTrace]::new();$started=$trace.Started}else{$started=[DateTime]::UtcNow.ToFileTimeUtc()}
 $before=Get-B09BoundSnapshot -Spec $spec -Provider $provider -Phase before
 $first=Start-Cohort original
 $launches+=@($first)
 $original=Receive-Birth original $PID $install
 if($original.Pid -ne $first.Id){throw 'B09_SYNTHETIC_ROOT_PID'}
 $missingStop.BirthEvent($original.Pid,$original.FileTime,[uint32]$PID,0,0)
 Set-Marker start-host
 $hostProcess=Receive-Birth host $original.Pid $outside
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

 $second=Start-Cohort reopened
 $launches+=@($second)
 $reopened=Receive-Birth reopened $PID $install
 if($reopened.Pid -ne $second.Id){throw 'B09_SYNTHETIC_ROOT_PID'}
 Set-Marker start-helper
 $helper=Receive-Birth helper $reopened.Pid $outside
 Assert-ChildExit helper 259
 Add-StopWitness helper
 $newCall=Get-Now
 $reopenedClose=Get-Now
 Set-Marker exit-reopened
 Wait-RootExit $second
 Add-StopWitness reopened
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

 $bad=[B09RetainedProcessTree]::new()
 try {
  $fake=[B09RetainedProcessTree+Identity]::new([uint32]$PID,$started+1)
  $bad.BirthEvent($fake.Pid,$fake.FileTime,0,0,0)
  $badReport=ConvertTo-B09ProcessReport ($bad.Complete(@($fake),$started,$ended,0,[string[]]@())) $started $ended
 } finally {$bad.Dispose()}
 $missing=$missingStop.Complete(@($original),$started,$ended,0,[string[]]@())
 $missingReport=ConvertTo-B09ProcessReport $missing $started $ended
 Write-B09RecorderMessage ([ordered]@{report=$report;unpinned=$badReport;missingStop=$missingReport;before=$before;after=$after;drifted=$drifted;checkpoint=$checkpoint;
  frozenUtc=$frozen;created=$created;firstGrant=$firstGrant;prepared=$prepared;workerReceipt=$workerReceipt;cleaned=$cleaned;
  originalClose=$originalClose;reopenedClose=$reopenedClose;oldCall=$oldCall;newCall=$newCall;outsideVerified=$true;
  processes=[ordered]@{original=(ConvertTo-B09ProcessRef $original);host=(ConvertTo-B09ProcessRef $hostProcess);worker=(ConvertTo-B09ProcessRef $worker);
   reopened=(ConvertTo-B09ProcessRef $reopened);helper=(ConvertTo-B09ProcessRef $helper)}})
} finally {
 foreach($role in @('worker','host','original','helper','reopened')){Set-Marker ('exit-'+$role)}
 foreach($launch in $launches){[void]$launch.WaitForExit(5000);$launch.Dispose()}
 foreach($witness in $exitWitnesses.Values){$witness.process.Dispose()}
 if($null -ne $trace){$trace.Dispose()}
 $missingStop.Dispose()
 $tree.Dispose()
}
