function New-R18NativePathDiagnostics {
    [ordered]@{editorCount=0;readyCount=0;primaryMatchCount=0;fallbackMatchCount=0;
        patternFound=$false;isReadOnly=$null;automationIdCategory='NONE';selectionTier='NONE'}
}

function Test-R18ReadyNativeEdit($Current){
    $Current.IsEnabled -is [bool] -and $Current.IsEnabled -and
        $Current.IsOffscreen -is [bool] -and !$Current.IsOffscreen -and
        $Current.IsPassword -is [bool] -and !$Current.IsPassword
}

function Test-R18PickerPathBranch($Element,$Dialog,[scriptblock]$ParentOf){
    for($depth=0;$null -ne $Element -and $depth -lt 16;$depth++){
        if($Element -eq $Dialog){return $true}
        $current=$Element.Current
        if($current.AutomationId -in 'SearchEditBox','SearchBox','AddressBandRoot' -or
           $current.ClassName -in 'SearchEditBox','SearchEditBoxWrapperClass','SearchBox','Search Box',
               'UniversalSearchBand','Address Band Root','AddressBand','UIProperty'){return $false}
        $Element=& $ParentOf $Element
    }
    $false
}

function Find-R18NativePathEdit($Editors,[scriptblock]$ParentOf,$Diagnostics,$Dialog){
    # All editors come from the verified dialog HWND. Some providers report a
    # different PID for descendants, so keep the identity check at the HWND.
    if($null -ne $Editors){$Diagnostics.editorCount=@($Editors).Count}
    $ready=@($Editors | Where-Object {Test-R18ReadyNativeEdit $_.Current})
    $Diagnostics.readyCount=$ready.Count
    $targets=@($ready | Where-Object {
        ($_.Current.AutomationId -cin '1148','1152' -or
            $_.Current.Name -match '^(文件名|文件夹|File name|Folder)(\s|[:：(（]|$)') -and
            (Test-R18PickerPathBranch $_ $Dialog $ParentOf)
    })
    $Diagnostics.primaryMatchCount=$targets.Count
    $tier='UIA_PRIMARY'
    if(!$targets.Count){
        $tier='UIA_FILE_NAME_HOST'
        $targets=@(foreach($edit in $ready){
            if($edit.Current.AutomationId -cne '1001' -or !(Test-R18PickerPathBranch $edit $Dialog $ParentOf)){continue}
            $ancestor=$edit
            for($depth=1;$depth -le 4;$depth++){
                $ancestor=& $ParentOf $ancestor
                if(!$ancestor -or $ancestor -eq $Dialog){break}
                if($ancestor.Current.AutomationId -cin '1148','1152','FileNameControlHost','FileNameControl'){$edit;break}
            }
        })
        $Diagnostics.fallbackMatchCount=$targets.Count
    }
    if($targets.Count -gt 1){$Diagnostics.automationIdCategory='AMBIGUOUS';return}
    if(!$targets.Count){
        if($Diagnostics.editorCount -eq 1 -and $ready.Count -eq 1){
            if(Test-R18PickerPathBranch $ready[0] $Dialog $ParentOf){
                $Diagnostics.automationIdCategory='UNRECOGNIZED'
                $Diagnostics.selectionTier='SOLE_EDIT'
                return $ready[0]
            }
            $Diagnostics.automationIdCategory='EXCLUDED_BRANCH'
        }elseif($ready.Count){$Diagnostics.automationIdCategory='UNRECOGNIZED'}
        return
    }
    $edit=$targets[0]
    $Diagnostics.selectionTier=$tier
    $Diagnostics.automationIdCategory=switch -CaseSensitive ($edit.Current.AutomationId){
        '1148' {'ID_1148'}
        '1152' {'ID_1152'}
        '1001' {'ID_1001'}
        default {'LOCALIZED_LABEL'}
    }
    $edit
}

function Get-R18Win32PickerControl($Picker,[bool]$Confirm){
    [R18Ui.Native]::FindOwnedPickerControl($Picker.pid,$Picker.owner,$Picker.title,$Picker.handle,$Confirm)
}

function Read-R18NativePathPattern($Picker,[scriptblock]$ParentOf={
    param($node) [Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($node)
}){
    $dialog=Get-R18BoundPickerDialog $Picker
    $type=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Edit)
    $editors=$dialog.FindAll([Windows.Automation.TreeScope]::Descendants,$type)
    $sample=New-R18NativePathDiagnostics
    $Picker.diagnostics=$sample
    $edit=Find-R18NativePathEdit $editors $ParentOf $sample $dialog
    if($sample.automationIdCategory -ceq 'AMBIGUOUS'){return}
    # External UIA clients can expose the classic path HWND as a Pane or omit
    # it from the Edit view. Bind the exact native control before trying a
    # weak candidate. Read-only native controls never fall through.
    if(!$edit -or $sample.selectionTier -ceq 'SOLE_EDIT'){
        $native=Get-R18Win32PickerControl $Picker $false
        if($native){
            $sample.automationIdCategory='ID_'+$native.Id
            $sample.selectionTier='WIN32_'+$native.Id
            $sample.isReadOnly=$native.IsReadOnly()
            if(!$sample.isReadOnly){$native}
            return
        }
    }
    if(!$edit){return}
    $pattern=$null
    if(!$edit.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$pattern) -or !$pattern){return}
    $sample.patternFound=$true
    $readOnly=$pattern.Current.IsReadOnly
    if($readOnly -isnot [bool]){return}
    $sample.isReadOnly=$readOnly
    if(!$readOnly){
        if($sample.selectionTier -ceq 'SOLE_EDIT'){$sample.selectionTier='SOLE_WRITABLE_EDIT'}
        $pattern
    }
}

function Set-R18NativePath($Picker,[string]$PathText,$Progress){
    $nativeClock=[Diagnostics.Stopwatch]::StartNew()
    $elapsed={$nativeClock.ElapsedMilliseconds}
    if($Progress){$Progress.phase='file-edit'}
    $pattern=Wait-R18PickerControl {Read-R18NativePathPattern $Picker} 'R18_NATIVE_PATH_EDIT_WAIT' -Clock $elapsed
    $null=Get-R18BoundPickerDialog $Picker
    if($nativeClock.ElapsedMilliseconds -ge 8000){throw 'R18_NATIVE_PATH_EDIT_WAIT'}
    if($Progress){$Progress.phase='file-write'}
    try{
        if($pattern -is [R18Ui.Native+PickerControl]){$pattern.SetPath($PathText)}
        else{$pattern.SetValue($PathText)}
    }
    catch{throw [InvalidOperationException]::new('R18_NATIVE_PATH_SET_VALUE',$_.Exception)}
    if($Progress){$Progress.phase='file-readback'}
    $null=Wait-R18PickerControl {
        $current=Read-R18NativePathPattern $Picker
        if(!$current){return}
        $value=if($current -is [R18Ui.Native+PickerControl]){$current.ReadText()}else{$current.Current.Value}
        if($value -ceq $PathText){$true}
    } 'R18_NATIVE_PATH_READBACK' -Clock $elapsed
    if($Progress){$Progress.phase='confirm-control'}
    Wait-R18PickerControl {Read-R18PickerButton $Picker} 'R18_NATIVE_CONFIRM_WAIT' -Clock $elapsed
}
