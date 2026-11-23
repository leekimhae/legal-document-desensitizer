function Get-R18PickerStepFault($Record,[string]$Stage,$Progress){
    $kind=switch -CaseSensitive ($Stage){
        {$_ -cin 'import','verify-import'} {'IMPORT';break}
        {$_ -cin 'step10-import-negative','verify-negative'} {'NEGATIVE_IMPORT';break}
        {$_ -cin 'open-original','open-recovery'} {'REOPEN';break}
    }
    if(!$kind){throw 'R18_PICKER_FAULT_STAGE'}
    $phase=$Progress.phase
    $phases=@('request','dependencies','case-binding','input','prior-confirmation','open-picker','bind-dialog',
        'folder-edit','folder-write','folder-readback','folder-navigation','folder-verify','file-edit',
        'file-write','file-readback','confirm-control','intent','confirm','dialog-close','workspace-readback','receipt','receipt-verify')
    if($phase -cnotin $phases){$phase='request'}
    $fault=Get-R18StepFault $Record $Stage
    $fault.phase=$phase
    $fault.code='R18_'+$kind+'_'+$phase.ToUpperInvariant().Replace('-','_')+'_FAILED'
    $fault
}
