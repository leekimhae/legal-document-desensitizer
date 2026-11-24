# Definitions only. No secret input API and no business action while loading.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'preview-ui.ps1'),[Text.Encoding]::UTF8)))
Add-Type -AssemblyName System.Windows.Forms
function Test-R18NativeSecretPrompt { [R18Ui.Native]::HasVisibleSecretPrompt() }
function Assert-R18NoSecretPrompt {if(Test-R18NativeSecretPrompt){throw 'NATIVE_SECRET_PROMPT_ACTIVE_USER_INPUT_ONLY'}}
function Get-R18LaterScope([ValidateSet('positive','negative')][string]$Kind='positive'){
 $p=[IO.File]::ReadAllText((Join-Path $RunDir 'step01-materials.json'))|ConvertFrom-Json
 if($p.status -cne 'PASS'){throw 'R18_STEP01_BINDING_NOT_VALID'}
 $case=if($Kind -ceq 'negative'){[IO.File]::ReadAllText((Join-Path $RunDir 'negative-case.json'))|ConvertFrom-Json}else{$p.workspace}
 $label=if($Kind -ceq 'negative'){'负例'}else{'正例'}
 $directory=if($Kind -ceq 'negative'){'negative'}else{'positive'}
 $expected=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) ('WB08-R4-Round18-20261124-37\'+$directory+'\02_Agent脱敏材料')
 if($case.publishRoot -ine $expected -or $case.caseLabel -cne ('WB08-R18-20261124-37-'+$label) -or $case.workspaceId -cnotmatch '^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'){throw 'R18_LATER_CASE_OR_OUTPUT_BINDING'}
 $case
}
function Assert-R18LaterCase([ValidateSet('positive','negative')][string]$Kind='positive'){
 Assert-R18NoSecretPrompt
 $scope=Get-R18LaterScope $Kind
 $main=Get-R18BoundMain (Get-R18LiveProductBinding 'R18_LATER_PRODUCT_BINDING') 'R18_LATER_PRODUCT_BINDING'
 $tree=Get-R18Tree -Limit 2400 -MainWindow $main
 if(!$tree.count){throw 'R18_UI_TREE_EMPTY'}
 if(($tree.elements.name -join ' ') -notmatch [regex]::Escape($scope.workspaceId)){throw 'R18_LATER_ACTIVE_CASE_DIFFERS'}
 $scope
}
function Get-R18LaterButtonScope([switch]$Opening){
 $product=Get-R18LiveProductBinding 'R18_LATER_PRODUCT_BINDING'
 if($Opening){
  Assert-R18NoSecretPrompt
  $scope=Get-R18LaterScope
 }else{$scope=Assert-R18LaterCase}
 [pscustomobject]@{workspaceId=$scope.workspaceId;product=$product}
}
function Invoke-R18LaterAction([string]$Text,[string]$ActionId){
 $pattern='^'+[regex]::Escape($Text)+'$'
 Set-R18StepPhase 'release-ready'
 $null=Wait-R18EngineControl $Text (Get-R18LaterButtonScope -Opening) -CheckNativePrompt
 Set-R18StepPhase 'release-invoke'
 $result=Invoke-R18Button $pattern $ActionId '受控发布' -GetCaseScope {Get-R18LaterButtonScope} -AllowNoScrollPattern
 if($result.status -cne 'INVOKED'){return $result}
 [ordered]@{status='SUBMITTED';intent=$result.intent;
  requiresUserLocalInput=($Text -cin @('创建加密映射','校验映射三项完整性','输入口令并恢复映射'));
  nativeSecretPromptVisible=(Test-R18NativeSecretPrompt)}
}
function Select-R18LaterTab([ValidateSet('发布','签署','授权读取','恢复')][string]$Text){
 Set-R18StepPhase 'release-entry'
 $product=Get-R18LiveProductBinding 'R18_LATER_PRODUCT_BINDING'
 $mounted=Wait-R18UiRead {
  try{$null=Get-R18Area '受控发布' (Get-R18BoundMain $product 'R18_LATER_PRODUCT_BINDING');$true}
  catch{if($_.Exception.Message -ceq 'R18_AREA_COUNT=0'){$false}else{throw}}
 } 'R18_UI_AREA_TIMEOUT'
 if(!$mounted){
  $entered=Invoke-R18Button '^导出材料' ($stage.id+'-enter-release') -ControlType Hyperlink -GetCaseScope {Get-R18LaterButtonScope}
  if($entered.status -cne 'INVOKED'){return $entered}
 }
 $pattern='^'+[regex]::Escape($Text)+'$'
 $null=Wait-R18Control $pattern -Area '受控发布'
 Set-R18StepPhase 'release-tab'
 $result=Invoke-R18Button $pattern $stage.id '受控发布' -GetCaseScope {Get-R18LaterButtonScope} -AllowNoScrollPattern
 if($result.status -cne 'INVOKED'){return $result}
 [ordered]@{tab=$Text;businessAction=$false}
}
function Set-R18LaterActor {
 Set-R18StepPhase 'release-ready'
 $null=Wait-R18EngineControl '操作人标识' (Get-R18LaterButtonScope -Opening) -EngineControlType Edit -CheckNativePrompt
 Set-R18StepPhase 'recovery-actor'
 $null=Set-R18Edit '^操作人标识$' 'WB08-final-001' '受控发布' -GetCaseScope {Get-R18LaterButtonScope}
 [ordered]@{actor='WB08-final-001';passwordInputSupported=$false}
}
function Set-R18RecoveryWarningChoices {
 Set-R18StepPhase 'recovery-warnings'
 $scope=Get-R18LaterButtonScope
 $main=Get-R18BoundMain $scope.product 'R18_LATER_PRODUCT_BINDING'
 $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::CheckBox)
 $items=@((Get-R18Area '受控发布' $main).FindAll([Windows.Automation.TreeScope]::Descendants,$condition))
 $labels=@($items | ForEach-Object {$_.Current.Name})
 if($items.Count -ne 5 -or @($labels|Select-Object -Unique).Count -ne 5 -or @($labels|Where-Object {!$_}).Count){throw 'R18_WARNING_CHECKBOX_COUNT'}
 foreach($label in $labels){
  $null=Set-R18Check ('^'+[regex]::Escape($label)+'$') $true '受控发布' -GetCaseScope {Get-R18LaterButtonScope}
 }
 @($labels|ForEach-Object {@{label=$_;checked='On'}})
}
function Get-R18LaterView {
 Set-R18StepPhase 'later-readback'
 Wait-R18UiRead {
  $scope=Get-R18LaterButtonScope
  $main=Get-R18BoundMain $scope.product 'R18_LATER_PRODUCT_BINDING'
  $tree=Get-R18Tree -Limit 3200 -MainWindow $main
  if($tree.count){
   [ordered]@{utc=$tree.utc;workspaceId=$scope.workspaceId;actualMainPid=$main.Current.ProcessId;rows=$tree.elements;errors=@($tree.elements|Where-Object {$_.type -ceq 'Text' -and $_.name -match '[（(][A-Z][A-Z0-9_]{2,}[）)]'})}
  }
 } 'R18_UI_SCOPE_TIMEOUT'
}
function Get-R18LaterSelectItems($Combo){
 $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::ListItem)
 $items=@($Combo.FindAll([Windows.Automation.TreeScope]::Descendants,$condition))
 if(!$items.Count){$items=@((Get-R18Main).FindAll([Windows.Automation.TreeScope]::Descendants,$condition)|Where-Object {
  if($_.Current.IsOffscreen){return $false}
  $selectionItem=$null;$_.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$selectionItem)
 })}
 $items
}
function Get-R18ReadContentOptions {
 $null=Assert-R18LaterCase
 $combo=Find-R18Element (Get-R18Main) '^选择要读取的内容$' ComboBox
 $expand=$combo.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern);$expand.Expand()
 try{
  @(Get-R18LaterSelectItems $combo|ForEach-Object {$_.Current.Name})
 }finally{$expand.Collapse()}
}
function Set-R18FirstSafeReadContent {
 $null=Assert-R18LaterCase
 $combo=Find-R18Element (Get-R18Main) '^选择要读取的内容$' ComboBox
 $expand=$combo.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern);$expand.Expand()
 $proof=[IO.File]::ReadAllText((Join-Path $RunDir 'step01-materials.json'))|ConvertFrom-Json
 $material=@($proof.materials|Where-Object {$_.name -ceq '01-同名甲-合成.txt'})
 if($material.Count -ne 1){throw 'R18_SAFE_READ_IMPORTED_MATERIAL_NOT_UNIQUE'}
 $options=@(Get-R18LaterSelectItems $combo|Where-Object {$_.Current.Name -ceq $material[0].name})
 if($options.Count -ne 1){$expand.Collapse();throw 'R18_NO_UNIQUE_REAL_SAFE_MATERIAL_OPTION'}
 $selected=$options[0].Current.Name
 $options[0].GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern).Select()
 $fresh=Find-R18Element (Get-R18Main) '^选择要读取的内容$' ComboBox
 $read=$fresh.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value
 if($read -cne $selected){throw 'R18_READ_CONTENT_SELECTION_READBACK'}
 [ordered]@{selectedName=$selected;materialId=$material[0].materialId;actualChoices=$options.Count;note='UI option shows imported name. Actual access.read result and publication path require separate evidence.'}
}
function Read-R18ReopenControls($Main,[string]$ExpectedWorkspace){
    $property=[Windows.Automation.AutomationElement]
    $type=[Windows.Automation.ControlType]
    $query=[Windows.Automation.PropertyCondition]
    $descendants=[Windows.Automation.TreeScope]::Descendants
    $selector=[Windows.Automation.AndCondition]::new(
        $query::new($property::ControlTypeProperty,$type::Group),
        $query::new($property::ClassNameProperty,'workspace-tools'))
    $groups=@($Main.FindAll($descendants,$selector))
    Set-R18ReadbackFacts @{reopenToolsCount=$groups.Count}
    if(!$groups.Count){throw 'R18_UI_TREE_EMPTY'}
    if($groups.Count -ne 1){throw 'R18_REOPEN_TOOLS_AMBIGUOUS'}
    $group=$groups[0]
    $alerts=@($group.FindAll($descendants,$query::new($property::ClassNameProperty,'workspace-error')))
    Set-R18ReadbackFacts @{reopenAlertCount=$alerts.Count}
    if($alerts.Count){throw 'R18_REOPEN_WORKSPACE_ALERT'}
    $summaryPattern='^(?:[▸▾]\s*)?案件与工作区(?:\s|$)'
    $buttons=$query::new($property::ControlTypeProperty,$type::Button)
    $summaries=@($group.FindAll([Windows.Automation.TreeScope]::Children,$buttons)|Where-Object {
        $_.get_Current().get_Name() -cmatch $summaryPattern
    })
    Set-R18ReadbackFacts @{reopenSummaryCount=$summaries.Count}
    if(!$summaries.Count){throw 'R4_CONTROL_COUNT=0'}
    if($summaries.Count -ne 1){throw 'R18_REOPEN_SUMMARY_AMBIGUOUS'}
    $summary=$summaries[0]
    if($summary.get_Current().get_IsPassword()){throw 'R18_SECRET_FIELD_UNSUPPORTED'}
    $provider=$null
    $hasExpand=$summary.TryGetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern,[ref]$provider)
    Set-R18ReadbackFacts @{reopenExpandSupported=$hasExpand}
    if(!$hasExpand){throw 'R18_ACTION_PATTERN_UNSUPPORTED'}
    $expanded=$provider.get_Current().get_ExpandCollapseState()
    if($expanded -notin [Windows.Automation.ExpandCollapseState]::Expanded,[Windows.Automation.ExpandCollapseState]::Collapsed){throw 'R18_SUMMARY_STATE_BLOCKED'}
    $textOrButton=[Windows.Automation.OrCondition]::new($buttons,$query::new($property::ControlTypeProperty,$type::Text))
    $ownedNodes=$group.FindAll($descendants,$textOrButton)
    $idPattern='(?:^|\s)工作区编号[：:]\s*([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})(?=\s|$)'
    $ids=@(foreach($node in $ownedNodes){
        $state=$node.get_Current()
        if($state.get_IsPassword()){continue}
        $value=$state.get_Name()
        if($value -cmatch $idPattern){$Matches[1]}
    })
    $uniqueIds=@($ids|Sort-Object -Unique)
    $workspaceReadBack=$uniqueIds.Count -eq 1 -and $uniqueIds[0] -ceq $ExpectedWorkspace
    $openPattern='^打开已有工作区$'
    $open=@($group.FindAll($descendants,$buttons)|Where-Object {$_.get_Current().get_Name() -cmatch $openPattern})
    Set-R18ReadbackFacts @{reopenSummaryExpanded=($expanded -eq [Windows.Automation.ExpandCollapseState]::Expanded);
        reopenWorkspaceCount=$uniqueIds.Count;reopenWorkspaceMatches=$workspaceReadBack;reopenOpenButtonCount=$open.Count;
        reopenOpenButtonEnabled=$false;reopenOpenInvokeSupported=$false}
    if($uniqueIds.Count -gt 1 -or ($uniqueIds.Count -eq 1 -and !$workspaceReadBack)){throw 'R18_LATER_ACTIVE_CASE_DIFFERS'}
    if($open.Count -gt 1){throw 'R18_REOPEN_BUTTON_AMBIGUOUS'}
    $openEnabled=$false
    if($open.Count){
        $buttonState=$open[0].get_Current()
        if($buttonState.get_IsPassword()){throw 'R18_SECRET_FIELD_UNSUPPORTED'}
        $invoke=$null
        $hasInvoke=$open[0].TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$invoke)
        $openEnabled=$buttonState.get_IsEnabled()
        Set-R18ReadbackFacts @{reopenOpenButtonEnabled=$openEnabled;reopenOpenInvokeSupported=$hasInvoke}
        if($openEnabled -and !$hasInvoke){throw 'R18_ACTION_PATTERN_UNSUPPORTED'}
    }
    [pscustomobject]@{summary=$summary;summaryPattern=$summaryPattern;expanded=($expanded -eq [Windows.Automation.ExpandCollapseState]::Expanded);
        open=$open;openEnabled=$openEnabled;openPattern=$openPattern;workspaceReadBack=$workspaceReadBack}
}

function Open-R18PositiveCase([string]$ActionId){
    $pickerStepProgress.phase='case-binding'
    Assert-R18NoSecretPrompt
    $reopenScope=Get-R18LaterScope
    $reopenProduct=Get-R18LiveProductBinding 'R18_LATER_PRODUCT_BINDING'
    $reopenPath=Join-Path $env:LOCALAPPDATA ('CaseRedactor\workspaces\'+$reopenScope.workspaceId)
    if($reopenScope.caseRoot -ine $reopenPath){throw 'R18_LATER_CASE_OR_OUTPUT_BINDING'}
    $readReopen={
        Assert-R18NoSecretPrompt
        Set-R18ReadbackFacts @{reopenProductMatches=$false}
        $reopenMain=Get-R18BoundMain $reopenProduct 'R18_LATER_PRODUCT_BINDING'
        Set-R18ReadbackFacts @{reopenProductMatches=$true}
        Read-R18ReopenControls $reopenMain $reopenScope.workspaceId
    }
    $pickerStepProgress.phase='open-picker'
    Set-R18StepPhase 'open-picker'
    $initial=Wait-R18UiRead $readReopen 'R18_UI_SCOPE_TIMEOUT' 20000 -RetryBusyCom
    if($initial.workspaceReadBack){
        return @{status='CURRENT_CASE_OBSERVED_NO_REOPEN';workspaceId=$reopenScope.workspaceId}
    }
    $emptyReopenScope={
        $rechecked=Get-R18LaterScope
        if($rechecked.workspaceId -cne $reopenScope.workspaceId -or $rechecked.caseRoot -ine $reopenPath){throw 'R18_LATER_CASE_OR_OUTPUT_BINDING'}
        $live=Wait-R18UiRead $readReopen 'R18_UI_SCOPE_TIMEOUT' 1500 -RetryBusyCom
        if($live.workspaceReadBack){throw 'R18_LATER_ACTIVE_CASE_DIFFERS'}
        [pscustomobject]@{workspaceId=$reopenScope.workspaceId;product=$reopenProduct}
    }
    if(!$initial.expanded){
        $opened=Invoke-R18Button $initial.summaryPattern ($ActionId+'-workspace-tools') -ActionPattern Expand -IntentControl '案件与工作区' `
            -GetCaseScope $emptyReopenScope -AllowNoScrollPattern -FindTargets {
                param($ReopenMain,$UnusedNamePattern)
                $live=Wait-R18UiRead {Read-R18ReopenControls $ReopenMain $reopenScope.workspaceId} 'R18_UI_SCOPE_TIMEOUT' 1500 -RetryBusyCom
                $live.summary
            }
        Set-R18ReadbackFacts @{reopenSummarySubmitted=($opened.status -ceq 'INVOKED')}
        if($opened.status -cnotin 'INVOKED','ALREADY_SET'){return $opened}
    }
    $ready=Wait-R18UiRead {
        $probe=& $readReopen
        if($probe.workspaceReadBack){throw 'R18_LATER_ACTIVE_CASE_DIFFERS'}
        if($probe.expanded -and $probe.openEnabled){$probe}
    } 'R18_CONTROL_PENDING' 20000 -RetryBusyCom
    $result=Invoke-R18Button $ready.openPattern $ActionId -GetCaseScope $emptyReopenScope -AllowNoScrollPattern -FindTargets {
        param($ReopenMain,$UnusedNamePattern)
        $live=Wait-R18UiRead {Read-R18ReopenControls $ReopenMain $reopenScope.workspaceId} 'R18_UI_SCOPE_TIMEOUT' 1500 -RetryBusyCom
        $live.open
    }
    Set-R18ReadbackFacts @{reopenOpenSubmitted=($result.status -ceq 'INVOKED')}
    if($result.status -cne 'INVOKED'){return $result}
    $pickerStepProgress.phase='bind-dialog'
    Set-R18StepPhase 'bind-dialog'
    $title='选择已有的内部工作区（UUID 文件夹）'
    $dialog=Wait-R18OwnedCreateDialog $title $reopenProduct.mainPid ([intptr]$reopenProduct.handle) -BudgetMs 15000
    $picker=New-R18PickerBinding $title $dialog $reopenProduct.mainPid ([intptr]$reopenProduct.handle)
    $pickerProgress.binding=$picker
    Set-R18ReadbackFacts @{reopenOwnedPickerBound=$true}
    $confirm=Set-R18NativePath $picker $reopenPath $pickerStepProgress
    $pickerStepProgress.phase='confirm'
    Invoke-R18PickerConfirm $picker $confirm $pickerStepProgress
    $pickerStepProgress.phase='workspace-readback'
    Set-R18StepPhase 'workspace-readback'
    $null=Wait-R18UiRead {
        if((& $readReopen).workspaceReadBack){$true}
    } 'R18_LATER_ACTIVE_CASE_DIFFERS' 20000 -RetryBusyCom
    [ordered]@{status='OPEN_SUBMITTED';intent=$result.intent;workspaceId=$reopenScope.workspaceId}
}
function Confirm-R18V2PublishDialog {
 Assert-R18NoSecretPrompt
 Confirm-R18PublishDialog 'step07-v2-confirm-publication' 'step07-v2-publish'
}
