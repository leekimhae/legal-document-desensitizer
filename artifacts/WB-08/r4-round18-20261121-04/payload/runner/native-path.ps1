function Set-R18NativePath([string]$Title,[string]$PathText,$Dialog=$null) {
    $boundPid=if ($Dialog) {$Dialog.Current.ProcessId} else {$null}
    if (!$Dialog) {$dialog=Get-R18Dialog $Title}
    $editType=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty,[System.Windows.Automation.ControlType]::Edit)
    $editors=@($dialog.FindAll([System.Windows.Automation.TreeScope]::Descendants,$editType)|Where-Object {
        ($null -eq $boundPid -or $_.Current.ProcessId -eq $boundPid) -and $_.Current.IsEnabled -and !$_.Current.IsOffscreen -and !$_.Current.IsPassword
    })
    $targets=@($editors|Where-Object{
        $_.Current.AutomationId -eq '1148' -or $_.Current.Name -match '^(文件名|文件夹|File name|Folder)(\s|[:：(（]|$)'
    })
    if ($targets.Count -ne 1) {
        $targets=@(foreach($edit in $editors) {
            if ($edit.Current.AutomationId -ne '1001') {continue}
            $ancestor=$edit
            for($depth=1;$depth -le 4;$depth++) {
                $ancestor=[System.Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($ancestor)
                if (!$ancestor) {break}
                if ($ancestor.Current.AutomationId -in @('1148','FileNameControlHost','FileNameControl')) {$edit;break}
            }
        })
    }
    if ($targets.Count -ne 1) {throw "R4_FILE_OR_FOLDER_EDIT_COUNT=$($targets.Count)"}
    $target=$targets[0]
    $value=$target.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    $value.SetValue($PathText)
    if ($value.Current.Value -cne $PathText) {throw 'R4_NATIVE_PATH_READBACK'}
    [ordered]@{utc=[DateTime]::UtcNow.ToString('o');action='set-confirmed-dialog-path';title=$Title;editName=$target.Current.Name;editId=$target.Current.AutomationId;characters=$PathText.Length}
}

