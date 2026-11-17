$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
# Administrative task metadata only. Loading this file performs no operation.
function Read-P2FourthZeroStartProperty($Object,[string]$Name,[switch]$Optional) {
 if($null-eq$Object){throw 'P2_ZERO_START_PROPERTY_REQUIRED'}
 if($Object-is[Collections.IDictionary]) {
  if(!$Object.Contains($Name)){if($Optional){return $null};throw 'P2_ZERO_START_PROPERTY_REQUIRED'}
  return ,$Object[$Name]
 }
 $property=$Object.PSObject.Properties[$Name]
 if($null-eq$property){if($Optional){return $null};throw 'P2_ZERO_START_PROPERTY_REQUIRED'}
 return ,$property.Value
}
function Test-P2FourthZeroStartCount($Value) {
 (($Value-is[int]-or$Value-is[long]-or$Value-is[uint32]-or$Value-is[uint64])-and$Value-eq0)
}
function Get-P2FourthZeroStartTextSha([string]$Text) {
 $hash=[Security.Cryptography.SHA256]::Create()
 try {([BitConverter]::ToString($hash.ComputeHash([Text.UTF8Encoding]::new($false).GetBytes($Text)))).Replace('-','').ToLowerInvariant()}
 finally {$hash.Dispose()}
}
function Invoke-P2FourthZeroStartTaskCleanup($Result,[string]$ExpectedArgumentSha,$Dependencies) {
 $ErrorActionPreference='Stop';$stage='RESULT';$taskName='WB08-P2-READINESS-DIAG-20261117-04'
 try {
  if($ExpectedArgumentSha-cnotmatch'^[a-f0-9]{64}$'){throw 'ARGUMENT_PIN'}
  foreach($name in @('GetTask','GetTaskInfo','ExportTask','WriteXml','Unregister','RemainingTasks')){if((Read-P2FourthZeroStartProperty $Dependencies $name)-isnot[scriptblock]){throw 'DEPENDENCY'}}
  if((Read-P2FourthZeroStartProperty $Result 'schemaVersion')-ne1-or(Read-P2FourthZeroStartProperty $Result 'kind')-cne'WB08_P2_READINESS_DIAGNOSTIC_RESULT'-or(Read-P2FourthZeroStartProperty $Result 'run')-cne'p2-readiness-diag-20261117-04'-or(Read-P2FourthZeroStartProperty $Result 'status')-cne'FAIL'){throw 'RESULT_BINDING'}
  foreach($name in @('starts','samples')){if(!(Test-P2FourthZeroStartCount (Read-P2FourthZeroStartProperty $Result $name))){throw 'START_BUDGET'}}
  foreach($name in @('anchor','recorder')){if($null-ne(Read-P2FourthZeroStartProperty $Result $name)){throw 'PROCESS_EVIDENCE'}}
  foreach($name in @('pin','runner','guiPin','guiProvider','launchLineage','verdict')){if($null-ne(Read-P2FourthZeroStartProperty $Result $name -Optional)){throw 'PROCESS_EVIDENCE'}}
  foreach($name in @('forceUsed','caseCreated','businessReplayed','fullR4PassClaimed','nextRoundAllowed','functionalAcceptance','formalAcceptance','distributionAllowed','productionReady')){$flag=Read-P2FourthZeroStartProperty $Result $name;if($flag-isnot[bool]-or$flag){throw 'RESULT_SCOPE'}}
  $firstError=Read-P2FourthZeroStartProperty $Result 'error'
  if((Read-P2FourthZeroStartProperty $firstError 'stage')-cne'PROTECTION_BEFORE'){throw 'FIRST_ERROR'}
  $close=Read-P2FourthZeroStartProperty $Result 'close'
  if((Read-P2FourthZeroStartProperty $close 'status')-cne'NOT_STARTED'-or!(Test-P2FourthZeroStartCount (Read-P2FourthZeroStartProperty $close 'closeCalls'))){throw 'CLOSE_SCOPE'}
  foreach($name in @('normalCloseRequested','forceUsed','remainingChecked')){$flag=Read-P2FourthZeroStartProperty $close $name;if($flag-isnot[bool]-or$flag){throw 'CLOSE_SCOPE'}}
  foreach($name in @('anchor','before','exitProof','error','remainingError')){if($null-ne(Read-P2FourthZeroStartProperty $close $name)){throw 'CLOSE_SCOPE'}}
  foreach($name in @('remaining','errors')){$rows=Read-P2FourthZeroStartProperty $close $name;if($rows-isnot[array]-or$rows.Count-ne0){throw 'CLOSE_SCOPE'}}
  $caller=Read-P2FourthZeroStartProperty $Result 'callerCleanup';$verified=Read-P2FourthZeroStartProperty $caller 'verified';$errors=Read-P2FourthZeroStartProperty $caller 'errors'
  if($verified-isnot[bool]-or!$verified-or!(Test-P2FourthZeroStartCount (Read-P2FourthZeroStartProperty $caller 'wrapperRemainingCount'))-or$errors-isnot[array]-or$errors.Count-ne0){throw 'CALLER_CLEANUP'}
  $stage='TASK'
  $task=& $Dependencies.GetTask $taskName;$info=& $Dependencies.GetTaskInfo $taskName
  if((Read-P2FourthZeroStartProperty $task 'TaskName')-cne$taskName-or(Read-P2FourthZeroStartProperty $task 'State')-cne'Ready'-or!(Test-P2FourthZeroStartCount (Read-P2FourthZeroStartProperty $info 'LastTaskResult'))){throw 'TASK_BINDING'}
  $taskPath=Read-P2FourthZeroStartProperty $task 'TaskPath';if($taskPath-isnot[string]-or$taskPath-cne'\'){throw 'TASK_PATH'}
  $principal=Read-P2FourthZeroStartProperty $task 'Principal'
  if((Read-P2FourthZeroStartProperty $principal 'RunLevel')-cne'Limited'-or(Read-P2FourthZeroStartProperty $principal 'LogonType')-cne'Interactive'-or(Read-P2FourthZeroStartProperty $principal 'UserId')-cnotin@('DESKTOP-NTBK127\小李','小李','S-1-5-21-2495684262-3924623351-999977332-1001')){throw 'TASK_PRINCIPAL'}
  $actions=Read-P2FourthZeroStartProperty $task 'Actions';if($actions-isnot[array]-or$actions.Count-ne1){throw 'TASK_ACTIONS'}
  $execute=Read-P2FourthZeroStartProperty $actions[0] 'Execute';$arguments=Read-P2FourthZeroStartProperty $actions[0] 'Arguments'
  if($execute-isnot[string]-or!$execute.Equals('C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe',[StringComparison]::OrdinalIgnoreCase)-or$arguments-isnot[string]-or(Get-P2FourthZeroStartTextSha $arguments)-cne$ExpectedArgumentSha){throw 'TASK_ARGUMENTS'}
  $stage='EXPORT';$xml=& $Dependencies.ExportTask $taskName
  if($xml-isnot[string]-or[string]::IsNullOrWhiteSpace($xml)){throw 'XML_REQUIRED'}
  $xmlSha=Get-P2FourthZeroStartTextSha $xml
  $stage='WRITE_XML';$written=& $Dependencies.WriteXml $xml $xmlSha
  if($written-isnot[bool]-or!$written){throw 'XML_WRITE_UNVERIFIED'}
  $stage='UNREGISTER';$removed=& $Dependencies.Unregister $taskName
  if($removed-isnot[bool]-or!$removed){throw 'UNREGISTER_UNVERIFIED'}
  $stage='REMAINING';$remaining=& $Dependencies.RemainingTasks $taskName
  if($remaining-isnot[array]-or$remaining.Count-ne0){throw 'REMAINING_UNVERIFIED'}
  [pscustomobject]@{status='ZERO_START_TASK_REMOVED';task=$taskName;remaining=$false;originalLastResult=0;productStarts=0;uiaSamples=0;forceUsed=$false;xmlSha256=$xmlSha}
 } catch {throw ('P2_ZERO_START_'+$stage+'_UNPROVEN')}
}

$root='C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-04'
foreach($pin in @(@('result.json','a9f9540568cd9fd3b6b634a4181f2b15b68ea5eea0a2fd8aec30231a08ec7434'),@('manifest.json','c3f37f1079d6775d811b894cd61946bec0437bf438446412cdad9ab5e2c03cc6'))){$file=Join-Path $root $pin[0];$item=Get-Item -LiteralPath $file -ErrorAction Stop;if($item.PSIsContainer-or($item.Attributes-band[IO.FileAttributes]::ReparsePoint)-or(Get-FileHash -LiteralPath $file -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()-cne$pin[1]){throw 'P2_ZERO_START_OUTER_PIN'}}
$result=[IO.File]::ReadAllText((Join-Path $root 'result.json'),[Text.UTF8Encoding]::new($false,$true))|ConvertFrom-Json
$deps=@{
 GetTask={param($n)$rows=@(Get-ScheduledTask -TaskName $n -TaskPath '\' -ErrorAction Stop);if($rows.Count-ne1){throw 'TASK_COUNT'};$rows[0]}
 GetTaskInfo={param($n)Get-ScheduledTaskInfo -TaskName $n -TaskPath '\' -ErrorAction Stop}
 ExportTask={param($n)Export-ScheduledTask -TaskName $n -TaskPath '\' -ErrorAction Stop}
 WriteXml={param($xml,$expected)$p=Join-Path $root 'task.xml';$bytes=[Text.UTF8Encoding]::new($false).GetBytes($xml);$f=[IO.File]::Open($p,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);try{$f.Write($bytes,0,$bytes.Length);$f.Flush($true)}finally{$f.Dispose()};[bool]((Get-FileHash -LiteralPath $p -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()-ceq$expected)}
 Unregister={param($n)Unregister-ScheduledTask -TaskName $n -TaskPath '\' -Confirm:$false -ErrorAction Stop;$true}
 RemainingTasks={param($n)$rows=@(Get-ScheduledTask -TaskPath '\' -ErrorAction Stop|Where-Object{$_.TaskName-ceq$n});return ,$rows}
}
$receipt=Invoke-P2FourthZeroStartTaskCleanup $result '6ea0cff0c90434d26b98fb26a5bda1ab150b75d630c34c65932376dea89315da' $deps
$bytes=[Text.UTF8Encoding]::new($false).GetBytes(($receipt|ConvertTo-Json -Depth 6));$f=[IO.File]::Open((Join-Path $root 'zero-start-task-cleanup.json'),[IO.FileMode]::CreateNew);try{$f.Write($bytes,0,$bytes.Length);$f.Flush($true)}finally{$f.Dispose()}
