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

function Get-R18BoundPublicationDialog($PublicationProduct) {
    $productPid=[int]$PublicationProduct.mainPid
    $mainHandle=[intptr]$PublicationProduct.handle
    $handles=@([R18Ui.Native]::FindOwnedMessageDialogs($productPid,$mainHandle))
    if($handles.Count -gt 1){throw 'R18_PUBLISH_DIALOG_AMBIGUOUS'}
    if(!$handles.Count){return}
    try{
        $dialog=Get-R18WindowFromHandle $handles[0] $productPid
        $nodes=@($dialog.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition))
        if(@($nodes|Where-Object {$_.Current.IsPassword}).Count){return}
        $message='确认发布当前已复核的安全材料？发布后 Agent 可按授权读取。'
        $content=@($nodes|Where-Object {
            $props=$_.Current
            $props.ProcessId -eq $productPid -and $props.AutomationId -ceq 'ContentText' -and
                $props.ControlType -eq [Windows.Automation.ControlType]::Text -and
                !$props.IsOffscreen -and $props.Name -ceq $message
        })
        if($content.Count -eq 1){
            [pscustomobject]@{handle=$handles[0];pid=$productPid;owner=$mainHandle;nodes=$nodes}
        }
    }catch [Windows.Automation.ElementNotAvailableException]{return}
}

function Close-R18PendingPublicationDialog($PublicationAnchor) {
    $dialog=Get-R18BoundPublicationDialog $PublicationAnchor
    if(!$dialog){return $false}
    [R18Ui.Native]::DismissOwnedPublicationDialog($dialog.pid,$dialog.owner,$dialog.handle)
    $clock=[Diagnostics.Stopwatch]::StartNew()
    do{
        if([R18Ui.Native]::IsOwnedPublicationDialogClosed($dialog.pid,$dialog.owner,$dialog.handle)){return $true}
        Start-Sleep -Milliseconds 100
    }while($clock.ElapsedMilliseconds -lt 6000)
    throw 'R18_PUBLISH_DIALOG_CLOSE_TIMEOUT'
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

function New-R18PickerBinding([string]$Title,$Dialog,[int]$ProductPid,[intptr]$MainHandle){
    if(!$Dialog -or $ProductPid -le 0 -or $MainHandle -eq [intptr]::Zero){throw 'R18_NATIVE_DIALOG_SCOPE'}
    $handle=[intptr]$Dialog.Current.NativeWindowHandle
    if($handle -eq [intptr]::Zero -or $Dialog.Current.ProcessId -ne $ProductPid){throw 'R18_NATIVE_DIALOG_SCOPE'}
    @{title=$Title;pid=$ProductPid;owner=$MainHandle;handle=$handle;diagnostics=(New-R18NativePathDiagnostics)}
}

function Get-R18BoundPickerDialog($Picker){
    $handles=@([R18Ui.Native]::FindOwnedDialogs($Picker.pid,$Picker.owner,$Picker.title))
    if($handles.Count -ne 1 -or $handles[0] -ne $Picker.handle){throw 'R18_NATIVE_DIALOG_CHANGED'}
    Get-R18WindowFromHandle $Picker.handle $Picker.pid
}

function Read-R18PickerButton($Picker){
    $dialog=Get-R18BoundPickerDialog $Picker
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::AutomationIdProperty,'1')
    $buttons=@($Dialog.FindAll([Windows.Automation.TreeScope]::Descendants,$condition) | Where-Object {
        $current=$_.Current
        $current.ControlType.ProgrammaticName -cin 'ControlType.Button','ControlType.SplitButton' -and
            $current.IsEnabled -eq $true -and $current.IsOffscreen -eq $false -and $current.IsPassword -eq $false
    })
    if($buttons.Count -gt 1){throw 'R18_NATIVE_CONFIRM_AMBIGUOUS'}
    if($buttons.Count -eq 1){return $buttons[0]}
    Get-R18Win32PickerControl $Picker $true
}

function Get-R18PickerButtonCaption($Button){
    if($Button -is [R18Ui.Native+PickerControl]){return $Button.ReadText()}
    $Button.Current.Name
}

function Invoke-R18PickerConfirm($Picker,$Button,$Progress){
    if($Button -is [R18Ui.Native+PickerControl]){$Button.Confirm()}
    else{
        $null=Get-R18BoundPickerDialog $Picker
        $Button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
    }
    $Progress.phase='dialog-close'
    Wait-R18PickerClosed $Picker
}

function Wait-R18PickerClosed($Picker,[ValidateRange(1,5000)][int]$BudgetMs=5000,[scriptblock]$Clock,
    [scriptblock]$Pause={param($Ms) Start-Sleep -Milliseconds $Ms},
    [scriptblock]$CheckClosed={param($Bound) [R18Ui.Native]::IsOwnedDialogClosed($Bound.pid,$Bound.owner,$Bound.title,$Bound.handle)}){
    if(!$Clock){
        $watch=[Diagnostics.Stopwatch]::StartNew()
        $Clock={$watch.ElapsedMilliseconds}
    }
    while((& $Clock) -lt $BudgetMs){
        $closed=& $CheckClosed $Picker
        $remaining=$BudgetMs-(& $Clock)
        if($remaining -le 0){break}
        if($closed){return}
        $null=& $Pause ([Math]::Min(150,$remaining))
    }
    throw 'R18_NATIVE_DIALOG_CLOSE_TIMEOUT'
}

function Wait-R18PickerControl([scriptblock]$Read,[string]$TimeoutCode,[ValidateRange(1,8000)][int]$BudgetMs=8000,
    [scriptblock]$Clock,[scriptblock]$Pause={param($Ms) Start-Sleep -Milliseconds $Ms}){
    if(!$Clock){
        $watch=[Diagnostics.Stopwatch]::StartNew()
        $Clock={$watch.ElapsedMilliseconds}
    }
    while((& $Clock) -lt $BudgetMs){
        $control=$null
        try{$control=& $Read}catch [Windows.Automation.ElementNotAvailableException] {}
        catch{
            if(Get-R18NativePickerFaultCode $_){throw}
            throw [InvalidOperationException]::new($TimeoutCode,$_.Exception)
        }
        $remaining=$BudgetMs-(& $Clock)
        if($remaining -le 0){break}
        if($control){return $control}
        $null=& $Pause ([Math]::Min(150,$remaining))
    }
    throw $TimeoutCode
}

function Invoke-R18CreateCancellation($Picker){
    if(!$Picker){return 'DIALOG_UNBOUND'}
    try{[R18Ui.Native]::PostOwnedDialogCancel($Picker.pid,$Picker.owner,$Picker.title,$Picker.handle)}
    catch{return 'CANCEL_FAILED'}
}

function Get-R18NativePickerFaultCode($Record){
    $codes=@('R18_NATIVE_DIALOG_CHANGED','R18_NATIVE_DIALOG_SCOPE','R18_NATIVE_DIALOG_HANDLE_DRIFT','R18_NATIVE_PATH_EDIT_WAIT',
        'R18_NATIVE_PATH_SET_VALUE','R18_NATIVE_PATH_READBACK','R18_NATIVE_CONFIRM_WAIT','R18_NATIVE_CONFIRM_AMBIGUOUS')
    $exception=$Record.Exception
    for($depth=0;$null -ne $exception -and $depth -lt 16;$depth++){
        if($exception.Message -cin $codes){return $exception.Message}
        $exception=$exception.InnerException
    }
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
        'dialog-close' {'R18_CREATE_DIALOG_CLOSE_FAILED'}
        'workspace-process' {'R18_CREATE_WORKSPACE_PROCESS_FAILED'}
        'workspace-identity' {'R18_CREATE_WORKSPACE_IDENTITY_FAILED'}
        'workspace-tree' {'R18_CREATE_WORKSPACE_TREE_FAILED'}
        'workspace-product-error' {'R18_CREATE_WORKSPACE_PRODUCT_ERROR'}
        'workspace-manifest' {'R18_CREATE_WORKSPACE_MANIFEST_FAILED'}
        'workspace-predated' {'R18_CREATE_WORKSPACE_PREDATED'}
        'workspace-timeout' {'R18_CREATE_WORKSPACE_TIMEOUT_FAILED'}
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
