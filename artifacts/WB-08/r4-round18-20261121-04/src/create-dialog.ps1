# The create picker is an owned native window and may appear while the main UIA tree is unavailable.
function Find-R18OwnedCreateDialog($Windows,[string]$Title,[int]$ProductPid,[intptr]$MainHandle,[scriptblock]$OwnerOf){
    if($ProductPid -le 0 -or $MainHandle -eq [intptr]::Zero){throw 'R18_CREATE_DIALOG_OWNER_INVALID'}
    $dialogs=@(foreach($window in $Windows){
        try{
            $current=$window.Current
            if($current.Name -cne $Title -or $current.ClassName -cne '#32770' -or $current.ProcessId -ne $ProductPid -or $current.IsOffscreen){continue}
            $handle=[intptr]$current.NativeWindowHandle
            if($handle -eq [intptr]::Zero -or $handle -eq $MainHandle){continue}
            if((& $OwnerOf $handle) -eq $MainHandle){$window}
        }catch [Windows.Automation.ElementNotAvailableException] {continue}
    })
    if($dialogs.Count -gt 1){throw 'R18_CREATE_DIALOG_AMBIGUOUS'}
    if($dialogs.Count -eq 1){$dialogs[0]}
}

function Read-R18OwnedCreateDialog([string]$Title,[int]$ProductPid,[intptr]$MainHandle){
    $root=[Windows.Automation.AutomationElement]::RootElement
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$Title)
    $windows=$root.FindAll([Windows.Automation.TreeScope]::Children,$condition)
    Find-R18OwnedCreateDialog $windows $Title $ProductPid $MainHandle {param($handle) [R18Ui.Native]::GetWindow($handle,4)}
}

function Wait-R18OwnedCreateDialog([string]$Title,[int]$ProductPid,[intptr]$MainHandle){
    $clock=[Diagnostics.Stopwatch]::StartNew()
    do{
        $dialog=Read-R18OwnedCreateDialog $Title $ProductPid $MainHandle
        if($dialog){return $dialog}
        Start-Sleep -Milliseconds 150
    }while($clock.ElapsedMilliseconds -lt 20000)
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
