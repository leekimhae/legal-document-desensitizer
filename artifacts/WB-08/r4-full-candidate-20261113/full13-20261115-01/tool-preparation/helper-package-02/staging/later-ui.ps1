# Definitions only. No secret input API and no business action while loading.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'controls.ps1'))))
Add-Type -AssemblyName System.Windows.Forms
function Test-R13NativeSecretPrompt {
 $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ClassNameProperty,'CaseRedactorSecretPrompt')
 $null -ne [Windows.Automation.AutomationElement]::RootElement.FindFirst([Windows.Automation.TreeScope]::Children,$condition)
}
function Assert-R13NoSecretPrompt {if(Test-R13NativeSecretPrompt){throw 'NATIVE_SECRET_PROMPT_ACTIVE_USER_INPUT_ONLY'}}
function Get-R13LaterScope([ValidateSet('positive','negative')][string]$Kind='positive'){
 $p=[IO.File]::ReadAllText((Join-Path $RunDir 'step01-materials.json'))|ConvertFrom-Json
 if($p.status -cne 'PASS'){throw 'R13_STEP01_BINDING_NOT_VALID'}
 $case=if($Kind -ceq 'negative'){[IO.File]::ReadAllText((Join-Path $RunDir 'negative-case.json'))|ConvertFrom-Json}else{$p.workspace}
 $label=if($Kind -ceq 'negative'){'负例'}else{'正例'}
 $expected=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) ('WB08虚拟机输出-R4-20261113-第13次\'+$label+'\02_Agent脱敏材料')
 if($case.publishRoot -ine $expected -or $case.caseLabel -cne ('WB08-VM-R4-20261113-'+$label) -or $case.workspaceId -cnotmatch '^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'){throw 'R13_LATER_CASE_OR_OUTPUT_BINDING'}
 $case
}
function Assert-R13LaterCase([ValidateSet('positive','negative')][string]$Kind='positive'){
 Assert-R13NoSecretPrompt
 $scope=Get-R13LaterScope $Kind
 $tree=Get-R13Tree -Limit 2400
 if(($tree.elements.name -join ' ') -notmatch [regex]::Escape($scope.workspaceId)){throw 'R13_LATER_ACTIVE_CASE_DIFFERS'}
 $scope
}
function Save-R13LaterIntent([string]$ActionId,$Data){
 if($ActionId -cnotmatch '^[a-z0-9-]+$'){throw 'R13_ACTION_ID_REQUIRED'}
 $record=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');run='full13-20261115-01';actionId=$ActionId;data=$Data}
 $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($record|ConvertTo-Json -Depth 15))
 $stream=[IO.File]::Open((Join-Path $RunDir ($ActionId+'.intent.json')),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
 $record
}
function Invoke-R13LaterAction([string]$Text,[string]$ActionId){
 $scope=Assert-R13LaterCase
 $button=Find-R13Element (Get-R13Main) ('^'+[regex]::Escape($Text)+'$') Button
 $intent=Save-R13LaterIntent $ActionId @{workspaceId=$scope.workspaceId;button=$button.Current.Name}
 $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
 [ordered]@{status='SUBMITTED';intent=$intent;requiresUserLocalInput=($Text -cin @('创建加密映射','输入口令并恢复映射'));nativeSecretPromptVisible=(Test-R13NativeSecretPrompt)}
}
function Select-R13LaterTab([ValidateSet('发布','签署','授权读取','恢复')][string]$Text){
 $null=Assert-R13LaterCase
 $button=Find-R13Element (Get-R13Main) ('^'+[regex]::Escape($Text)+'$') Button
 $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
 [ordered]@{tab=$Text;businessAction=$false}
}
function Set-R13LaterActor {
 $null=Assert-R13LaterCase
 $main=Get-R13Main
 $field=Find-R13Element $main '^复核人标识$' Edit
 $handle=[intptr]$main.Current.NativeWindowHandle
 [void][R13Ui.Native]::SetForegroundWindow($handle);$field.SetFocus()
 if([R13Ui.Native]::GetForegroundWindow() -ne $handle -or ![Windows.Automation.Automation]::Compare([Windows.Automation.AutomationElement]::FocusedElement,$field)){throw 'R13_ACTOR_FIELD_FOCUS'}
 $old=[Windows.Forms.Clipboard]::GetDataObject()
 try{[Windows.Forms.Clipboard]::SetText('WB08-final-001');[Windows.Forms.SendKeys]::SendWait('^a');[Windows.Forms.SendKeys]::SendWait('^v');[Windows.Forms.SendKeys]::SendWait('{TAB}')}
 finally{if($old){[Windows.Forms.Clipboard]::SetDataObject($old,$true)}else{[Windows.Forms.Clipboard]::Clear()}}
 if($field.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value -cne 'WB08-final-001'){throw 'R13_ACTOR_READBACK'}
 [ordered]@{actor='WB08-final-001';passwordInputSupported=$false}
}
function Set-R13RecoveryWarningChoices {
 $null=Assert-R13LaterCase
 $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::CheckBox)
 $items=@((Get-R13Main).FindAll([Windows.Automation.TreeScope]::Descendants,$condition)|Where-Object {$_.Current.IsEnabled -and !$_.Current.IsOffscreen})
 if($items.Count -ne 5){throw ('R13_WARNING_CHECKBOX_COUNT='+$items.Count)}
 foreach($item in $items){$toggle=$item.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern);if($toggle.Current.ToggleState -eq [Windows.Automation.ToggleState]::Off){$toggle.Toggle()};if($toggle.Current.ToggleState -ne [Windows.Automation.ToggleState]::On){throw 'R13_WARNING_CHECK_READBACK'}}
 @($items|ForEach-Object {@{label=$_.Current.Name;checked='On'}})
}
function Get-R13LaterView {
 Assert-R13NoSecretPrompt
 $scope=Get-R13LaterScope
 $tree=Get-R13Tree -Limit 3200
 [ordered]@{utc=$tree.utc;workspaceId=$scope.workspaceId;actualMainPid=(Get-R13Main).Current.ProcessId;rows=$tree.elements;errors=@($tree.elements|Where-Object {$_.type -ceq 'Text' -and $_.name -match '[（(][A-Z][A-Z0-9_]{2,}[）)]'})}
}
function Get-R13LaterSelectItems($Combo){
 $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::ListItem)
 $items=@($Combo.FindAll([Windows.Automation.TreeScope]::Descendants,$condition))
 if(!$items.Count){$items=@((Get-R13Main).FindAll([Windows.Automation.TreeScope]::Descendants,$condition)|Where-Object {
  if($_.Current.IsOffscreen){return $false}
  $selectionItem=$null;$_.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$selectionItem)
 })}
 $items
}
function Get-R13ReadContentOptions {
 $null=Assert-R13LaterCase
 $combo=Find-R13Element (Get-R13Main) '^选择要读取的内容$' ComboBox
 $expand=$combo.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern);$expand.Expand()
 try{
  @(Get-R13LaterSelectItems $combo|ForEach-Object {$_.Current.Name})
 }finally{$expand.Collapse()}
}
function Set-R13FirstSafeReadContent {
 $null=Assert-R13LaterCase
 $combo=Find-R13Element (Get-R13Main) '^选择要读取的内容$' ComboBox
 $expand=$combo.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern);$expand.Expand()
 $proof=[IO.File]::ReadAllText((Join-Path $RunDir 'step01-materials.json'))|ConvertFrom-Json
 $material=@($proof.materials|Where-Object {$_.name -ceq '01-同名甲-合成.txt'})
 if($material.Count -ne 1){throw 'R13_SAFE_READ_IMPORTED_MATERIAL_NOT_UNIQUE'}
 $options=@(Get-R13LaterSelectItems $combo|Where-Object {$_.Current.Name -ceq $material[0].name})
 if($options.Count -ne 1){$expand.Collapse();throw 'R13_NO_UNIQUE_REAL_SAFE_MATERIAL_OPTION'}
 $selected=$options[0].Current.Name
 $options[0].GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern).Select()
 $fresh=Find-R13Element (Get-R13Main) '^选择要读取的内容$' ComboBox
 $read=$fresh.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value
 if($read -cne $selected){throw 'R13_READ_CONTENT_SELECTION_READBACK'}
 [ordered]@{selectedName=$selected;materialId=$material[0].materialId;actualChoices=$options.Count;note='UI option shows imported name. Actual access.read result and publication path require separate evidence.'}
}
function Close-R13ProductNormally([string]$ActionId,[ValidateSet('positive','negative')][string]$Kind='positive'){
 $scope=Assert-R13LaterCase $Kind
 $main=Get-R13Main;$process=Get-Process -Id $main.Current.ProcessId
 $intent=Save-R13LaterIntent $ActionId @{workspaceId=$scope.workspaceId;mainPid=$process.Id;exe=$process.Path;method='CloseMainWindow only'}
 $accepted=$process.CloseMainWindow()
 $exited=if($accepted){$process.WaitForExit(25000)}else{$false}
 [ordered]@{intent=$intent;closeAccepted=$accepted;exited=$exited;forceKillUsed=$false}
}
function Start-R13LaterEntry([string]$ActionId,[ValidateSet('ordinary','diagnostic')][string]$Mode){
 Assert-R13NoSecretPrompt
 $scope=Get-R13LaterScope
 $exe=Join-Path $Install 'runtime\electron\electron.exe'
 $existing=@(Get-Process -Name electron -ErrorAction SilentlyContinue|Where-Object {$_.Path -ieq $exe})
 if($existing.Count){throw 'R13_NEW_INSTALL_PROCESSES_REMAIN_OBSERVE_NOT_RESTART'}
 $entry=if($Mode -ceq 'diagnostic'){Join-Path $RunDir 'external-tools\工具\授权负例\01-启动授权诊断.cmd'}else{Join-Path $Install 'start-portable.cmd'}
 $intent=Save-R13LaterIntent $ActionId @{workspaceId=$scope.workspaceId;entry=$entry;parameters=('/d /c "'+$entry+'"');mode=$Mode;identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name}
 $p=Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\cmd.exe') -ArgumentList ('/d /c "'+$entry+'"') -WorkingDirectory $Install -WindowStyle Hidden -RedirectStandardOutput (Join-Path $RunDir ($ActionId+'.stdout.txt')) -RedirectStandardError (Join-Path $RunDir ($ActionId+'.stderr.txt')) -PassThru
 [ordered]@{status='LAUNCHED_ONCE';intent=$intent;launcherPid=$p.Id;ordinaryExpectedApplicationName='法律文书脱敏助手'}
}
function Open-R13PositiveCase([string]$ActionId){
 Assert-R13NoSecretPrompt
 $scope=Get-R13LaterScope
 $current=Get-R13Tree -Limit 2400
 if(($current.elements.name -join ' ').Contains($scope.workspaceId)){return @{status='CURRENT_CASE_OBSERVED_NO_REOPEN';workspaceId=$scope.workspaceId}}
 . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'picker.ps1'))))
 $main=Get-R13Main
 $field=Get-R13CaseField $main
 if(!$field -or $field.Current.IsOffscreen){
  $summary=Find-R13Element $main '案件与工作区' Button
  $summary.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern).Expand()
 }
 $button=Find-R13Element (Get-R13Main) '^打开已有工作区$' Button
 $intent=Save-R13LaterIntent $ActionId @{workspaceId=$scope.workspaceId;caseRoot=$scope.caseRoot}
 $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
 $title='选择已有的内部工作区（UUID 文件夹）'
 $timer=[Diagnostics.Stopwatch]::StartNew();do{try{$dialog=Get-R13Dialog $title;break}catch{if($_.Exception.Message -notmatch 'R4_DIALOG_COUNT=0'){throw};Start-Sleep -Milliseconds 150}}while($timer.Elapsed.TotalSeconds -lt 15)
 if(!$dialog){throw 'R13_OPEN_CASE_DIALOG_NOT_OBSERVED'}
 $null=Set-R13NativePath $title $scope.caseRoot
 $confirm=Find-R13Element $dialog '.*' '' '1'
 $confirm.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
 [ordered]@{status='OPEN_SUBMITTED';intent=$intent}
}
function Confirm-R13V2PublishDialog {
 $scope=Get-R13LaterScope
 Assert-R13NoSecretPrompt
 if(![IO.File]::Exists((Join-Path $RunDir 'step07-v2-publish.intent.json'))){throw 'R13_V2_PUBLISH_NOT_SUBMITTED'}
 $buttons=@();$seen=@{}
 foreach($window in (Get-R13Windows)){
  $all=@($window.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition))
  if(!@($all|Where-Object {$_.Current.Name -like '*确认发布当前已复核的安全材料*'}).Count){continue}
  foreach($button in $all){
   if($button.Current.ControlType -ne [Windows.Automation.ControlType]::Button -or !$button.Current.IsEnabled -or $button.Current.Name -notmatch '^(确定|确认|OK|是)$'){continue}
   $key=$button.GetRuntimeId() -join '.'
   if(!$seen.ContainsKey($key)){$seen[$key]=$true;$buttons+=@($button)}
  }
 }
 if($buttons.Count -ne 1){throw ('R13_V2_CONFIRM_BUTTON_COUNT='+$buttons.Count)}
 $intent=Save-R13LaterIntent 'step07-v2-confirm-publication' @{workspaceId=$scope.workspaceId;button=$buttons[0].Current.Name}
 $buttons[0].GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
 $intent
}
