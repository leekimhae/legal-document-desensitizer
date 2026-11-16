# Dot-source this in the guest interactive standard-user worker.
# $RunDir, $Bundle and $Install come from the worker.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'controls.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'native-path.ps1'))))
Add-Type -AssemblyName System.Windows.Forms

function Get-R15CaseField($window) {
    $id=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty,'case-label')
    $window.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$id)
}

function Set-R15CaseLabel([string]$Label) {
    if([string]::IsNullOrWhiteSpace($Label)){throw 'CASE_LABEL_REQUIRED'}
    $main=Get-R15Main
    $edit=Get-R15CaseField $main
    if (!$edit -or $edit.Current.IsOffscreen) {
        $null=Invoke-R15Control '案件与工作区' Button
        Start-Sleep -Milliseconds 350
        $edit=Get-R15CaseField (Get-R15Main)
    }
    if(!$edit -or !$edit.Current.IsEnabled){throw 'CASE_LABEL_EDIT_UNAVAILABLE'}
    $mainHwnd=[intptr]$main.Current.NativeWindowHandle
    [void][R15Ui.Native]::SetForegroundWindow($mainHwnd)
    $edit.SetFocus()
    if([R15Ui.Native]::GetForegroundWindow() -ne $mainHwnd -or
       ![System.Windows.Automation.Automation]::Compare([System.Windows.Automation.AutomationElement]::FocusedElement,$edit)){throw 'CASE_LABEL_FOCUS_MISMATCH'}
    $oldText=[System.Windows.Forms.Clipboard]::GetDataObject()
    try {
        [System.Windows.Forms.Clipboard]::SetText($Label)
        [System.Windows.Forms.SendKeys]::SendWait('^a')
        [System.Windows.Forms.SendKeys]::SendWait('^v')
        $watch=[Diagnostics.Stopwatch]::StartNew()
        do {
            $row=Get-R15CaseField (Get-R15Main)
            $read=$row.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value
            $create=$null
            try {$create=Find-R15Element (Get-R15Main) '^创建工作区$' Button} catch { }
            if($read -ceq $Label -and $create){break}
            Start-Sleep -Milliseconds 150
        } while ($watch.Elapsed.TotalSeconds -lt 4)
        if($read -cne $Label -or !$create){throw 'CASE_LABEL_OR_REACT_CREATE_ENABLE_NOT_OBSERVED'}
    } finally {
        if($null -ne $oldText){[System.Windows.Forms.Clipboard]::SetDataObject($oldText,$true)}
        else{[System.Windows.Forms.Clipboard]::Clear()}
    }
    [ordered]@{utc=[DateTime]::UtcNow.ToString('o');caseLabel=$read;createEnabled=$create.Current.IsEnabled}
}

function Get-R15PositiveFiles {
    $names=@('01-同名甲-合成.txt','02-同名乙-合成.txt','03-文书-合成.docx','04-表格-合成.html','05-文字-合成.pdf','06-全新两页扫描-合成.pdf')
    foreach($name in $names){Join-Path (Join-Path $Bundle 'materials\positive') $name}
}

function Confirm-R15Picker([string]$Title) {
    $dlg=Get-R15Dialog $Title
    $button=Find-R15Element $dlg '.*' '' '1'
    if ($button.Current.ControlType.ProgrammaticName -notin @('ControlType.Button','ControlType.SplitButton')){throw 'FILE_DIALOG_CONFIRM_BUTTON_NOT_FOUND'}
    $invoke=$button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
    $invoke.Invoke()
    $watch=[Diagnostics.Stopwatch]::StartNew()
    do {
        Start-Sleep -Milliseconds 150
        try {$still=Get-R15Dialog $Title} catch {$still=$null}
    } while ($still -and $watch.Elapsed.TotalSeconds -lt 3)
    [ordered]@{utc=[DateTime]::UtcNow.ToString('o');dialog=$Title;confirmActivated=$true;dialogClosed=(-not $still)}
}

function Select-R15PublishParent([string]$PublishParent) {
    if(![IO.Path]::IsPathRooted($PublishParent)){throw 'ABSOLUTE_SELECTED_PUBLISH_PARENT_REQUIRED'}
    $directory=Get-Item -LiteralPath $PublishParent -ErrorAction Stop
    if(!$directory.PSIsContainer){throw 'SELECTED_PUBLISH_PARENT_NOT_DIRECTORY'}
    $title='选择发布父目录（将新建 02_Agent脱敏材料）'
    Set-R15NativePath $title $directory.FullName
    Confirm-R15Picker $title
}

function Select-R15PositiveInputs {
    $title='选择要安全导入的案件材料'
    $paths=@(Get-R15PositiveFiles)
    $values=foreach ($p in $paths){
        if(!(Test-Path -LiteralPath $p -PathType Leaf)){throw "MATERIAL_NOT_FOUND $p"}
        '"'+$p+'"'
    }
    Set-R15NativePath $title ($values -join ' ')
    Confirm-R15Picker $title
}
