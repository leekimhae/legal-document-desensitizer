# Windows PowerShell 5.1, x64. A standalone observer with stdin control;
# dot-sourcing loads only functions. This tool never launches target processes.
function Import-B09ProcessRecorder {
 if(-not ('B09RetainedProcessTree' -as [type])){
  Add-Type -Path @((Join-Path $PSScriptRoot 'process-recorder.cs'),(Join-Path $PSScriptRoot 'kernel-process-trace.cs')) -ErrorAction Stop
 }
}
function ConvertTo-B09ProcessRef($Identity) {
 if($null -eq $Identity){return $null}
 [ordered]@{pid=$Identity.Pid;startedUtc=$Identity.StartedUtc}
}
function ConvertTo-B09ProcessReport($Result,[long]$Started,[long]$Ended) {
 $sequence=0
 $events=@(foreach($item in $Result.Events){
  $sequence++
  $source=if($item.Kind -ceq 'start'){'PROCESS_START_EVENT'}else{'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE'}
  [ordered]@{kind=$item.Kind;process=(ConvertTo-B09ProcessRef $item.Process);parent=(ConvertTo-B09ProcessRef $item.Parent);utc=$item.Utc;source=$source;exitCode=$item.ExitCode;seq=$sequence}
 })
 $raw=ConvertTo-Json -InputObject $events -Depth 10 -Compress
 $hash=[Security.Cryptography.SHA256]::Create()
 try{$digest=[BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($raw))).Replace('-','').ToLowerInvariant()}
 finally{$hash.Dispose()}
 [ordered]@{
  coverage=[ordered]@{source='PROCESS_EVENTS_AND_RETAINED_HANDLES';startedUtc=[B09RetainedProcessTree]::Utc($Started);endedUtc=[B09RetainedProcessTree]::Utc($Ended);droppedEvents=$Result.DroppedEvents;errors=@($Result.Errors);rawEventCount=$events.Count;rawEventSha256=$digest}
  processEvents=$events
  remainingProcesses=@(foreach($item in $Result.Remaining){ConvertTo-B09ProcessRef $item})
 }
}
function Write-B09RecorderMessage($Message) {
 [Console]::WriteLine((ConvertTo-Json -InputObject $Message -Depth 20 -Compress))
}
function Invoke-B09ProcessRecorder {
 $ErrorActionPreference='Stop'
 $trace=$null
 try {
  Import-B09ProcessRecorder
  $trace=[B09KernelProcessTrace]::new()
  Write-B09RecorderMessage ([ordered]@{event='ready';startedUtc=[B09RetainedProcessTree]::Utc($trace.Started)})
  $line=[Console]::ReadLine()
  if($null -eq $line -or $line.Length -gt 16384){throw 'B09_RECORDER_CONTROL'}
  $control=ConvertFrom-Json -InputObject $line
  if($control.event -cne 'finish' -or @($control.roots).Count -lt 1 -or @($control.roots).Count -gt 32){throw 'B09_RECORDER_CONTROL'}
  $roots=@(foreach($root in $control.roots){
   if(($root.pid -isnot [int] -and $root.pid -isnot [long]) -or $root.pid -lt 1 -or $root.pid -gt [uint32]::MaxValue -or
      $root.startedUtc -cnotmatch '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{7}Z$'){throw 'B09_RECORDER_ROOT'}
   [B09RetainedProcessTree+Identity]::new([uint32]$root.pid,[string]$root.startedUtc)
  })
  $result=$trace.Finish([B09RetainedProcessTree+Identity[]]$roots)
  $report=ConvertTo-B09ProcessReport $result $trace.Started $trace.Ended
  Write-B09RecorderMessage ([ordered]@{event='report';report=$report})
  if($report.coverage.droppedEvents -or $report.coverage.errors.Count -or $report.remainingProcesses.Count){return 1}
  return 0
 } catch {
  $code=$_.Exception.GetBaseException().Message
  if($code -cnotmatch '^B09_[A-Z0-9_]+$'){$code='B09_RECORDER_FAILURE'}
  Write-B09RecorderMessage ([ordered]@{event='error';code=$code;coverage=[ordered]@{source='PROCESS_EVENTS_AND_RETAINED_HANDLES';startedUtc=$null;endedUtc=$null;droppedEvents=0;errors=@($code);rawEventCount=0;rawEventSha256=$null}})
  return 1
 } finally {if($null -ne $trace){$trace.Dispose()}}
}
if($MyInvocation.InvocationName -cne '.') {exit (Invoke-B09ProcessRecorder)}
