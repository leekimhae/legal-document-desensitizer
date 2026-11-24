function New-R18ImportFilenameList([string[]]$Names){
    if($Names.Count -ne 6){throw 'R18_IMPORT_FILE_COUNT'}
    $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    $quoted=foreach($name in $Names){
        if([string]::IsNullOrWhiteSpace($name) -or $name -in '.','..' -or
            $name -cne $name.Trim().TrimEnd('.') -or $name.IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0 -or
            !$seen.Add($name)){throw 'R18_IMPORT_FILE_NAME'}
        '"'+$name+'"'
    }
    $quoted -join ' '
}

function Read-R18ImportFilenameEdit($Picker){
    $control=Get-R18Win32PickerControl $Picker $false
    if($control -and $control.Id -eq 1148 -and !$control.IsReadOnly()){$control}
}

function Set-R18MultiImportSelection($Picker,[string]$Folder,[string[]]$Names,$Progress){
    $Progress.phase='input'
    $list=New-R18ImportFilenameList $Names
    $folderPath=[IO.Path]::GetFullPath($Folder)
    if(!(Test-Path -LiteralPath $folderPath -PathType Container)){throw 'R18_IMPORT_FOLDER_MISSING'}
    $Progress.phase='folder-edit'
    $edit=Wait-R18PickerControl {Read-R18ImportFilenameEdit $Picker} 'R18_IMPORT_FOLDER_EDIT_FAILED'
    $Progress.phase='folder-write'
    $edit.SetPath($folderPath)
    $Progress.phase='folder-readback'
    if($edit.ReadText() -cne $folderPath){throw 'R18_IMPORT_FOLDER_READBACK_FAILED'}
    $Progress.phase='folder-navigation'
    $edit.NavigateFolder($folderPath)
    $Progress.phase='folder-verify'
    $null=Wait-R18PickerControl {
        $address=[R18Ui.Native]::FindOwnedPickerAddress($Picker.pid,$Picker.owner,$Picker.title,$Picker.handle)
        if($address -and $address.ReadText() -match '^(?:地址|Address)\s*[:：]\s*(.+)$' -and $Matches[1] -ieq $folderPath){
            $current=Read-R18ImportFilenameEdit $Picker
            if($current -and $current.ReadText() -ceq ''){$true}
        }
    } 'R18_IMPORT_FOLDER_VERIFY_FAILED'
    Set-R18BoundImportText $Picker $list $Progress
}

function Set-R18BoundImportText($Picker,[string]$Text,$Progress){
    $Progress.phase='file-edit'
    $edit=Wait-R18PickerControl {Read-R18ImportFilenameEdit $Picker} 'R18_IMPORT_FILE_EDIT_FAILED'
    $Progress.phase='file-write'
    $edit.SetPath($Text)
    $Progress.phase='file-readback'
    if($edit.ReadText() -cne $Text){throw 'R18_IMPORT_FILE_READBACK_FAILED'}
    $Progress.phase='confirm-control'
    $button=Wait-R18PickerControl {Get-R18Win32PickerControl $Picker $true} 'R18_IMPORT_CONFIRM_CONTROL_FAILED'
    if($button.Id -ne 1 -or $button.ReadText() -cnotmatch '^安全导入'){throw 'R18_IMPORT_CONFIRM_CONTROL_FAILED'}
    $button
}
