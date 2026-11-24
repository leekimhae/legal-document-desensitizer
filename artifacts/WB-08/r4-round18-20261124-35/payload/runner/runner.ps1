param([string]$Root,[string]$ConfigSha)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$configPath=Join-Path $Root 'runner-config.json'
if((Get-FileHash -LiteralPath $configPath).Hash.ToLowerInvariant() -cne $ConfigSha){throw 'CONFIG_SHA'}
$config=[IO.File]::ReadAllText($configPath)|ConvertFrom-Json
if($Root -cne $config.guestRoot -or $config.run -cne 'r4-round18-20261124-35'){throw 'RUN_SCOPE'}
$Install=$config.install
$RunDir=$Root
$Bundle=$Root
$SpecialConfig=@{expectedIdentity=$config.account;expectedSession=1}
function Load-Source($file){[scriptblock]::Create([IO.File]::ReadAllText((Join-Path $Root $file),[Text.Encoding]::UTF8))}
foreach($row in $config.files){
 $f=Get-Item -LiteralPath (Join-Path $Root $row.name)
 if($f.Length -ne $row.bytes -or $f.Attributes -band [IO.FileAttributes]::ReparsePoint -or (Get-FileHash -LiteralPath $f.FullName).Hash.ToLowerInvariant() -cne $row.sha256){throw 'MEMBER_SHA'}
}
$ast=(Load-Source 'context-source.ps1').Ast
$names='Get-P3Sha Assert-P3Plain Get-P3FilePin Read-P3Json Write-P3NewJson Get-P3Context Assert-P3OrdinaryContext Get-P3OfflineNetwork Initialize-P3DirectoryId Normalize-P3DirectoryId Get-P3DirectoryPin Get-P3TreePins Assert-P3FilePins Get-P3Protection Get-P3CandidateSnapshot Assert-P3CandidateSnapshot Get-P3FlatEvidencePaths Assert-P3FlatEvidencePins Start-P3OriginalEntry Get-P3LiveGui Wait-P3Gui Close-P3Gui'.Split(' ')
foreach($n in $names){
 $f=@($ast.FindAll({param($a) $a -is [Management.Automation.Language.FunctionDefinitionAst] -and $a.Name -ceq $n},$true))
 if($f.Count -ne 1){throw 'CONTEXT_FUNCTION'}
 . ([scriptblock]::Create($f[0].Extent.Text))
}
. (Load-Source 'initial-readiness-p3.ps1')
. (Load-Source 'fault.ps1')
. (Load-Source 'create-dialog.ps1')
. (Load-Source 'workspace-observe.ps1')
. (Load-Source 'native-path.ps1')
. (Load-Source 'multi-import.ps1')
. (Load-Source 'picker-fault.ps1')
. (Load-Source 'parse-ui.ps1')
. (Load-Source 'protection-compare.ps1')
function Save-Receipt($leaf,$data){
 $path=Join-Path $Root $leaf
 Write-P3NewJson ($path+'.partial') $data
 [IO.File]::Move(($path+'.partial'),$path)
}
function Await-Decision($name,$budget){
 $watch=[Diagnostics.Stopwatch]::StartNew()
 $path=Join-Path $Root $name
 while(!(Test-Path -LiteralPath $path -PathType Leaf)){
  if(Test-Path -LiteralPath (Join-Path $Root 'stop.json')){throw 'R18_HOST_STOP'}
  if($watch.ElapsedMilliseconds -ge $budget){throw 'R18_REQUEST_TIMEOUT'}
  Start-Sleep -Milliseconds 250
 }
 Read-P3Json $path
}
function Get-AcknowledgementWaitMs($stage){
 $grace=[int]$config.timing.guestAckGraceMs
 if($stage.witness){return $grace+[int]$config.timing.operatorEvidenceMs}
 if($stage.budget){return $grace+[int]$config.budgets.($stage.budget)}
 $grace
}
function Get-ReleaseProtection {
 $pins=@{}
 foreach($pin in $config.releaseProtection.manifestPins){$pins.Add($pin.path,$pin)}
 $seen=@{}
 $trees=[Wb08.R18.ReleaseTrees]::Capture($releaseParent)
 foreach($tree in $trees){
  $expected=Join-Path $tree.Root 'CaseRedactor-Paddle\便携清单.json'
  if(@($tree.Manifests|Where-Object Path -ceq $expected).Count -ne 1){throw 'R18_RELEASE_MANIFEST_REQUIRED'}
  foreach($manifest in $tree.Manifests){
   if($pins.ContainsKey($manifest.Path)){
    $pin=$pins[$manifest.Path]
    if($pin.bytes -ne $manifest.Bytes -or $pin.sha256 -cne $manifest.Sha256){throw 'R18_RELEASE_MANIFEST_CHANGED'}
    $seen.Add($manifest.Path,$true)
   }
  }
 }
 if($seen.Count -ne $pins.Count){throw 'R18_RELEASE_MANIFEST_MISSING'}
 foreach($tree in $trees){
  [ordered]@{root=(Get-P3DirectoryPin $tree.Root);fileCount=$tree.FileCount;directoryCount=$tree.DirectoryCount;byteLength=$tree.ByteLength;
   treeSha256=$tree.TreeSha256;manifests=@($tree.Manifests)}
 }
}
function Get-Frozen {
 foreach($path in $config.protectedAbsentRoots){if(Test-Path -LiteralPath $path){throw 'R18_PRIOR_ABSENCE_CHANGED'}}
 $all=Get-P3Protection $config
 $all['existingCases']=@(foreach($path in $existingCases){Get-P3TreePins $path})
 $all['releaseSnapshotAlgorithm']=[Wb08.R18.ReleaseTrees]::Algorithm
 $all['existingReleases']=@(Get-ReleaseProtection)
 $all
}
function Read-StartupWorkspaceRecovery($InitialAnchor) {
 try {
  $started=[DateTimeOffset]::Parse($InitialAnchor.startedUtc).UtcDateTime
  $logs=@(foreach($profile in '法律文书脱敏助手','legal-document-desensitizer'){
   $path=Join-Path $env:APPDATA ($profile+'\workspace-recovery.json')
   if(!(Test-Path -LiteralPath $path)){continue}
   $item=Assert-P3Plain $path
   if($item.PSIsContainer -or $item.Length -gt 65536){return $null}
   if($item.LastWriteTimeUtc -ge $started){$item}
  })
  if($logs.Count -ne 1){return $null}
  $log=$logs[0]
  $phases=Read-P3Json $log.FullName
  $readback=Assert-P3Plain $log.FullName
  if($log.LastWriteTimeUtc -ne $readback.LastWriteTimeUtc -or $log.Length -ne $readback.Length){return $null}
  [ordered]@{run=$config.run;pid=$InitialAnchor.mainPid;startedUtc=$InitialAnchor.startedUtc;
   lastWriteUtc=$readback.LastWriteTimeUtc.ToString('o');capturedUtc=[DateTime]::UtcNow.ToString('o');
   routeRecords=@(foreach($phase in $phases){
    if($phase.phase -ceq 'route-records'){
     $routeCode=$null
     if(!$phase.PSObject.Properties['code'] -or $null -ne $phase.code){$routeCode='UNVERIFIED'}
     [ordered]@{phase='route-records';outcome=$(if($phase.outcome -ceq 'passed'){'passed'}else{'unverified'});
      code=$routeCode}
    }
   })}
 }catch{return $null}
}
function Close-Current {
 if(!$life.active){throw 'R18_CLOSE_SCOPE'}
 $life.active=$false
 if($closes.Count -eq 0 -and $life.anchor){$startupRecovery.initial=Read-StartupWorkspaceRecovery $life.anchor}
 $receipt=[ordered]@{status='UNKNOWN';closeCalls=0;normalCloseRequested=$false;forceUsed=$false;exitProof=$null;remainingChecked=$false;remaining=@()}
 try{
  if($life.anchor){$null=Close-R18PendingPublicationDialog $life.anchor}
  Close-P3Gui $config $life.anchor $life.pin $sid $windowApi $receipt
 }
 finally{$closes.Add($receipt);if($life.pin){$life.pin.Dispose();$life.pin=$null}}
 if($receipt.status -cne 'CLOSED'){throw 'R18_CLOSE_UNPROVEN'}
}
function Start-Current($id) {
 if($life.active){throw 'R18_START_SCOPE'}
 $dir=Join-Path $Root ('launch-'+$id)
 $null=New-Item -ItemType Directory -Path $dir
 $budget=@{starts=0;launchedAt=$null}
 $life.anchor=$null;$life.pin=$null
 Start-P3OriginalEntry $config $dir $budget
 $life.active=$true
 $life.anchor=Wait-P3Gui $config $budget.launchedAt $sid $windowApi $queryApi $life
 if($id -cin 'start','start-negative'){
  . (Load-Source 'step1-lib.ps1')
  $product=Get-StepProcess
  if($product.mainPid -ne $life.anchor.mainPid -or $product.startedUtc -cne $life.anchor.startedUtc -or $product.identity -cne $config.account){throw 'R18_PRODUCT_BINDING'}
  $leaf=if($id -ceq 'start'){'product-bound.json'}else{'negative-product-bound.json'}
  Save-Receipt $leaf $product
 }
}
$life=@{active=$false;anchor=$null;pin=$null}
$startupRecovery=@{initial=$null}
$closes=[Collections.Generic.List[object]]::new()
$status='STOPPED';$fault=$null;$before=$null;$protection=$null;$stage=@{id='CONTEXT'};$sequence=0
$stepProgress=@{phase='startup'}
$createProgress=@{phase='request';cancel='NOT_ATTEMPTED'}
$pickerProgress=@{binding=$null}
$pickerStepProgress=@{phase='request'}
$pickerStages=@('import','verify-import','step10-import-negative','verify-negative','open-original','open-recovery')
$parseProgress=@{phase='request'}
$parseStages=@('parse','observe-parse','settled','negative-parse','observe-negative')
try{
 $ctx=Get-P3Context;Assert-P3OrdinaryContext $ctx
 $null=Get-P3OfflineNetwork
 $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
 Add-Type -Path @((Join-Path $Root 'query-pin.cs'),(Join-Path $Root 'window-metadata.cs'),(Join-Path $Root 'release-tree.cs'),(Join-Path $Root 'native-dialog.cs'))
 if($config.releaseProtection.algorithm -cne [Wb08.R18.ReleaseTrees]::Algorithm){throw 'R18_RELEASE_SNAPSHOT_ALGORITHM'}
 $windowApi=[Wb08.P2Recorder.NativeWindowMetadataApi]::new();$queryApi=[Wb08.P2Recorder.NativeQueryApi]::new()
 $caseBase=Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces'
 $existingCases=@(if(Test-Path -LiteralPath $caseBase){Get-ChildItem -LiteralPath $caseBase -Directory -Force|Where-Object {$_.Name -match '^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$' -or (Test-Path -LiteralPath (Join-Path $_.FullName '00_任务配置'))}|Sort-Object FullName|ForEach-Object FullName})
 $releaseParent=[IO.Path]::GetPathRoot($Install)
 Set-R18StepPhase 'protection-before'
 $before=Get-Frozen
 Save-Receipt 'before.json' $before
 if(Test-Path -LiteralPath $config.outputRoot){throw 'R18_OUTPUT_COLLISION'}
 $null=New-Item -ItemType Directory -Path $config.outputRoot
 foreach($directory in 'positive','negative'){$null=New-Item -ItemType Directory -Path (Join-Path $config.outputRoot $directory)}
 Save-Receipt 'ready.json' @{run=$config.run;configSha=$ConfigSha}
 foreach($stage in $config.steps){
  if($stage.id -cin 'create','step10-create-negative'){$createProgress=@{phase='request';cancel='NOT_ATTEMPTED'}}
  do{
   Set-R18StepPhase 'request'
   $pickerProgress.binding=$null
   $pickerStepProgress.phase='request'
   $parseProgress.phase='request'
   $sequence++
   $request=Await-Decision ('request-'+$sequence+'.json') ([int]$config.timing.guestRequestWaitMs)
   Set-R18StepPhase 'binding'
   if($request.run -cne $config.run -or $request.id -cne $stage.id -or $request.seq -ne $sequence){throw 'R18_STEP_ORDER'}
   if($stage.id -cin $parseStages){$parseProgress.phase='binding'}
   if($stage.id -in 'start','reopen','start-negative','start-recovery'){Set-R18StepPhase 'startup';Start-Current $stage.id;$report=@{status='STARTED'}}
   elseif($stage.id -like 'close-*'){Set-R18StepPhase 'close';Close-Current;$report=$closes[$closes.Count-1]}
   else{
    if($stage.id -cin 'postcheck','closeout-evidence'){
     $baseline=Get-P3CandidateSnapshot $Install;Assert-P3CandidateSnapshot $baseline
     if($life.active -or $baseline.remaining.Count){throw 'R18_CLOSE_UNPROVEN'}
    }else{
     if($stage.id -cnotin 'parse','observe-parse'){$gui=Get-P3LiveGui $config $life.pin $life.anchor.handle $sid $windowApi}
     if(($stage.id -match '^step0[45]-' -or $stage.id -ceq 'open-manual-load') -and !$stage.witness){
      Set-R18StepPhase 'busy-wait'
      $phase=if($stage.id -ceq 'open-manual-load'){'review'}else{
       switch($stage.id.Substring(4,2)){'04'{'review'} '05'{'preview'}}
      }
      $timer=[Diagnostics.Stopwatch]::StartNew()
      do{
       $busy=$false
       foreach($text in '正在核对案件盘上状态…','正在处理复核操作，请稍候…','正在读取本案件的复核状态','正在读取本案材料与规则…'){
        $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$text)
        if($gui.FindFirst([Windows.Automation.TreeScope]::Descendants,$condition)){$busy=$true;break}
       }
       if(!$busy){break};if($timer.ElapsedMilliseconds -ge $config.budgets.$phase){throw 'R18_REQUEST_TIMEOUT'}
       Start-Sleep -Milliseconds $config.intervalMs
       $gui=Get-P3LiveGui $config $life.pin $life.anchor.handle $sid $windowApi
      }while($true)
     }
    }
    if($stage.witness){Set-R18StepPhase 'operator-checkpoint';$report=@{status='AWAITING_EVIDENCE';workspaceId=(Read-P3Json (Join-Path $Root 'positive-case.json')).workspaceId}}
    else{
     if($stage.id -cin 'verify-import','verify-negative'){$pickerStepProgress.phase='receipt-verify'}
     Set-R18StepPhase 'load-entry'
     $entry=Load-Source ($stage.entry+'.ps1')
     Set-R18StepPhase (Get-R18EntryPhase $stage.id)
     $report=& $entry
     if($null -eq $report){throw 'R18_STEP_RESULT_BLOCKED'}
     if($report.status -cin 'BLOCKED','FAIL','PRODUCT_ERROR','SUBMISSION_UNKNOWN'){throw 'R18_STEP_RESULT_BLOCKED'}
    }
   }
   # The host audits the result before authorizing the next action. Native secret
   # prompts have no readback of their fields, screenshots or user input.
   if($stage.id -cin 'create','step10-create-negative'){$createProgress.phase='receipt'}
   if($stage.id -cin $pickerStages){$pickerStepProgress.phase='receipt'}
   if($stage.id -cin $parseStages){$parseProgress.phase='receipt'}
   Set-R18StepPhase 'receipt'
   Save-Receipt ('response-'+$sequence+'.json') @{run=$config.run;id=$stage.id;seq=$sequence;report=$report}
   Set-R18StepPhase 'ack'
   $ack=Await-Decision ('ack-'+$sequence+'.json') (Get-AcknowledgementWaitMs $stage)
   if($ack.run -cne $config.run -or $ack.seq -ne $sequence -or $ack.id -cne $stage.id -or $ack.decision -cnotin 'advance','observe'){throw 'R18_REQUEST_BINDING'}
   if($ack.decision -ceq 'observe' -and $stage.id -cnotin 'verify-import','observe-parse','recognize','initial-resolve','split','verify-negative','observe-negative'){throw 'R18_STEP_ORDER'}
  }while($ack.decision -ceq 'observe')
 }
 $status='COMPLETED'
}catch{
 if($stage.id -cin 'create','step10-create-negative'){
  $fault=Get-R18CreateStepFault $_ $stage.id $createProgress
 }elseif($stage.id -cin $parseStages){
  $fault=Get-R18ParseStepFault $_ $stage.id $parseProgress
 }else{
  $fault=if($stage.id -cin $pickerStages){Get-R18PickerStepFault $_ $stage.id $pickerStepProgress}
         else{Get-R18StepFault $_ $stage.id}
  if($pickerProgress.binding){$fault.nativePickerCancellation=Invoke-R18CreateCancellation $pickerProgress.binding}
 }
 $pickerCode=Get-R18NativePickerFaultCode $_
 if($pickerCode -and $stage.id -cnotin ($pickerStages+$parseStages) -and $fault.phase -cne 'dialog-close'){
  $fault.code=$pickerCode
  $fault.nativePathDiagnostics=if($pickerProgress.binding){$pickerProgress.binding.diagnostics}else{New-R18NativePathDiagnostics}
 }
}
finally{
 if($life.active){try{Set-R18StepPhase 'close';Close-Current}catch{if(!$fault){$fault=Get-R18StepFault $_ $stage.id};$status='STOPPED'}}
 if($before){try{
  Save-Receipt 'startup-workspace-recovery.json' @{startup=$startupRecovery.initial}
  $after=Get-Frozen;Save-Receipt 'after.json' $after
  $initialExit=$null
  if($closes.Count){$initialExit=$closes[0].exitProof}
  $protection=Compare-R18GuestProtection $before $after $startupRecovery.initial $initialExit $config.run
  $null=Get-P3OfflineNetwork
 }catch{
  $status='STOPPED'
  if(!$fault){$fault=@{code='R18_PROTECTION_UNVERIFIED';stage='PROTECTION_AFTER';phase='protection-after'}}
 }}
 if(!$protection -or $protection.status -ceq 'MISMATCH'){
  $status='STOPPED'
  if(!$fault){$fault=@{code='R18_PROTECTION_CHANGED';stage='PROTECTION_AFTER';phase='protection-after'}}
 }
 Save-Receipt 'result.json' @{run=$config.run;status=$status;fault=$fault;closes=$closes.ToArray();
  protectionUnchanged=($null -ne $protection -and $protection.rawUnchanged);protection=$protection;requests=$sequence}
}
