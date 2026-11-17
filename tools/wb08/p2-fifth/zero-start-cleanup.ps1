# Administrative task metadata only. Loading this file performs no operation.
function Read-P2FifthZeroStartProperty($Object,[string]$Name,[switch]$Optional) {
 if($null-eq$Object){throw 'P2_ZERO_START_PROPERTY_REQUIRED'}
 if($Object-is[Collections.IDictionary]) {
  if(!$Object.Contains($Name)){if($Optional){return $null};throw 'P2_ZERO_START_PROPERTY_REQUIRED'}
  return ,$Object[$Name]
 }
 $property=$Object.PSObject.Properties[$Name]
 if($null-eq$property){if($Optional){return $null};throw 'P2_ZERO_START_PROPERTY_REQUIRED'}
 return ,$property.Value
}
function Test-P2FifthZeroStartCount($Value) {
 (($Value-is[int]-or$Value-is[long]-or$Value-is[uint32]-or$Value-is[uint64])-and$Value-eq0)
}
function Get-P2FifthZeroStartTextSha([string]$Text) {
 $hash=[Security.Cryptography.SHA256]::Create()
 try {([BitConverter]::ToString($hash.ComputeHash([Text.UTF8Encoding]::new($false).GetBytes($Text)))).Replace('-','').ToLowerInvariant()}
 finally {$hash.Dispose()}
}
function Invoke-P2FifthZeroStartTaskCleanup($Result,[string]$ExpectedArgumentSha,$Dependencies) {
 $ErrorActionPreference='Stop';$stage='RESULT';$taskName='WB08-P2-READINESS-DIAG-20261117-05'
 try {
  if($ExpectedArgumentSha-cnotmatch'^[a-f0-9]{64}$'){throw 'ARGUMENT_PIN'}
  foreach($name in @('GetTask','GetTaskInfo','ExportTask','WriteXml','Unregister','RemainingTasks')){if((Read-P2FifthZeroStartProperty $Dependencies $name)-isnot[scriptblock]){throw 'DEPENDENCY'}}
  if((Read-P2FifthZeroStartProperty $Result 'schemaVersion')-ne1-or(Read-P2FifthZeroStartProperty $Result 'kind')-cne'WB08_P2_READINESS_DIAGNOSTIC_RESULT'-or(Read-P2FifthZeroStartProperty $Result 'run')-cne'p2-readiness-diag-20261117-05'-or(Read-P2FifthZeroStartProperty $Result 'status')-cne'FAIL'){throw 'RESULT_BINDING'}
  foreach($name in @('starts','samples')){if(!(Test-P2FifthZeroStartCount (Read-P2FifthZeroStartProperty $Result $name))){throw 'START_BUDGET'}}
  foreach($name in @('anchor','recorder')){if($null-ne(Read-P2FifthZeroStartProperty $Result $name)){throw 'PROCESS_EVIDENCE'}}
  foreach($name in @('pin','runner','guiPin','guiProvider','launchLineage','verdict')){if($null-ne(Read-P2FifthZeroStartProperty $Result $name -Optional)){throw 'PROCESS_EVIDENCE'}}
  foreach($name in @('forceUsed','caseCreated','businessReplayed','fullR4PassClaimed','nextRoundAllowed','functionalAcceptance','formalAcceptance','distributionAllowed','productionReady')){$flag=Read-P2FifthZeroStartProperty $Result $name;if($flag-isnot[bool]-or$flag){throw 'RESULT_SCOPE'}}
  $firstError=Read-P2FifthZeroStartProperty $Result 'error'
  if((Read-P2FifthZeroStartProperty $firstError 'stage')-cne'PROTECTION_BEFORE'){throw 'FIRST_ERROR'}
  $close=Read-P2FifthZeroStartProperty $Result 'close'
  if((Read-P2FifthZeroStartProperty $close 'status')-cne'NOT_STARTED'-or!(Test-P2FifthZeroStartCount (Read-P2FifthZeroStartProperty $close 'closeCalls'))){throw 'CLOSE_SCOPE'}
  foreach($name in @('normalCloseRequested','forceUsed','remainingChecked')){$flag=Read-P2FifthZeroStartProperty $close $name;if($flag-isnot[bool]-or$flag){throw 'CLOSE_SCOPE'}}
  foreach($name in @('anchor','before','exitProof','error','remainingError')){if($null-ne(Read-P2FifthZeroStartProperty $close $name)){throw 'CLOSE_SCOPE'}}
  foreach($name in @('remaining','errors')){$rows=Read-P2FifthZeroStartProperty $close $name;if($rows-isnot[array]-or$rows.Count-ne0){throw 'CLOSE_SCOPE'}}
  $caller=Read-P2FifthZeroStartProperty $Result 'callerCleanup';$verified=Read-P2FifthZeroStartProperty $caller 'verified';$errors=Read-P2FifthZeroStartProperty $caller 'errors'
  if($verified-isnot[bool]-or!$verified-or!(Test-P2FifthZeroStartCount (Read-P2FifthZeroStartProperty $caller 'wrapperRemainingCount'))-or$errors-isnot[array]-or$errors.Count-ne0){throw 'CALLER_CLEANUP'}
  $stage='TASK'
  $task=& $Dependencies.GetTask $taskName;$info=& $Dependencies.GetTaskInfo $taskName
  if((Read-P2FifthZeroStartProperty $task 'TaskName')-cne$taskName-or(Read-P2FifthZeroStartProperty $task 'State')-cne'Ready'-or!(Test-P2FifthZeroStartCount (Read-P2FifthZeroStartProperty $info 'LastTaskResult'))){throw 'TASK_BINDING'}
  $taskPath=Read-P2FifthZeroStartProperty $task 'TaskPath';if($taskPath-isnot[string]-or$taskPath-cne'\'){throw 'TASK_PATH'}
  $principal=Read-P2FifthZeroStartProperty $task 'Principal'
  if((Read-P2FifthZeroStartProperty $principal 'RunLevel')-cne'Limited'-or(Read-P2FifthZeroStartProperty $principal 'LogonType')-cne'Interactive'-or(Read-P2FifthZeroStartProperty $principal 'UserId')-cnotin@('DESKTOP-NTBK127\小李','小李','S-1-5-21-2495684262-3924623351-999977332-1001')){throw 'TASK_PRINCIPAL'}
  $actions=Read-P2FifthZeroStartProperty $task 'Actions';if($actions-isnot[array]-or$actions.Count-ne1){throw 'TASK_ACTIONS'}
  $execute=Read-P2FifthZeroStartProperty $actions[0] 'Execute';$arguments=Read-P2FifthZeroStartProperty $actions[0] 'Arguments'
  if($execute-isnot[string]-or!$execute.Equals('C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe',[StringComparison]::OrdinalIgnoreCase)-or$arguments-isnot[string]-or(Get-P2FifthZeroStartTextSha $arguments)-cne$ExpectedArgumentSha){throw 'TASK_ARGUMENTS'}
  $stage='EXPORT';$xml=& $Dependencies.ExportTask $taskName
  if($xml-isnot[string]-or[string]::IsNullOrWhiteSpace($xml)){throw 'XML_REQUIRED'}
  $xmlSha=Get-P2FifthZeroStartTextSha $xml
  $stage='WRITE_XML';$written=& $Dependencies.WriteXml $xml $xmlSha
  if($written-isnot[bool]-or!$written){throw 'XML_WRITE_UNVERIFIED'}
  $stage='UNREGISTER';$removed=& $Dependencies.Unregister $taskName
  if($removed-isnot[bool]-or!$removed){throw 'UNREGISTER_UNVERIFIED'}
  $stage='REMAINING';$remaining=& $Dependencies.RemainingTasks $taskName
  if($remaining-isnot[array]-or$remaining.Count-ne0){throw 'REMAINING_UNVERIFIED'}
  [pscustomobject]@{status='ZERO_START_TASK_REMOVED';task=$taskName;remaining=$false;originalLastResult=0;productStarts=0;uiaSamples=0;forceUsed=$false;xmlSha256=$xmlSha}
 } catch {throw ('P2_ZERO_START_'+$stage+'_UNPROVEN')}
}
