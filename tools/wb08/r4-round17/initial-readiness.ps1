param([ValidateRange(0,30)][int]$MaxWaitSeconds=25,[ValidateRange(1,12)][int]$ObservationIndex=1)
# Observation only. The wrapper fixes this index and checks the six-material
# round17 dependency manifest. No focus, navigation, click, intent or file write.
$R17ReadinessEntryClock=[Diagnostics.Stopwatch]::StartNew()
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'

function Read-R17ReadinessReceipt([string]$Name){
 if($Name-cnotmatch'^(?:bridge-start-product|bridge-initial-casefield-readiness-observe-(?:0[1-9]|1[0-2]))\.json$'){throw 'R17_READINESS_RECEIPT_NAME'}
 $path=Join-Path $RunDir $Name;$item=Get-Item -LiteralPath $path -Force -ErrorAction Stop
 if($item.PSIsContainer-or($item.Attributes-band[IO.FileAttributes]::ReparsePoint)){throw 'R17_READINESS_RECEIPT_NOT_PLAIN'}
 $bytes=[IO.File]::ReadAllBytes($path);$h=[Security.Cryptography.SHA256]::Create()
 try{$sha=([BitConverter]::ToString($h.ComputeHash($bytes))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}
 [pscustomobject]@{path=$path;bytes=$bytes.Length;sha256=$sha;value=(([Text.UTF8Encoding]::new($false,$true)).GetString($bytes).TrimStart([char]0xfeff)|ConvertFrom-Json)}
}
function Assert-R17ReadinessBridge($Receipt){
 if($Receipt.success-isnot[bool]-or!$Receipt.success-or$Receipt.identity-cne'DESKTOP-NTBK127\小李'-or$Receipt.elevated-isnot[bool]-or$Receipt.elevated-or$Receipt.session-ne1-or@($Receipt.output).Count-ne1-or$Receipt.expectedRemoteSha256-cnotmatch'^[a-f0-9]{64}$'-or$Receipt.remoteSha256-cne$Receipt.expectedRemoteSha256){throw 'R17_READINESS_BRIDGE_BINDING'}
}
function Get-R17ReadinessStartAnchor {
 $fact=Read-R17ReadinessReceipt 'bridge-start-product.json';$r=$fact.value;Assert-R17ReadinessBridge $r;$started=$r.output[0];$windows=@($started.windows)
 if($started.intent.run-cne'full17-20261116-01'-or$started.intent.entry-cne(Join-Path $Install 'start-portable.cmd')-or$started.intent.launcher-ine(Join-Path $env:SystemRoot 'System32\cmd.exe')-or$started.intent.parameters-cne'/d /c start-portable.cmd'-or$started.intent.identity-cne'DESKTOP-NTBK127\小李'-or$windows.Count-ne1){throw 'R17_READINESS_START_RECEIPT_BINDING'}
 $window=$windows[0];if(($window.Id-isnot[int]-and$window.Id-isnot[long])-or$window.Id-le0-or$window.SessionId-ne1-or$window.startedUtc-cnotmatch'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}Z$'){throw 'R17_READINESS_START_WINDOW_BINDING'}
 $null=[DateTimeOffset]::Parse($window.startedUtc)
 [pscustomobject]@{mainPid=$window.Id;startedUtc=$window.startedUtc;session=1;receiptPath=$fact.path;receiptSha256=$fact.sha256}
}
function Get-R17ReadinessBudget($Anchor,[ValidateRange(1,12)][int]$Index){
 $rows=@();$sum=[long]0
 for($i=1;$i-le12;$i++){
  $name='bridge-initial-casefield-readiness-observe-{0:D2}.json'-f$i;$path=Join-Path $RunDir $name
  if($i-ge$Index){if(Test-Path -LiteralPath $path){throw 'R17_READINESS_CURRENT_OR_FUTURE_RECEIPT_EXISTS'};continue}
  $fact=Read-R17ReadinessReceipt $name;$r=$fact.value;Assert-R17ReadinessBridge $r;$v=$r.output[0]
  if($v.kind-cne'R17_INITIAL_READINESS_OBSERVATION'-or$v.run-cne'full17-20261116-01'-or$v.observationIndex-ne$i-or$v.expectedLabel-cne('initial-casefield-readiness-observe-{0:D2}'-f$i)-or$v.status-cne'PENDING_INITIAL_STATUS'-or$v.anchor.mainPid-ne$Anchor.mainPid-or$v.anchor.startedUtc-cne$Anchor.startedUtc-or$v.anchor.receiptSha256-cne$Anchor.receiptSha256){throw 'R17_READINESS_PREDECESSOR_NOT_PENDING_OR_SAME_START'}
  foreach($flag in @('clicked','navigated','focused','intentWritten','caseCreated','parentCreated','productStarted','submitted')){if($v.$flag-isnot[bool]-or$v.$flag){throw 'R17_READINESS_PREDECESSOR_ACTUATED'}}
  foreach($field in @('elapsedMs','priorElapsedMs','totalElapsedMs')){if($v.$field-isnot[int]-and$v.$field-isnot[long]){throw 'R17_READINESS_PREDECESSOR_BUDGET_INVALID'}}
  if($v.elapsedMs-lt0-or$v.elapsedMs-gt30000-or$v.priorElapsedMs-ne$sum-or$v.totalElapsedMs-ne($sum+$v.elapsedMs)){throw 'R17_READINESS_PREDECESSOR_BUDGET_INVALID'}
  $sum+=$v.elapsedMs;if($sum-ge360000){throw 'R17_READINESS_TOTAL_BUDGET_SPENT'}
  $rows+=@([ordered]@{index=$i;receiptPath=$fact.path;sha256=$fact.sha256;elapsedMs=$v.elapsedMs})
 }
 [pscustomobject]@{priorElapsedMs=$sum;previous=$rows;maxObservations=12;maxTotalElapsedMs=360000}
}
function Get-R17ReadinessRect($Rectangle){
 $r=[ordered]@{};foreach($pair in @(@('x','X'),@('y','Y'),@('width','Width'),@('height','Height'))){$value=$Rectangle.($pair[1]);if($null-eq$value-or[double]::IsNaN([double]$value)-or[double]::IsInfinity([double]$value)){throw 'R17_READINESS_RECT_UNAVAILABLE'};$r[$pair[0]]=[double]$value};$r
}
function Test-R17ReadinessRect($Rect){if(!$Rect){return $false};foreach($key in @('x','y','width','height')){if($null-eq$Rect.$key-or[double]::IsNaN([double]$Rect.$key)-or[double]::IsInfinity([double]$Rect.$key)){return $false}};$Rect.width-gt0-and$Rect.height-gt0}
function Test-R17ReadinessIntersection($Rect,$Window){(Test-R17ReadinessRect $Rect)-and(Test-R17ReadinessRect $Window)-and[Math]::Min($Rect.x+$Rect.width,$Window.x+$Window.width)-gt[Math]::Max($Rect.x,$Window.x)-and[Math]::Min($Rect.y+$Rect.height,$Window.y+$Window.height)-gt[Math]::Max($Rect.y,$Window.y)}
function Test-R17ReadinessContext($Context){
 if(!$Context-or$Context.identity-cne'DESKTOP-NTBK127\小李'-or$Context.session-ne1-or$Context.elevated-isnot[bool]-or$Context.elevated-or$Context.psVersion-notmatch'^5\.1\.'-or$Context.apartment-cne'STA'-or$Context.effectivePolicy-cne'Restricted'-or$null-ne$Context.processPolicy){return $false}
 $scopes=@($Context.scopes);if($scopes.Count-ne5-or@($scopes|Where-Object{$_.policy-cne'Undefined'}).Count-or((@($scopes.scope|Sort-Object)-join',')-cne'CurrentUser,LocalMachine,MachinePolicy,Process,UserPolicy')){return $false}
 $line=$Context.commandLine
 $line-match'(?i)-NoProfile\b'-and$line-match'(?i)-NonInteractive\b'-and$line-match'(?i)-STA\b'-and$line-match'(?i)-WindowStyle\s+Hidden\b'-and$line-match'(?i)-EncodedCommand\b'-and$line-notmatch'(?i)-(?:ExecutionPolicy|ep)\s+Bypass'
}
function Read-R17SafeUiaProp($Object,[string]$Property,[hashtable]$Diag=$null,[string]$Label=$Property){
 try{
  if($null-eq$Object){throw 'R17_READINESS_UIA_OBJECT_UNAVAILABLE'}
  $prop=$Object.PSObject.Properties[$Property];if($null-eq$prop){throw 'R17_READINESS_UIA_PROPERTY_MISSING'}
  # Calling the adapter getter as a method prevents silent CLR getter failures.
  $value=$prop.GetType().GetProperty('Value').GetValue($prop,$null)
  if($null-ne$Diag){if(!$Diag.ContainsKey('propertyTypes')){$Diag.propertyTypes=@{}};$Diag.propertyTypes[$Label]=if($null-eq$value){$null}else{$value.GetType().FullName}}
  return ,$value
 }catch{
  $errorObject=$_.Exception
  while($null-ne$errorObject.InnerException-and$errorObject.GetType().FullName-in@('System.Reflection.TargetInvocationException','System.Management.Automation.MethodInvocationException','System.Management.Automation.GetValueInvocationException')){$errorObject=$errorObject.InnerException}
  if($null-ne$Diag){$Diag.property=$Label;$Diag.subCondition='PROPERTY_READ_FAILED';$Diag.errorType=$errorObject.GetType().FullName;$Diag.hresult=$errorObject.HResult}
  # Provider messages and values can contain case content; only types/codes escape.
  throw 'R17_READINESS_UIA_PROPERTY_UNAVAILABLE'
 }
}
function Get-R17ReadinessTree($Main,[ValidateRange(1,1800)][int]$Limit=1800,[scriptblock]$ReadElements={param($Root)@($Root.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition))},[hashtable]$Diag=@{}){
 $Diag.Clear();$Diag.stage='MAIN';$Diag.failedIndex=$null;$Diag.subCondition=$null;$Diag.property=$null;$Diag.propertyTypes=@{};$Diag.errorType=$null;$Diag.hresult=$null;$Diag.enumeratedCount=$null;$Diag.readCount=0;$Diag.complete=$false
 try{
  $mainState=Read-R17SafeUiaProp $Main 'Current' $Diag;$mainPid=Read-R17SafeUiaProp $mainState 'ProcessId' $Diag
  if(($mainPid-isnot[int]-and$mainPid-isnot[long])-or$mainPid-le0){throw 'R17_READINESS_TREE_MAIN_UNAVAILABLE'}
  $Diag.stage='ENUMERATE';$elements=@(& $ReadElements $Main);$Diag.enumeratedCount=$elements.Count
  if($elements.Count-gt$Limit){throw 'R17_READINESS_TREE_LIMIT_EXCEEDED'}
  $Diag.stage='NODE';$rows=@(for($index=0;$index-lt$elements.Count;$index++){
   # Every node is accounted for. A stale provider/property is not skipped.
   $Diag.failedIndex=$index;$Diag.propertyTypes=@{};$p=Read-R17SafeUiaProp $elements[$index] 'Current' $Diag;$password=Read-R17SafeUiaProp $p 'IsPassword' $Diag
   if($password-isnot[bool]-or$password){$Diag.property='IsPassword';$Diag.subCondition=if($password-isnot[bool]){'PASSWORD_NOT_BOOL'}else{'PASSWORD_TRUE'};throw 'R17_READINESS_TREE_UNEXPECTED_PASSWORD_OR_UNAVAILABLE'}
   $name=Read-R17SafeUiaProp $p 'Name' $Diag;$controlType=Read-R17SafeUiaProp $p 'ControlType' $Diag;$type=Read-R17SafeUiaProp $controlType 'ProgrammaticName' $Diag 'ControlType.ProgrammaticName'
   $nodePid=Read-R17SafeUiaProp $p 'ProcessId' $Diag;$enabled=Read-R17SafeUiaProp $p 'IsEnabled' $Diag;$offscreen=Read-R17SafeUiaProp $p 'IsOffscreen' $Diag
   $failure=if($name-isnot[string]){@('NAME_NOT_STRING','Name')}elseif($type-isnot[string]){@('CONTROL_TYPE_NOT_STRING','ControlType.ProgrammaticName')}elseif(!$type.StartsWith('ControlType.')){@('CONTROL_TYPE_PREFIX','ControlType.ProgrammaticName')}elseif($nodePid-isnot[int]-and$nodePid-isnot[long]){@('PID_NOT_INTEGER','ProcessId')}elseif($nodePid-ne$mainPid){@('PID_DIFFERS','ProcessId')}elseif($enabled-isnot[bool]){@('ENABLED_NOT_BOOL','IsEnabled')}elseif($offscreen-isnot[bool]){@('OFFSCREEN_NOT_BOOL','IsOffscreen')}
   if($failure){$Diag.subCondition=$failure[0];$Diag.property=$failure[1];throw 'R17_READINESS_TREE_NODE_UNAVAILABLE_OR_FOREIGN'}
   $Diag.readCount++;[ordered]@{name=$name;type=$type.Substring('ControlType.'.Length);pid=$nodePid;enabled=$enabled;offscreen=$offscreen}
  })
  $Diag.stage='FINAL_IDENTITY';$Diag.failedIndex=$null;$afterState=Read-R17SafeUiaProp $Main 'Current' $Diag;$afterPid=Read-R17SafeUiaProp $afterState 'ProcessId' $Diag
  if($rows.Count-ne$elements.Count-or$afterPid-ne$mainPid){throw 'R17_READINESS_TREE_CHANGED'}
  $Diag.stage='COMPLETE';$Diag.complete=$true
  [pscustomobject]@{complete=$true;count=$elements.Count;elements=$rows;mainPid=$mainPid;limit=$Limit}
 }catch{
  $errorObject=$_.Exception
  while($null-ne$errorObject.InnerException-and$errorObject.GetType().FullName-in@('System.Reflection.TargetInvocationException','System.Management.Automation.MethodInvocationException','System.Management.Automation.GetValueInvocationException')){$errorObject=$errorObject.InnerException}
  if(!$Diag.errorType){$Diag.errorType=$errorObject.GetType().FullName;$Diag.hresult=$errorObject.HResult}
  if($_.Exception.Message-cmatch'^R17_READINESS_[A-Z_]+$'){throw}
  throw 'R17_READINESS_TREE_MEASUREMENT_UNAVAILABLE'
 }
}
function Get-R17FieldCandidates($Main,[hashtable]$Diag){
 $Diag.complete=$false
 $id=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Edit)
 $elements=@($Main.FindAll([Windows.Automation.TreeScope]::Descendants,$id));if($elements.Count-gt1800){throw 'R17_READINESS_FIELD_CANDIDATE_LIMIT'}
 foreach($element in $elements){
  $p=Read-R17SafeUiaProp $element 'Current' $Diag
  # Metadata projection only: never read Name, Value, or a ValuePattern here.
  $row=[ordered]@{automationId=(Read-R17SafeUiaProp $p 'AutomationId' $Diag);className=(Read-R17SafeUiaProp $p 'ClassName' $Diag);frameworkId=(Read-R17SafeUiaProp $p 'FrameworkId' $Diag);pid=(Read-R17SafeUiaProp $p 'ProcessId' $Diag);enabled=(Read-R17SafeUiaProp $p 'IsEnabled' $Diag);offscreen=(Read-R17SafeUiaProp $p 'IsOffscreen' $Diag)}
  foreach($key in @('automationId','className','frameworkId','pid','enabled','offscreen')){
   $value=$row[$key];$safe=$null-eq$value-or$(if($key-eq'pid'){$value-is[int]-or$value-is[long]}elseif($key-in@('enabled','offscreen')){$value-is[bool]}else{$value-is[string]})
   if(!$safe){$Diag.subCondition='CANDIDATE_METADATA_TYPE';$Diag.property=$key;throw 'R17_READINESS_FIELD_CANDIDATE_TYPE'}
  }
  $row
 }
 $Diag.complete=$true
}
function Get-R17InitialVerdict($Sample){
 $reasons=@();$product=$Sample.product;$anchor=$Sample.anchor;$fields=@($Sample.fields);$buttons=@($Sample.buttons);$chars=$null;$buttonCondition=$null
 if($Sample.contextError){$reasons+=@('CONTEXT_OR_MEASUREMENT_UNAVAILABLE')}
 if($Sample.treeComplete-isnot[bool]-or!$Sample.treeComplete){$reasons+=@('COMPLETE_TREE_REQUIRED')}
 if(!(Test-R17ReadinessContext $Sample.context)){$reasons+=@('ORDINARY_CONTEXT_DIFFERS')}
 if(!$anchor-or!$product-or($anchor.mainPid-isnot[int]-and$anchor.mainPid-isnot[long])-or$anchor.mainPid-le0-or$product.mainPid-ne$anchor.mainPid-or$Sample.mainPid-ne$anchor.mainPid-or$product.startedUtc-cne$anchor.startedUtc-or$product.identity-cne'DESKTOP-NTBK127\小李'-or$product.session-ne1){$reasons+=@('START_PID_OR_TIME_DIFFERS')}
 if(!(Test-R17ReadinessRect $Sample.mainRect)){$reasons+=@('MAIN_WINDOW_UNMEASURABLE')}
 if(@($Sample.errors).Count){$reasons+=@('PRODUCT_ERROR')}
 if($Sample.createIntentExists-or$Sample.parentIntentExists-or$Sample.positiveCaseExists){$reasons+=@('CREATE_OR_PARENT_ALREADY_RECORDED')}
 if($fields.Count-ne1){$reasons+=@('CASE_FIELD_NOT_UNIQUE')}else{$f=$fields[0];if($f.type-cne'ControlType.Edit'-or$f.pid-ne$anchor.mainPid-or$f.password-isnot[bool]-or$f.password-or$f.enabled-isnot[bool]-or$f.offscreen-isnot[bool]-or$f.readOnly-isnot[bool]-or$f.value-isnot[string]-or!(Test-R17ReadinessRect $f.rect)){$reasons+=@('CASE_FIELD_UNMEASURABLE_OR_UNBOUND')}else{$chars=$f.value.Length}}
 if($buttons.Count-ne1){$reasons+=@('CREATE_BUTTON_NOT_UNIQUE')}else{$b=$buttons[0];if($b.type-cne'ControlType.Button'-or$b.pid-ne$anchor.mainPid-or$b.enabled-isnot[bool]-or$b.offscreen-isnot[bool]-or!(Test-R17ReadinessRect $b.rect)){$reasons+=@('CREATE_BUTTON_UNMEASURABLE_OR_UNBOUND')}}
 $busy=@($Sample.busy);$explicitBusy=$busy.Count-gt0-and@($busy|Where-Object{$_-isnot[string]-or$_-notmatch'^正在(?:处理工作区操作|读取工作区|加载工作区|打开工作区)'}).Count-eq0
 if($busy.Count-and!$explicitBusy){$reasons+=@('UNRECOGNIZED_BUSY_STATE')}
 $status='BLOCKED'
 if(!$reasons.Count){
  $empty=[string]::IsNullOrWhiteSpace($fields[0].value);$buttonCondition=if($empty){'DISABLED_EXPECTED_EMPTY_LABEL'}else{'ENABLED_REQUIRED_NONEMPTY_LABEL'}
  if($empty-and$buttons[0].enabled){$reasons+=@('EMPTY_LABEL_CREATE_STATE_DIFFERS')}
  if(!$reasons.Count-and$explicitBusy){$status='PENDING_INITIAL_STATUS'}
  elseif(!$reasons.Count){
   if(!$fields[0].enabled-or$fields[0].readOnly-or$fields[0].offscreen-or!(Test-R17ReadinessIntersection $fields[0].rect $Sample.mainRect)){$reasons+=@('CASE_FIELD_NOT_READY')}
   if($buttons[0].offscreen-or!(Test-R17ReadinessIntersection $buttons[0].rect $Sample.mainRect)){$reasons+=@('CREATE_BUTTON_NOT_VISIBLE')}
   if(!$empty-and!$buttons[0].enabled){$reasons+=@('CREATE_BUTTON_NOT_ENABLED')}
   if(!$reasons.Count){$status=if($empty){'READY_TO_FILL'}else{'READY_TO_CREATE'}}
  }
 }
 [ordered]@{status=$status;reasons=$reasons;caseLabelChars=$chars;createButtonCondition=$buttonCondition}
}
function Read-R17InitialSample($Anchor){
 $sample=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');anchor=$Anchor;context=$null;product=$null;mainPid=$null;mainRect=$null;fields=@();buttons=@();busy=@();errors=@();contextError=$null;treeCount=$null;treeComplete=$false;treeDiagnostics=@{};fieldCandidates=@();fieldCandidateDiagnostics=@{};createIntentExists=(Test-Path -LiteralPath (Join-Path $RunDir 'create-intent.json'));parentIntentExists=(Test-Path -LiteralPath (Join-Path $RunDir 'parent-intent.json'));positiveCaseExists=(Test-Path -LiteralPath (Join-Path $RunDir 'positive-case.json'))};$main=$null
 try{
  $identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;$session=(Get-Process -Id $PID).SessionId;$principal=[Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
  $sample.context=[ordered]@{identity=$identity;session=$session;elevated=$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator);psVersion=$PSVersionTable.PSVersion.ToString();apartment=[Threading.Thread]::CurrentThread.GetApartmentState().ToString();effectivePolicy=(Get-ExecutionPolicy).ToString();processPolicy=$env:PSExecutionPolicyPreference;scopes=@(Get-ExecutionPolicy -List|ForEach-Object{[ordered]@{scope=$_.Scope.ToString();policy=$_.ExecutionPolicy.ToString()}});commandLine=(Get-CimInstance Win32_Process -Filter ('ProcessId = '+$PID) -ErrorAction Stop).CommandLine}
  $sample.product=Get-StepProcess;$main=Get-R17Main;$sample.mainPid=$main.Current.ProcessId;$sample.mainRect=Get-R17ReadinessRect $main.Current.BoundingRectangle
  $id=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::AutomationIdProperty,'case-label')
  $sample.fields=@(foreach($field in @($main.FindAll([Windows.Automation.TreeScope]::Descendants,$id))){$p=$field.Current;$pattern=$null;$value=$null;$readOnly=$null;if(!$p.IsPassword-and$field.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$pattern)){$value=$pattern.Current.Value;$readOnly=$pattern.Current.IsReadOnly};[ordered]@{type=$p.ControlType.ProgrammaticName;pid=$p.ProcessId;password=$p.IsPassword;enabled=$p.IsEnabled;offscreen=$p.IsOffscreen;readOnly=$readOnly;value=$value;rect=(Get-R17ReadinessRect $p.BoundingRectangle)}})
  $name=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,'创建工作区')
  $sample.buttons=@(foreach($button in @($main.FindAll([Windows.Automation.TreeScope]::Descendants,$name))){$p=$button.Current;if($p.ControlType-ne[Windows.Automation.ControlType]::Button){continue};[ordered]@{type=$p.ControlType.ProgrammaticName;pid=$p.ProcessId;enabled=$p.IsEnabled;offscreen=$p.IsOffscreen;rect=(Get-R17ReadinessRect $p.BoundingRectangle)}})
  $tree=Get-R17ReadinessTree $main -Limit 1800 -Diag $sample.treeDiagnostics;$sample.treeCount=$tree.count;$sample.treeComplete=$tree.complete
  $sample.busy=@($tree.elements|Where-Object{$_.type-ceq'Text'-and$_.name-match'^正在(?:处理工作区操作|读取工作区|加载工作区|打开工作区)'}|ForEach-Object{$_.name}|Select-Object -Unique)
  $sample.errors=@($tree.elements|Where-Object{$_.name-match'[（(][A-Z][A-Z0-9_]{2,}[）)]|已阻止继续处理'}|ForEach-Object{$_.name}|Select-Object -Unique)
  $afterProduct=Get-StepProcess;$afterMain=Get-R17Main
  if($afterProduct.mainPid-ne$sample.product.mainPid-or$afterProduct.startedUtc-cne$sample.product.startedUtc-or$afterMain.Current.ProcessId-ne$Anchor.mainPid){throw 'R17_READINESS_CONTEXT_CHANGED_DURING_SAMPLE'}
  $sample.createIntentExists=$sample.createIntentExists-or(Test-Path -LiteralPath (Join-Path $RunDir 'create-intent.json'));$sample.parentIntentExists=$sample.parentIntentExists-or(Test-Path -LiteralPath (Join-Path $RunDir 'parent-intent.json'));$sample.positiveCaseExists=$sample.positiveCaseExists-or(Test-Path -LiteralPath (Join-Path $RunDir 'positive-case.json'))
 }catch{$sample.contextError=$_.Exception.Message}
 if($null-ne$main-and$sample.fields.Count-eq0){
  try{$sample.fieldCandidates=@(Get-R17FieldCandidates $main $sample.fieldCandidateDiagnostics)}catch{$sample.fieldCandidateDiagnostics.complete=$false}
 }
 [pscustomobject]$sample
}
function Wait-R17InitialReadiness([scriptblock]$ReadSample,[ValidateRange(0,30)][int]$Seconds=25,[ValidateRange(1,12)][int]$Index=1,$Budget,$Clock=$null){
 if(!$Clock){$Clock=[Diagnostics.Stopwatch]::StartNew()};$history=@();$last=$null;$verdict=$null;$reason=$null
 do{
  if($Clock.ElapsedMilliseconds-gt30000){$reason='OBSERVATION_EXCEEDED_30_SECONDS';break}
  if(([long]$Budget.priorElapsedMs+$Clock.ElapsedMilliseconds)-gt360000){$reason='TOTAL_READINESS_BUDGET_EXCEEDED';break}
  $last=&$ReadSample;$verdict=Get-R17InitialVerdict $last
  $history+=@([ordered]@{utc=$last.utc;elapsedMs=$Clock.ElapsedMilliseconds;status=$verdict.status;reasons=$verdict.reasons;busy=$last.busy})
  if($Clock.ElapsedMilliseconds-gt30000){$reason='OBSERVATION_EXCEEDED_30_SECONDS';break}
  if(([long]$Budget.priorElapsedMs+$Clock.ElapsedMilliseconds)-gt360000){$reason='TOTAL_READINESS_BUDGET_EXCEEDED';break}
  if($verdict.status-cne'PENDING_INITIAL_STATUS'-or$Clock.ElapsedMilliseconds-ge($Seconds*1000)){break}
  $remaining=[Math]::Max(0,($Seconds*1000)-$Clock.ElapsedMilliseconds);if($remaining-gt0){Start-Sleep -Milliseconds ([int][Math]::Min(200,$remaining))}
 }while($Clock.ElapsedMilliseconds-le30000)
 $elapsed=[long]$Clock.ElapsedMilliseconds
 if($elapsed-gt30000){$reason='OBSERVATION_EXCEEDED_30_SECONDS'}elseif(([long]$Budget.priorElapsedMs+$elapsed)-gt360000){$reason='TOTAL_READINESS_BUDGET_EXCEEDED'}
 $status=if($reason){'FAIL'}elseif($verdict){$verdict.status}else{'FAIL'}
 [ordered]@{kind='R17_INITIAL_READINESS_OBSERVATION';run='full17-20261116-01';status=$status;reason=$reason;reasons=$verdict.reasons;observationIndex=$Index;expectedLabel=('initial-casefield-readiness-observe-{0:D2}'-f$Index);anchor=$last.anchor;elapsedMs=$elapsed;priorElapsedMs=$Budget.priorElapsedMs;totalElapsedMs=([long]$Budget.priorElapsedMs+$elapsed);maxWaitSeconds=$Seconds;maxObservations=12;maxTotalElapsedMs=360000;observations=$history.Count;history=$history;lastSample=$last;caseLabelChars=$verdict.caseLabelChars;createButtonCondition=$verdict.createButtonCondition;clicked=$false;navigated=$false;focused=$false;intentWritten=$false;caseCreated=$false;parentCreated=$false;productStarted=$false;submitted=$false}
}
try{
 . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'),[Text.Encoding]::UTF8)))
 $anchor=Get-R17ReadinessStartAnchor;$budget=Get-R17ReadinessBudget $anchor $ObservationIndex
 Wait-R17InitialReadiness {Read-R17InitialSample $anchor} $MaxWaitSeconds $ObservationIndex $budget $R17ReadinessEntryClock
}catch{[ordered]@{kind='R17_INITIAL_READINESS_OBSERVATION';run='full17-20261116-01';status='FAIL';reason=$_.Exception.Message;observationIndex=$ObservationIndex;elapsedMs=$R17ReadinessEntryClock.ElapsedMilliseconds;clicked=$false;navigated=$false;focused=$false;intentWritten=$false;caseCreated=$false;parentCreated=$false;productStarted=$false;submitted=$false}}
