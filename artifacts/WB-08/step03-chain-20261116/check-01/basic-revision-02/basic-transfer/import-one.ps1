. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'))))
$Product=Get-StepProcess
$case=Find-StepCase
$binding=Read-StepJson (Join-Path $RunDir 'positive-case.json')
if(!$case -or $case.workspaceId -cne $binding.workspaceId){throw 'IMPORT_CASE_MISMATCH'}
$inputs=@(Get-StepMaterials)
$receiptDir=Join-Path $case.caseRoot '00_任务配置\imports'
$prior=@(if(Test-Path -LiteralPath $receiptDir){Get-ChildItem -LiteralPath $receiptDir -File -Filter '*.json' | Where-Object {$_.BaseName -match $Uuid}})
if($prior.Count -or (Test-Path -LiteralPath (Join-Path $RunDir 'import-intent.json'))){
    [ordered]@{stage='existing-confirmation-observe-only';workspaceId=$case.workspaceId;receipts=$prior.Count}
    return
}
$dialog=Get-StepDialog $FileTitle
if(!$dialog){
    $button=Wait-StepControl '^选择文件$' Button
    Invoke-StepElement $button
    $dialog=Wait-StepDialog $FileTitle
}
$folder=Join-Path $Bundle 'materials\positive'
$hwnd=[intptr]$dialog.Current.NativeWindowHandle
[void][R4Ui.Native]::SetForegroundWindow($hwnd)
if([R4Ui.Native]::GetForegroundWindow() -ne $hwnd){throw 'MATERIAL_PICKER_FOREGROUND_MISMATCH'}
$old=[Windows.Forms.Clipboard]::GetDataObject()
try{
    [Windows.Forms.SendKeys]::SendWait('%d')
    $w=[Diagnostics.Stopwatch]::StartNew()
    do{
        $address=[System.Windows.Automation.AutomationElement]::FocusedElement
        if($address.Current.Name -match '地址|Address' -and $address.Current.ControlType -eq [System.Windows.Automation.ControlType]::Edit){break}
        Start-Sleep -Milliseconds 75
    }while($w.Elapsed.TotalSeconds -lt 4)
    if($address.Current.Name -notmatch '地址|Address' -or $address.Current.ControlType -ne [System.Windows.Automation.ControlType]::Edit){throw 'FOLDER_ADDRESS_FOCUS_MISMATCH'}
    [Windows.Forms.Clipboard]::SetText($folder)
    [Windows.Forms.SendKeys]::SendWait('^a')
    [Windows.Forms.SendKeys]::SendWait('^v')
    $w.Restart()
    do{
        $value=$address.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value
        if($value -ceq $folder){break}
        Start-Sleep -Milliseconds 50
    }while($w.Elapsed.TotalSeconds -lt 3)
    if($value -cne $folder){throw 'FOLDER_ADDRESS_READBACK_MISMATCH'}
    [Windows.Forms.SendKeys]::SendWait('{ENTER}')
}finally{
    if($old){[Windows.Forms.Clipboard]::SetDataObject($old,$true)}else{[Windows.Forms.Clipboard]::Clear()}
}
$w.Restart()
do{
    $all=$dialog.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
    $rows=@($all|Where-Object {$_.Current.ControlType.ProgrammaticName -in 'ControlType.ListItem','ControlType.DataItem' -and $_.Current.Name -match '^01-'})
    if($rows.Count -eq 1){break}
    Start-Sleep -Milliseconds 150
}while($w.Elapsed.TotalSeconds -lt 14)
if($rows.Count -ne 1){throw "VISIBLE_POSITIVE_ROW_COUNT $($rows.Count)"}
$selected=@(foreach($inputRow in $inputs){
    $r=@($rows|Where-Object {$_.Current.Name -ceq $inputRow.name -or $_.Current.Name -ceq $inputRow.base})
    if($r.Count -ne 1){throw "NATIVE_ROW_NOT_UNIQUE $($inputRow.name)"}
    $r[0]
})
$patterns=@($selected|ForEach-Object {$_.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)})
$patterns[0].Select()
# Exactly one explicit native row is selected; no AddToSelection.
$container=$patterns[0].Current.SelectionContainer.GetCurrentPattern([System.Windows.Automation.SelectionPattern]::Pattern)
if(@($container.Current.GetSelection()).Count -ne 1 -or @($patterns|Where-Object {!$_.Current.IsSelected}).Count){throw 'ONE_NATIVE_SELECTION_READBACK_FAILED'}
$buttons=@($all|Where-Object {$_.Current.Name -match '^安全导入' -and $_.Current.IsEnabled -and $_.Current.ControlType.ProgrammaticName -in 'ControlType.Button','ControlType.SplitButton'})
if($buttons.Count -ne 1){throw "SAFE_IMPORT_BUTTON_COUNT $($buttons.Count)"}
$intent=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');workspaceId=$case.workspaceId;folder=$folder;button=$buttons[0].Current.Name;materials=$inputs;selectedNames=@($selected|ForEach-Object {$_.Current.Name})}
Save-StepEvidence 'import-intent.json' $intent
Invoke-StepElement $buttons[0]
[ordered]@{stage='confirmed-once';workspaceId=$case.workspaceId;selected=$intent.selectedNames;utc=$intent.utc}
