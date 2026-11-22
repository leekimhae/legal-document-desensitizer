function Open-R18PositiveCase([string]$ActionId){
    $pickerStepProgress.phase='case-binding'
    Assert-R18NoSecretPrompt
    $scope=Get-R18LaterScope
    $current=Get-R18Tree -Limit 2400
    if(($current.elements.name -join ' ').Contains($scope.workspaceId)){
        return @{status='CURRENT_CASE_OBSERVED_NO_REOPEN';workspaceId=$scope.workspaceId}
    }
    $pickerStepProgress.phase='dependencies'
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'picker.ps1'),[Text.Encoding]::UTF8)))
    $pickerStepProgress.phase='open-picker'
    $main=Get-R18Main
    $field=Get-R18CaseField $main
    if(!$field -or $field.Current.IsOffscreen){
        $summary=Find-R18Element $main '案件与工作区' Button
        $summary.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern).Expand()
    }
    $button=Find-R18Element (Get-R18Main) '^打开已有工作区$' Button
    $pickerStepProgress.phase='intent'
    $intent=Save-R18LaterIntent $ActionId @{workspaceId=$scope.workspaceId;caseRoot=$scope.caseRoot}
    $pickerStepProgress.phase='open-picker'
    $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
    $pickerStepProgress.phase='bind-dialog'
    $title='选择已有的内部工作区（UUID 文件夹）'
    $dialog=Wait-R18OwnedCreateDialog $title $life.anchor.mainPid ([intptr]$life.anchor.handle) -BudgetMs 15000
    $picker=New-R18PickerBinding $title $dialog $life.anchor.mainPid ([intptr]$life.anchor.handle)
    $pickerProgress.binding=$picker
    $confirm=Set-R18NativePath $picker $scope.caseRoot $pickerStepProgress
    $pickerStepProgress.phase='confirm'
    Invoke-R18PickerConfirm $picker $confirm $pickerStepProgress
    [ordered]@{status='OPEN_SUBMITTED';intent=$intent}
}
