# Shared preparation helpers only. No navigation, read Invoke, scan or grouping.
function Test-R18GroupPositioningError($Record){
 $problem=$Record.Exception
 while($null-ne$problem){
  if($problem-is[Windows.Automation.ElementNotAvailableException]-or$problem.Message-match'R[0-9]+_(?:AREA_COUNT=|MAIN_WINDOW_COUNT=|PRODUCT_WINDOW_PROCESS_NOT_FOUND|DIFFERENT_PRODUCT_WINDOW|ACTIVE_CASE_NOT_READ_BACK|VISIBILITY_PRODUCT_WINDOW_CHANGED|VISIBILITY_EXPECTED_PAGE(?:02|03))|STEP03_SPECIAL_LIVE_PID_START_DIFFERS'){return $true}
  $problem=$problem.InnerException
 }
 $false
}
function Read-R18GroupFact([string]$Path,[string]$ExpectedSha=''){
 $item=Get-Item -LiteralPath $Path -Force -ErrorAction Stop
 if($item.PSIsContainer-or($item.Attributes-band[IO.FileAttributes]::ReparsePoint)){throw 'R18_GROUP_FACT_NOT_PLAIN'}
 $bytes=[IO.File]::ReadAllBytes($Path);$hash=[Security.Cryptography.SHA256]::Create()
 try{$sha=([BitConverter]::ToString($hash.ComputeHash($bytes))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}
 if($ExpectedSha-and($ExpectedSha-cnotmatch'^[a-f0-9]{64}$'-or$sha-cne$ExpectedSha)){throw 'R18_GROUP_FACT_SHA_DIFFERS'}
 [pscustomobject]@{path=$Path;bytes=$bytes.Length;sha256=$sha;value=([Text.Encoding]::UTF8.GetString($bytes).TrimStart([char]0xfeff)|ConvertFrom-Json)}
}
function Assert-R18ReviewReadSubmission($Submission,$Intent,$Scope){
 if(!$Submission-or$Submission.status-cne'INVOKED'-or$Submission.submitted-isnot[bool]-or!$Submission.submitted-or$Submission.actionId-cne'step03-review-data-read'-or$Submission.control-cne'读取本案复核数据'-or$Submission.workspaceId-cne$Scope.workspaceId){throw 'R18_REVIEW_READ_INVOKED_REQUIRED'}
 foreach($field in @('actionId','control','workspaceId','utc')){if(!$Intent.$field-or$Submission.intent.$field-cne$Intent.$field){throw ('R18_REVIEW_READ_INTENT_DIFFERS '+$field)}}
 if($Intent.actionId-cne'step03-review-data-read'-or$Intent.control-cne'读取本案复核数据'-or$Intent.workspaceId-cne$Scope.workspaceId){throw 'R18_REVIEW_READ_INTENT_BINDING'}
}
function Read-R18GroupRecovery($Scope){
 $binding=Read-R18GroupFact (Join-Path $RunDir 'step03-group-recovery-binding.json')
 $b=$binding.value
 if($b.kind-cne'R4_GROUP_PREPARATION_RECOVERY'-or$b.workspaceId-cne$Scope.workspaceId-or$b.readReceipt.sha256-cnotmatch'^[a-f0-9]{64}$'-or$b.readIntent.sha256-cnotmatch'^[a-f0-9]{64}$'){throw 'R18_GROUP_RECOVERY_BINDING_REQUIRED'}
 $receipt=Read-R18GroupFact $b.readReceipt.path $b.readReceipt.sha256;$intent=Read-R18GroupFact $b.readIntent.path $b.readIntent.sha256
 $r=$receipt.value;$rows=@($r.output)
 if($r.success-isnot[bool]-or!$r.success-or$r.identity-cne$Scope.product.identity-or$r.elevated-ne$false-or$r.session-ne1-or$r.expectedRemoteSha256-cnotmatch'^[a-f0-9]{64}$'-or$r.remoteSha256-cne$r.expectedRemoteSha256-or$rows.Count-ne1){throw 'R18_GROUP_RECOVERY_READ_RECEIPT_INVALID'}
 $output=$rows[0]
 if($output.status-cne'BLOCKED'-or$output.phase-cne'group-preparation'-or$output.workspaceId-cne$Scope.workspaceId-or$output.target-cne'生成初始跨文件分组'-or$output.submitted-isnot[bool]-or$output.submitted){throw 'R18_GROUP_RECOVERY_WRONG_STOP_PHASE'}
 Assert-R18ReviewReadSubmission $output.readIntent $intent.value $Scope
 [pscustomobject]@{binding=$binding;receipt=$receipt;intent=$intent;submission=$output.readIntent}
}
function Assert-R18ResolveNoneForPreparation($Scope){
 $caseRoot=Join-Path (Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces') $Scope.workspaceId
 $root=Join-Path $caseRoot '04_审计与恢复\state-v2\resolve'
 $cursor=$root
 while($cursor-and$cursor.StartsWith($caseRoot,[StringComparison]::OrdinalIgnoreCase)){
  $item=$null
  try{$item=Get-Item -LiteralPath $cursor -Force -ErrorAction Stop}catch{if($_.CategoryInfo.Category-ne[Management.Automation.ErrorCategory]::ObjectNotFound-or$_.Exception-isnot[Management.Automation.ItemNotFoundException]){throw}}
  if($item-and(!$item.PSIsContainer-or($item.Attributes-band[IO.FileAttributes]::ReparsePoint))){throw 'R18_GROUP_RESOLVE_ANCESTOR_INVALID'}
  if($cursor-ieq$caseRoot){break};$cursor=[IO.Path]::GetDirectoryName($cursor)
 }
 $coverage=@(foreach($part in @('successors','objects')){
  $path=Join-Path $root $part
  try{$item=Get-Item -LiteralPath $path -Force -ErrorAction Stop}catch{if($_.CategoryInfo.Category-eq[Management.Automation.ErrorCategory]::ObjectNotFound-and$_.Exception-is[Management.Automation.ItemNotFoundException]){[ordered]@{path=$path;present=$false;absentReason='NOT_FOUND';entries=@()};continue};throw}
  if(!$item.PSIsContainer-or($item.Attributes-band[IO.FileAttributes]::ReparsePoint)){throw 'R18_GROUP_RESOLVE_DIRECTORY_INVALID'}
  $entries=@(Get-ChildItem -LiteralPath $path -Force -ErrorAction Stop)
  if($entries.Count){throw 'R18_GROUP_RESOLVE_ALREADY_PRESENT_REQUIRES_AUDIT'}
  [ordered]@{path=$path;present=$true;entries=@()}
 })
 [pscustomobject]@{state='none';coverage=$coverage}
}
function Assert-R18GroupRecoveryPreparation($Prepared,$Scope){
 if($Prepared.schemaVersion-ne2-or$Prepared.preparedBy-cne'group-preparation.ps1'-or!$Prepared.recovery){throw 'UI_GROUP_RECOVERY_SCHEMA_REQUIRED'}
 $recovery=Read-R18GroupRecovery $Scope
 foreach($pair in @(@('bindingPath',$recovery.binding.path),@('bindingSha256',$recovery.binding.sha256),@('readReceiptPath',$recovery.receipt.path),@('readReceiptSha256',$recovery.receipt.sha256),@('readIntentPath',$recovery.intent.path),@('readIntentSha256',$recovery.intent.sha256))){if($Prepared.recovery.($pair[0])-cne$pair[1]){throw 'UI_GROUP_RECOVERY_PREPARATION_DIFFERS'}}
 Assert-R18ReviewReadSubmission $Prepared.readSubmission $recovery.intent.value $Scope
 if($Prepared.readIntentSha256-cne$recovery.intent.sha256){throw 'UI_GROUP_RECOVERY_INTENT_SHA_DIFFERS'}
 $null=Assert-R18ResolveNoneForPreparation $Scope
}
function Test-R18GroupPreparationView($View,$Scope){
 $null=Get-R18ReviewDiagnosticState $View $Scope BeforeGroup
 $groups=@($View.rows|Where-Object{$_.type-ceq'Button'-and$_.name-ceq'生成初始跨文件分组'})
 $read=@($View.rows|Where-Object{$_.type-ceq'Button'-and$_.name-ceq'读取本案复核数据'})
 $busy=@($View.rows|Where-Object{$_.type-ceq'Text'-and$_.name-match'^正在处理复核操作|^正在读取本案(?:件)?|^其他步骤正在运行'})
 $exact=@($View.rows|Where-Object{$_.type-ceq'Text'-and$_.name-ceq'识别已有结果，尚无可读取的分组回执。'})
 $hasGroup=@($View.rows|Where-Object{$_.name-ceq'跨文件分组与冲突'}).Count-gt0
 $ready=$groups.Count-eq1-and$groups[0].enabled-is[bool]-and$groups[0].enabled-and$read.Count-eq1-and$read[0].enabled-is[bool]-and$read[0].enabled-and$busy.Count-eq0-and$exact.Count-eq1-and!$hasGroup
 [ordered]@{ready=[bool]$ready;groupCount=$groups.Count;readCount=$read.Count;groupEnabled=$(if($groups.Count-eq1){$groups[0].enabled}else{$null});readEnabled=$(if($read.Count-eq1){$read[0].enabled}else{$null});busy=@($busy.name);exactStateCount=$exact.Count;hasGrouping=$hasGroup}
}
function Wait-R18GroupPreparationView($Scope,[ValidateRange(0,35)][int]$Seconds=30){
 $watch=[Diagnostics.Stopwatch]::StartNew();$history=@();$view=$null;$state=$null
 do{
  $view=Get-R18View;$state=Test-R18GroupPreparationView $view $Scope
  $history+=@([ordered]@{elapsedMs=$watch.ElapsedMilliseconds;utc=$view.utc;state=$state})
  if($state.ready-or$state.groupCount-gt1-or$state.readCount-gt1-or$state.hasGrouping-or$watch.Elapsed.TotalSeconds-ge$Seconds){break}
  $remaining=[Math]::Max(0,($Seconds*1000)-$watch.ElapsedMilliseconds);if($remaining-gt0){Start-Sleep -Milliseconds ([int][Math]::Min(200,$remaining))}
 }while($watch.Elapsed.TotalSeconds-le$Seconds)
 [pscustomobject]@{ready=$state.ready;view=$view;state=$state;history=$history;elapsedMs=$watch.ElapsedMilliseconds;maxWaitSeconds=$Seconds}
}
function Complete-R18GroupPreparation(
 [ValidateSet('load-review.ps1','prepare-groups-only.ps1')][string]$PreparationSource,
 $ReadSubmission=$null,$ReadContext=$null,[ValidateRange(0,35)][int]$MaxWaitSeconds=30
){
 try {
 $scope=Assert-R18ActiveCase;$proofPath=Join-Path $RunDir 'step03-current-scan-valid.json'
 $proof=Read-R18GroupFact $proofPath;$scan=Read-R18ActiveResource scan;Assert-R18CurrentScanProof $proof.value $scope $scan.sha256
 $preparedPath=Join-Path $RunDir 'step03-group-preparation.json'
 if([IO.File]::Exists($preparedPath)-or[IO.File]::Exists((Join-Path $RunDir 'step03-initial-groups.intent.json'))){throw 'R18_GROUP_PREPARATION_OR_SUBMISSION_EXISTS_OBSERVE_ONLY'}
 $recovery=$null
 if($PreparationSource-ceq'prepare-groups-only.ps1'){$recovery=Read-R18GroupRecovery $scope;$ReadSubmission=$recovery.submission;$intent=$recovery.intent}
 else{$intent=Read-R18GroupFact (Join-Path $RunDir 'step03-review-data-read.intent.json')}
 Assert-R18ReviewReadSubmission $ReadSubmission $intent.value $scope
 $none=Assert-R18ResolveNoneForPreparation $scope
 $wait=Wait-R18GroupPreparationView $scope $MaxWaitSeconds
 $readyEvidence=Save-R18GuardEvidence 'step03-group-readiness' @{workspaceId=$scope.workspaceId;source=$PreparationSource;readiness=$wait;readSubmission=$ReadSubmission;resolveNone=$none}
 if(!$wait.ready){return [ordered]@{status='BLOCKED';phase='group-preparation';source=$PreparationSource;workspaceId=$scope.workspaceId;target='生成初始跨文件分组';reason='GROUP_PREPARATION_NOT_READY';readiness=$wait;diagnosticPath=$readyEvidence;submitted=$false;readIntent=$ReadSubmission;step3Pass=$false;snapshotValidated=$false}}
 $find={param($Main,$NamePattern)$area=Get-R18Area '逐项核对替换建议' $Main;@($area.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)|Where-Object{try{!$_.Current.IsPassword-and$_.Current.ControlType.ProgrammaticName-ceq'ControlType.Button'-and$_.Current.Name-match$NamePattern}catch{$false}})}
 $position=Resolve-R18VisibleButton '^生成初始跨文件分组$' -FindTarget $find
 $positionEvidence=Save-R18GuardEvidence 'step03-group-position' @{workspaceId=$scope.workspaceId;position=$position.diagnostic;groupSubmitted=$false}
 if(!$position.canInvoke){return [ordered]@{status='BLOCKED';phase='group-preparation';source=$PreparationSource;workspaceId=$scope.workspaceId;target='生成初始跨文件分组';reason=$position.diagnostic.reason;diagnosticPath=$positionEvidence;diagnostic=$position.diagnostic;submitted=$false;readIntent=$ReadSubmission;step3Pass=$false;snapshotValidated=$false}}
 $scope=Assert-R18ActiveCase;$current=Read-R18ActiveResource scan;Assert-R18CurrentScanProof $proof.value $scope $current.sha256
 $none=Assert-R18ResolveNoneForPreparation $scope;$fresh=Get-R18View;$state=Test-R18GroupPreparationView $fresh $scope
 $final=Resolve-R18VisibleButton '^生成初始跨文件分组$' -FindTarget $find -MaxAttempts 0
 $pidMatches=$final.diagnostic.snapshot.main.processId-eq$scope.product.mainPid-and$final.diagnostic.snapshot.target.processId-eq$scope.product.mainPid
 $finalEvidence=Save-R18GuardEvidence 'step03-group-preparation-final' @{workspaceId=$scope.workspaceId;state=$state;position=$final.diagnostic;view=$fresh;resolveNone=$none}
 if(!$state.ready-or!$final.canInvoke-or!$pidMatches){return [ordered]@{status='BLOCKED';phase='group-preparation';source=$PreparationSource;workspaceId=$scope.workspaceId;reason='GROUP_PREPARATION_FINAL_NOT_READY';diagnosticPath=$finalEvidence;submitted=$false;readIntent=$ReadSubmission;step3Pass=$false;snapshotValidated=$false}}
 $raw=@(@($ReadContext.readView.errors)+@($wait.view.errors)+@($fresh.errors)|Where-Object{$null-ne$_}|Select-Object -Unique)
 $recoveryFact=if($recovery){[ordered]@{bindingPath=$recovery.binding.path;bindingSha256=$recovery.binding.sha256;readReceiptPath=$recovery.receipt.path;readReceiptSha256=$recovery.receipt.sha256;readIntentPath=$intent.path;readIntentSha256=$intent.sha256}}else{$null}
 $prepared=[ordered]@{schemaVersion=2;phase='group-preparation';source=$PreparationSource;preparedBy='group-preparation.ps1';status='GROUP_PREPARATION_VIEW_ONLY';utc=[DateTime]::UtcNow.ToString('o');workspaceId=$scope.workspaceId;scanContainerSha256=$current.sha256;scanProofPath=$proofPath;readIntent=$intent.value;readIntentSha256=$intent.sha256;readSubmission=$ReadSubmission;recovery=$recoveryFact;navigation=$ReadContext.navigation;readContext=$ReadContext;view=$fresh;rawDiagnostics=$raw;readinessEvidence=$readyEvidence;groupPositionEvidence=$positionEvidence;finalEvidence=$finalEvidence;resolveNone=$none;step3Pass=$false;snapshotValidated=$false;resolveValidated=$false;requiresResolveAudit=$true;requiresSnapshotDiagnosisReview=$true}
 $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($prepared|ConvertTo-Json -Depth 40));$stream=[IO.File]::Open($preparedPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
 [ordered]@{reviewDiagnostic=(Get-R18ReviewDiagnosticState $fresh $scope BeforeGroup);status=$prepared.status;phase=$prepared.phase;source=$PreparationSource;workspaceId=$scope.workspaceId;preparedEvidence=$preparedPath;rawDiagnostics=$raw;view=$fresh;readinessEvidence=$readyEvidence;positionEvidence=$positionEvidence;finalEvidence=$finalEvidence;submitted=$false;readInvokedAgain=$false;navigatedAgain=$false;groupInvoked=$false;step3Pass=$false;snapshotValidated=$false;requiresResolveAudit=$true}
 }catch{
  if(!(Test-R18GroupPositioningError $_)){throw}
  $path=Save-R18GuardEvidence 'step03-group-preparation-context-blocked' @{workspaceId=$scope.workspaceId;source=$PreparationSource;reason=$_.Exception.Message;prepared=$false;groupSubmitted=$false}
  [ordered]@{status='BLOCKED';phase='group-preparation';source=$PreparationSource;workspaceId=$scope.workspaceId;reason=$_.Exception.Message;diagnosticPath=$path;submitted=$false;readInvokedAgain=$false;navigatedAgain=$false;groupInvoked=$false;step3Pass=$false;snapshotValidated=$false}
 }
}
