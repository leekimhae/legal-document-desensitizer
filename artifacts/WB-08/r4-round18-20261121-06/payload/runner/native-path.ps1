function Find-R18NativePathEdit($Editors,[scriptblock]$ParentOf){
    # Match the successful Run 08's native UIA selectors. Trust the verified HWND,
    # since a UIA provider may supply different PID metadata for its descendants.
    $ready=@($Editors | Where-Object {
        $current=$_.Current
        $current.IsEnabled -eq $true -and $current.IsOffscreen -eq $false -and $current.IsPassword -eq $false
    })
    $targets=@($ready | Where-Object {
        $_.Current.AutomationId -eq '1148' -or $_.Current.Name -match '^(文件名|文件夹|File name|Folder)(\s|[:：(（]|$)'
    })
    if($targets.Count -ne 1){
        $targets=@(foreach($edit in $ready){
            if($edit.Current.AutomationId -ne '1001'){continue}
            $ancestor=$edit
            for($depth=1;$depth -le 4;$depth++){
                $ancestor=& $ParentOf $ancestor
                if(!$ancestor){break}
                if($ancestor.Current.AutomationId -in '1148','FileNameControlHost','FileNameControl'){$edit;break}
            }
        })
    }
    if($targets.Count -eq 1){$targets[0]}
}

function Read-R18NativePathPattern($Picker){
    $dialog=Get-R18BoundPickerDialog $Picker
    $type=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Edit)
    $editors=$dialog.FindAll([Windows.Automation.TreeScope]::Descendants,$type)
    $edit=Find-R18NativePathEdit $editors {param($node) [Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($node)}
    if(!$edit){return}
    $pattern=$null
    if($edit.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$pattern) -and !$pattern.Current.IsReadOnly){$pattern}
}

function Set-R18NativePath($Picker,[string]$PathText){
    $nativeClock=[Diagnostics.Stopwatch]::StartNew()
    $elapsed={$nativeClock.ElapsedMilliseconds}
    $pattern=Wait-R18PickerControl {Read-R18NativePathPattern $Picker} 'R18_NATIVE_PATH_EDIT_WAIT' -Clock $elapsed
    $null=Get-R18BoundPickerDialog $Picker
    if($nativeClock.ElapsedMilliseconds -ge 8000){throw 'R18_NATIVE_PATH_EDIT_WAIT'}
    try{$pattern.SetValue($PathText)}
    catch{throw [InvalidOperationException]::new('R18_NATIVE_PATH_SET_VALUE',$_.Exception)}
    $null=Wait-R18PickerControl {
        $current=Read-R18NativePathPattern $Picker
        if($current -and $current.Current.Value -ceq $PathText){$true}
    } 'R18_NATIVE_PATH_READBACK' -Clock $elapsed
    Wait-R18PickerControl {Read-R18PickerButton (Get-R18BoundPickerDialog $Picker)} 'R18_NATIVE_CONFIRM_WAIT' -Clock $elapsed
}
