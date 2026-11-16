param([ValidateRange(0,30)][int]$MaxWaitSeconds=30)
# Read-only readiness observation. No intent, focus, navigation, value write,
# invoke, product start or case action is performed by this entrypoint.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'),[Text.Encoding]::UTF8)))

function Get-Step03BasicRect($Rectangle){
 [ordered]@{x=[double]$Rectangle.X;y=[double]$Rectangle.Y;width=[double]$Rectangle.Width;height=[double]$Rectangle.Height}
}
function Test-Step03BasicRect($Target,$Window){
 if(!$Target-or!$Window){return $false}
 foreach($rect in @($Target,$Window)){foreach($key in @('x','y','width','height')){if($null-eq$rect.$key-or[double]::IsNaN([double]$rect.$key)-or[double]::IsInfinity([double]$rect.$key)){return $false}};if($rect.width-le0-or$rect.height-le0){return $false}}
 [Math]::Min($Target.x+$Target.width,$Window.x+$Window.width)-gt[Math]::Max($Target.x,$Window.x)-and[Math]::Min($Target.y+$Target.height,$Window.y+$Window.height)-gt[Math]::Max($Target.y,$Window.y)
}
function Get-Step03BasicVerdict($Sample){
 $reasons=@()
 if($Sample.contextError){$reasons+=@('CONTEXT_BINDING_FAILED')}
 if(!$Sample.product-or$Sample.mainPid-ne$Sample.product.mainPid){$reasons+=@('MAIN_PID_DIFFERS')}
 if(@($Sample.busy).Count){$reasons+=@('WORKSPACE_BUSY')}
 if(@($Sample.errors).Count){$reasons+=@('PRODUCT_ERROR')}
 if($Sample.createIntentExists-or$Sample.positiveCaseExists){$reasons+=@('CREATE_ALREADY_RECORDED')}
 $fields=@($Sample.fields);$buttons=@($Sample.buttons)
 if($fields.Count-ne1){$reasons+=@('CASE_FIELD_NOT_UNIQUE')}else{
  $field=$fields[0]
  if($field.type-cne'ControlType.Edit'-or$field.pid-ne$Sample.product.mainPid-or$field.enabled-ne$true-or$field.offscreen-ne$false-or$field.readOnly-ne$false-or!(Test-Step03BasicRect $field.rect $Sample.mainRect)){$reasons+=@('CASE_FIELD_NOT_READY')}
 }
 if($buttons.Count-ne1){$reasons+=@('CREATE_BUTTON_NOT_UNIQUE')}else{
  $button=$buttons[0]
  if($button.pid-ne$Sample.product.mainPid-or$button.offscreen-ne$false-or!(Test-Step03BasicRect $button.rect $Sample.mainRect)){$reasons+=@('CREATE_BUTTON_NOT_VISIBLE_OR_SAME_PID')}
 }
 $status='BLOCKED';$chars=$null;$buttonReason=$null
 if($fields.Count-eq1-and$buttons.Count-eq1){
  if($fields[0].value-isnot[string]){$reasons+=@('CASE_FIELD_VALUE_UNAVAILABLE')}
  else{
   $chars=$fields[0].value.Length
   if([string]::IsNullOrWhiteSpace($fields[0].value)){
    $buttonReason='DISABLED_EXPECTED_EMPTY_LABEL'
    if($buttons[0].enabled-ne$false){$reasons+=@('EMPTY_LABEL_CREATE_STATE_DIFFERS')}
    if(!$reasons.Count){$status='READY_TO_FILL'}
   }else{
    $buttonReason='ENABLED_REQUIRED_NONEMPTY_LABEL'
    if($buttons[0].enabled-ne$true){$reasons+=@('CREATE_BUTTON_NOT_ENABLED')}
    if(!$reasons.Count){$status='READY_TO_CREATE'}
   }
  }
 }
 [ordered]@{status=$status;reasons=$reasons;caseLabelChars=$chars;createButtonCondition=$buttonReason}
}
function Read-Step03BasicSample {
 $sample=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');product=$null;mainPid=$null;mainRect=$null;fields=@();buttons=@();busy=@();errors=@();contextError=$null;treeCount=$null;createIntentExists=(Test-Path -LiteralPath (Join-Path $RunDir 'create-intent.json'));positiveCaseExists=(Test-Path -LiteralPath (Join-Path $RunDir 'positive-case.json'))}
 try{
  $sample.product=Get-StepProcess
  $main=Get-R4Main;$sample.mainPid=$main.Current.ProcessId;$sample.mainRect=Get-Step03BasicRect $main.Current.BoundingRectangle
  $id=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::AutomationIdProperty,'case-label')
  $rawFields=@($main.FindAll([Windows.Automation.TreeScope]::Descendants,$id))
  $sample.fields=@(foreach($field in $rawFields){$props=$field.Current;$pattern=$null;$value=$null;$readOnly=$null;if($field.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$pattern)){$value=$pattern.Current.Value;$readOnly=$pattern.Current.IsReadOnly};[ordered]@{name=$props.Name;type=$props.ControlType.ProgrammaticName;id=$props.AutomationId;pid=$props.ProcessId;enabled=$props.IsEnabled;offscreen=$props.IsOffscreen;readOnly=$readOnly;value=$value;rect=(Get-Step03BasicRect $props.BoundingRectangle)}})
  $name=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,'创建工作区')
  $sample.buttons=@(foreach($button in @($main.FindAll([Windows.Automation.TreeScope]::Descendants,$name))){$props=$button.Current;if($props.ControlType-ne[Windows.Automation.ControlType]::Button){continue};[ordered]@{name=$props.Name;pid=$props.ProcessId;enabled=$props.IsEnabled;offscreen=$props.IsOffscreen;rect=(Get-Step03BasicRect $props.BoundingRectangle)}})
  $tree=Get-R4Tree -Limit 1800;$sample.treeCount=$tree.count
  $sample.busy=@($tree.elements|Where-Object{$_.name-match'^正在处理工作区操作|^正在读取工作区|^正在加载工作区|^正在打开工作区'}|ForEach-Object{$_.name}|Select-Object -Unique)
  $sample.errors=@($tree.elements|Where-Object{$_.name-match'[（(][A-Z][A-Z0-9_]{2,}[）)]|已阻止继续处理'}|ForEach-Object{$_.name}|Select-Object -Unique)
  # Reacquire the main window and bound process after the tree read as well.
  $afterProduct=Get-StepProcess;$afterMain=Get-R4Main
  if($afterProduct.mainPid-ne$sample.product.mainPid-or$afterProduct.startedUtc-cne$sample.product.startedUtc-or$afterMain.Current.ProcessId-ne$sample.product.mainPid){throw 'READINESS_CONTEXT_CHANGED_DURING_SAMPLE'}
 }catch{$sample.contextError=$_.Exception.Message}
 [pscustomobject]$sample
}
function Wait-Step03BasicReadiness([scriptblock]$ReadSample,[ValidateRange(0,30)][int]$Seconds=30){
 $watch=[Diagnostics.Stopwatch]::StartNew();$history=@();$last=$null;$verdict=$null
 do{
  $last=&$ReadSample;$verdict=Get-Step03BasicVerdict $last
  $history+=@([ordered]@{utc=$last.utc;elapsedMs=$watch.ElapsedMilliseconds;status=$verdict.status;reasons=$verdict.reasons;caseLabelChars=$verdict.caseLabelChars;fieldEnabled=$(if(@($last.fields).Count-eq1){$last.fields[0].enabled}else{$null});buttonEnabled=$(if(@($last.buttons).Count-eq1){$last.buttons[0].enabled}else{$null});busy=$last.busy})
  if($verdict.status-ne'BLOCKED'-or$last.contextError-or$last.createIntentExists-or$last.positiveCaseExists-or$watch.Elapsed.TotalSeconds-ge$Seconds){break}
  $remaining=[Math]::Max(0,($Seconds*1000)-$watch.ElapsedMilliseconds);if($remaining-gt0){Start-Sleep -Milliseconds ([int][Math]::Min(250,$remaining))}
 }while($watch.Elapsed.TotalSeconds-le$Seconds)
 [ordered]@{status=$verdict.status;reasons=$verdict.reasons;caseLabelChars=$verdict.caseLabelChars;createButtonCondition=$verdict.createButtonCondition;elapsedMs=$watch.ElapsedMilliseconds;maxWaitSeconds=$Seconds;observations=$history.Count;history=$history;lastSample=$last;clicked=$false;navigated=$false;focused=$false;intentWritten=$false;caseCreated=$false;productStarted=$false;fullR4Allowed=$false}
}
Wait-Step03BasicReadiness {Read-Step03BasicSample} $MaxWaitSeconds
