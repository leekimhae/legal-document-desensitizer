function New-R18NativePathDiagnostics {
    [ordered]@{editorCount=0;readyCount=0;primaryMatchCount=0;fallbackMatchCount=0;
        patternFound=$false;isReadOnly=$null;automationIdCategory='NONE'}
}

function Find-R18NativePathEdit($Editors,[scriptblock]$ParentOf,$Diagnostics){
    # All editors come from the verified dialog HWND. Some providers report a
    # different PID for descendants, so keep the identity check at the HWND.
    if($null -ne $Editors){$Diagnostics.editorCount=@($Editors).Count}
    $ready=@($Editors | Where-Object {
        $current=$_.Current
        $current.IsEnabled -eq $true -and $current.IsOffscreen -eq $false -and $current.IsPassword -eq $false
    })
    $Diagnostics.readyCount=$ready.Count
    $targets=@($ready | Where-Object {
        $_.Current.AutomationId -cin '1148','1152' -or $_.Current.Name -match '^(文件名|文件夹|File name|Folder)(\s|[:：(（]|$)'
    })
    $Diagnostics.primaryMatchCount=$targets.Count
    if(!$targets.Count){
        $targets=@(foreach($edit in $ready){
            if($edit.Current.AutomationId -ne '1001'){continue}
            $ancestor=$edit
            for($depth=1;$depth -le 4;$depth++){
                $ancestor=& $ParentOf $ancestor
                if(!$ancestor){break}
                if($ancestor.Current.AutomationId -cin '1148','1152','FileNameControlHost','FileNameControl'){$edit;break}
            }
        })
        $Diagnostics.fallbackMatchCount=$targets.Count
    }
    if($targets.Count -gt 1){$Diagnostics.automationIdCategory='AMBIGUOUS';return}
    if(!$targets.Count){
        if($ready.Count){$Diagnostics.automationIdCategory='UNRECOGNIZED'}
        return
    }
    $edit=$targets[0]
    $Diagnostics.automationIdCategory=switch -CaseSensitive ($edit.Current.AutomationId){
        '1148' {'ID_1148'}
        '1152' {'ID_1152'}
        '1001' {'ID_1001'}
        default {'LOCALIZED_LABEL'}
    }
    $edit
}

function Read-R18NativePathPattern($Picker){
    $dialog=Get-R18BoundPickerDialog $Picker
    $type=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Edit)
    $editors=$dialog.FindAll([Windows.Automation.TreeScope]::Descendants,$type)
    $sample=New-R18NativePathDiagnostics
    $Picker.diagnostics=$sample
    $edit=Find-R18NativePathEdit $editors {param($node) [Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($node)} $sample
    if(!$edit){return}
    $pattern=$null
    if(!$edit.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$pattern) -or !$pattern){return}
    $sample.patternFound=$true
    $readOnly=$pattern.Current.IsReadOnly
    if($readOnly -isnot [bool]){return}
    $sample.isReadOnly=$readOnly
    if(!$readOnly){$pattern}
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
