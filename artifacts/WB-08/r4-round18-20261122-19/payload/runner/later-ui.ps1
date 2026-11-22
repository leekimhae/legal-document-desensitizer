# Definitions only. No secret input API and no business action while loading.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'),[Text.Encoding]::UTF8)))
Add-Type -AssemblyName System.Windows.Forms
function Test-R18NativeSecretPrompt { [R18Ui.Native]::HasVisibleSecretPrompt() }
function Assert-R18NoSecretPrompt {if(Test-R18NativeSecretPrompt){throw 'NATIVE_SECRET_PROMPT_ACTIVE_USER_INPUT_ONLY'}}
function Get-R18LaterScope([ValidateSet('positive','negative')][string]$Kind='positive'){
 $p=[IO.File]::ReadAllText((Join-Path $RunDir 'step01-materials.json'))|ConvertFrom-Json
 if($p.status -cne 'PASS'){throw 'R18_STEP01_BINDING_NOT_VALID'}
 $case=if($Kind -ceq 'negative'){[IO.File]::ReadAllText((Join-Path $RunDir 'negative-case.json'))|ConvertFrom-Json}else{$p.workspace}
 $label=if($Kind -ceq 'negative'){'负例'}else{'正例'}
 $directory=if($Kind -ceq 'negative'){'negative'}else{'positive'}
 $expected=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) ('WB08-R4-Round18-20261122-19\'+$directory+'\02_Agent脱敏材料')
 if($case.publishRoot -ine $expected -or $case.caseLabel -cne ('WB08-R18-20261122-19-'+$label) -or $case.workspaceId -cnotmatch '^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'){throw 'R18_LATER_CASE_OR_OUTPUT_BINDING'}
 $case
}
function Assert-R18LaterCase([ValidateSet('positive','negative')][string]$Kind='positive'){
 Assert-R18NoSecretPrompt
 $scope=Get-R18LaterScope $Kind
 $tree=Get-R18Tree -Limit 2400
 if(($tree.elements.name -join ' ') -notmatch [regex]::Escape($scope.workspaceId)){throw 'R18_LATER_ACTIVE_CASE_DIFFERS'}
 $scope
}
function Get-R18LaterButtonScope([switch]$Opening){
 if(!$life.active -or !$life.anchor.mainPid -or !$life.anchor.handle){throw 'R18_LATER_PRODUCT_BINDING'}
 if($Opening){
  Assert-R18NoSecretPrompt
  $scope=Get-R18LaterScope
 }else{$scope=Assert-R18LaterCase}
 [pscustomobject]@{workspaceId=$scope.workspaceId;product=@{mainPid=$life.anchor.mainPid;handle=$life.anchor.handle}}
}
function Save-R18LaterIntent([string]$ActionId,$Data){
 if($ActionId -cnotmatch '^[a-z0-9-]+$'){throw 'R18_ACTION_ID_REQUIRED'}
 $record=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');run='r4-round18-20261122-19';actionId=$ActionId;data=$Data}
 $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($record|ConvertTo-Json -Depth 15))
 $stream=[IO.File]::Open((Join-Path $RunDir ($ActionId+'.intent.json')),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
 $record
}
function Invoke-R18LaterAction([string]$Text,[string]$ActionId){
 $result=Invoke-R18Button ('^'+[regex]::Escape($Text)+'$') $ActionId -GetCaseScope {Get-R18LaterButtonScope} -AllowNoScrollPattern
 if($result.status -cne 'INVOKED'){return $result}
 [ordered]@{status='SUBMITTED';intent=$result.intent;requiresUserLocalInput=($Text -cin @('创建加密映射','输入口令并恢复映射'));nativeSecretPromptVisible=(Test-R18NativeSecretPrompt)}
}
function Select-R18LaterTab([ValidateSet('发布','签署','授权读取','恢复')][string]$Text){
 $result=Invoke-R18Button ('^'+[regex]::Escape($Text)+'$') $stage.id -GetCaseScope {Get-R18LaterButtonScope} -AllowNoScrollPattern
 if($result.status -cne 'INVOKED'){return $result}
 [ordered]@{tab=$Text;businessAction=$false}
}
function Set-R18LaterActor {
 $null=Assert-R18LaterCase
 $main=Get-R18Main
 $field=Find-R18Element $main '^复核人标识$' Edit
 $handle=[intptr]$main.Current.NativeWindowHandle
 [void][R18Ui.Native]::SetForegroundWindow($handle);$field.SetFocus()
 if([R18Ui.Native]::GetForegroundWindow() -ne $handle -or ![Windows.Automation.Automation]::Compare([Windows.Automation.AutomationElement]::FocusedElement,$field)){throw 'R18_ACTOR_FIELD_FOCUS'}
 $old=[Windows.Forms.Clipboard]::GetDataObject()
 try{[Windows.Forms.Clipboard]::SetText('WB08-final-001');[Windows.Forms.SendKeys]::SendWait('^a');[Windows.Forms.SendKeys]::SendWait('^v');[Windows.Forms.SendKeys]::SendWait('{TAB}')}
 finally{if($old){[Windows.Forms.Clipboard]::SetDataObject($old,$true)}else{[Windows.Forms.Clipboard]::Clear()}}
 if($field.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value -cne 'WB08-final-001'){throw 'R18_ACTOR_READBACK'}
 [ordered]@{actor='WB08-final-001';passwordInputSupported=$false}
}
function Set-R18RecoveryWarningChoices {
 $null=Assert-R18LaterCase
 $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::CheckBox)
 $items=@((Get-R18Main).FindAll([Windows.Automation.TreeScope]::Descendants,$condition)|Where-Object {$_.Current.IsEnabled -and !$_.Current.IsOffscreen})
 if($items.Count -ne 5){throw ('R18_WARNING_CHECKBOX_COUNT='+$items.Count)}
 foreach($item in $items){$toggle=$item.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern);if($toggle.Current.ToggleState -eq [Windows.Automation.ToggleState]::Off){$toggle.Toggle()};if($toggle.Current.ToggleState -ne [Windows.Automation.ToggleState]::On){throw 'R18_WARNING_CHECK_READBACK'}}
 @($items|ForEach-Object {@{label=$_.Current.Name;checked='On'}})
}
function Get-R18LaterView {
 Assert-R18NoSecretPrompt
 $scope=Get-R18LaterScope
 $tree=Get-R18Tree -Limit 3200
 [ordered]@{utc=$tree.utc;workspaceId=$scope.workspaceId;actualMainPid=(Get-R18Main).Current.ProcessId;rows=$tree.elements;errors=@($tree.elements|Where-Object {$_.type -ceq 'Text' -and $_.name -match '[（(][A-Z][A-Z0-9_]{2,}[）)]'})}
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
function Open-R18PositiveCase([string]$ActionId){
    $pickerStepProgress.phase='case-binding'
    Assert-R18NoSecretPrompt
    $scope=Get-R18LaterScope
    $current=Get-R18Tree -Limit 2400
    if(($current.elements.name -join ' ').Contains($scope.workspaceId)){
        return @{status='CURRENT_CASE_OBSERVED_NO_REOPEN';workspaceId=$scope.workspaceId}
    }
    $pickerStepProgress.phase='dependencies'
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'picker.ps1'),[Text.Encoding]::UTF8)))
    $pickerStepProgress.phase='open-picker'
    $main=Get-R18Main
    $field=Get-R18CaseField $main
    if(!$field -or $field.Current.IsOffscreen){
        $summary=Find-R18Element $main '案件与工作区' Button
        $summary.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern).Expand()
    }
    $result=Invoke-R18Button '^打开已有工作区$' $ActionId -GetCaseScope {Get-R18LaterButtonScope -Opening} -AllowNoScrollPattern
    if($result.status -cne 'INVOKED'){return $result}
    $pickerStepProgress.phase='bind-dialog'
    $title='选择已有的内部工作区（UUID 文件夹）'
    $dialog=Wait-R18OwnedCreateDialog $title $life.anchor.mainPid ([intptr]$life.anchor.handle) -BudgetMs 15000
    $picker=New-R18PickerBinding $title $dialog $life.anchor.mainPid ([intptr]$life.anchor.handle)
    $pickerProgress.binding=$picker
    $confirm=Set-R18NativePath $picker $scope.caseRoot $pickerStepProgress
    $pickerStepProgress.phase='confirm'
    Invoke-R18PickerConfirm $picker $confirm $pickerStepProgress
    [ordered]@{status='OPEN_SUBMITTED';intent=$result.intent}
}
function Confirm-R18V2PublishDialog {
 $scope=Get-R18LaterScope
 Assert-R18NoSecretPrompt
 if(![IO.File]::Exists((Join-Path $RunDir 'step07-v2-publish.intent.json'))){throw 'R18_V2_PUBLISH_NOT_SUBMITTED'}
 $buttons=@();$seen=@{}
 foreach($window in (Get-R18PublicationWindows)){
  $all=@($window.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition))
  if(!@($all|Where-Object {$_.Current.Name -like '*确认发布当前已复核的安全材料*'}).Count){continue}
  foreach($button in $all){
   if($button.Current.ControlType -ne [Windows.Automation.ControlType]::Button -or !$button.Current.IsEnabled -or $button.Current.Name -notmatch '^(确定|确认|OK|是)$'){continue}
   $key=$button.GetRuntimeId() -join '.'
   if(!$seen.ContainsKey($key)){$seen[$key]=$true;$buttons+=@($button)}
  }
 }
 if($buttons.Count -ne 1){throw ('R18_V2_CONFIRM_BUTTON_COUNT='+$buttons.Count)}
 $intent=Save-R18LaterIntent 'step07-v2-confirm-publication' @{workspaceId=$scope.workspaceId;button=$buttons[0].Current.Name}
 $buttons[0].GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
 $intent
}
