# Owned Win32 popups need not appear as children of the UIA desktop.
function Get-R18WindowFromHandle([intptr]$Handle,[int]$ProductPid){
    $window=[Windows.Automation.AutomationElement]::FromHandle($Handle)
    if(!$window -or [intptr]$window.Current.NativeWindowHandle -ne $Handle -or $window.Current.ProcessId -ne $ProductPid){
        throw 'R18_NATIVE_DIALOG_HANDLE_DRIFT'
    }
    $window
}

function Read-R18OwnedCreateDialog([string]$Title,[int]$ProductPid,[intptr]$MainHandle){
    $handles=@([R18Ui.Native]::FindOwnedDialogs($ProductPid,$MainHandle,$Title))
    if($handles.Count -gt 1){throw 'R18_CREATE_DIALOG_AMBIGUOUS'}
    if(!$handles.Count){return}
    try{Get-R18WindowFromHandle $handles[0] $ProductPid}
    catch [Windows.Automation.ElementNotAvailableException] {return}
}

function Get-R18PublicationWindows {
    if (!$life.active -or !$life.anchor) {throw 'R18_NATIVE_DIALOG_SCOPE'}
    $handle=[intptr]$life.anchor.handle
    $productPid=$life.anchor.mainPid
    $popups=@([R18Ui.Native]::FindOwnedMessageDialogs($productPid,$handle))
    if(!$popups.Count){Get-R18WindowFromHandle $handle $productPid;return}
    foreach($popup in $popups){
        Get-R18WindowFromHandle $popup $productPid
    }
}

function Wait-R18OwnedCreateDialog([string]$Title,[int]$ProductPid,[intptr]$MainHandle,[ValidateRange(1,20000)][int]$BudgetMs=20000){
    $clock=[Diagnostics.Stopwatch]::StartNew()
    do{
        $dialog=Read-R18OwnedCreateDialog $Title $ProductPid $MainHandle
        if($dialog){return $dialog}
        Start-Sleep -Milliseconds 150
    }while($clock.ElapsedMilliseconds -lt $BudgetMs)
    throw 'R18_CREATE_DIALOG_WAIT_FAILED'
}

function Find-R18CreateButton($Controls,[string]$AutomationId,[int]$ProductPid){
    $buttons=@(foreach($control in $Controls){
        try{
            $current=$control.Current
            if($current.AutomationId -ceq $AutomationId -and $current.ProcessId -eq $ProductPid -and
                $current.ControlType.ProgrammaticName -cin 'ControlType.Button','ControlType.SplitButton' -and
                $current.IsEnabled -eq $true -and $current.IsOffscreen -eq $false -and $current.IsPassword -eq $false){$control}
        }catch [Windows.Automation.ElementNotAvailableException] {continue}
    })
    if($buttons.Count -ne 1){throw 'R18_CREATE_DIALOG_BUTTON_NOT_UNIQUE'}
    $buttons[0]
}

function Read-R18CreateButton($Dialog,[string]$AutomationId,[int]$ProductPid){
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::AutomationIdProperty,$AutomationId)
    $controls=$Dialog.FindAll([Windows.Automation.TreeScope]::Descendants,$condition)
    Find-R18CreateButton $controls $AutomationId $ProductPid
}

function Invoke-R18CreateCancellation($ReadDialog,$Cancel,[intptr]$ExpectedHandle){
    try{
        $dialog=& $ReadDialog
        if(!$dialog){return 'DIALOG_ABSENT'}
        if($ExpectedHandle -ne [intptr]::Zero -and [intptr]$dialog.Current.NativeWindowHandle -ne $ExpectedHandle){return 'DIALOG_CHANGED'}
        $null = & $Cancel $dialog
        return 'CANCEL_INVOKED'
    }catch{return 'CANCEL_FAILED'}
}

function Get-R18CreateFailureCode([string]$Phase){
    switch -CaseSensitive ($Phase){
        'request' {'R18_CREATE_REQUEST_FAILED'}
        'dependencies' {'R18_CREATE_DEPENDENCIES_FAILED'}
        'preflight' {'R18_CREATE_PREFLIGHT_FAILED'}
        'readiness' {'R18_CREATE_READINESS_FAILED'}
        'fill' {'R18_CREATE_FILL_FAILED'}
        'create-revalidate' {'R18_CREATE_REVALIDATE_FAILED'}
        'create-invoke' {'R18_CREATE_INVOKE_FAILED'}
        'dialog-wait' {'R18_CREATE_DIALOG_WAIT_FAILED'}
        'native-path' {'R18_CREATE_NATIVE_PATH_FAILED'}
        'parent-button' {'R18_CREATE_PARENT_BUTTON_FAILED'}
        'parent-confirm' {'R18_CREATE_PARENT_CONFIRM_FAILED'}
        'workspace-observe' {'R18_CREATE_WORKSPACE_OBSERVE_FAILED'}
        'receipt' {'R18_CREATE_RECEIPT_FAILED'}
        default {'R18_CREATE_EXECUTION_FAILED'}
    }
}

function Get-R18CreateStepFault($Record,[string]$Stage,$Progress){
    $fault=Get-R18StepFault $Record $Stage
    $fault.phase=$Progress.phase
    $fault.code=Get-R18CreateFailureCode $Progress.phase
    $fault.createDialogCancellation=$Progress.cancel
    $fault
}
