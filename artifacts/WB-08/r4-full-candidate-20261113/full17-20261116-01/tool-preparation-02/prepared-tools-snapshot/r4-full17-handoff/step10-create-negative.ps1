. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'negative-lib.ps1'))))
$Product=Get-StepProcess
$case=Find-StepCase
if(!$case) {
    $dialog=Get-StepDialog $FolderTitle
    if(!$dialog -and !(Test-Path -LiteralPath (Join-Path $RunDir 'negative-create-intent.json'))){
        if(Test-Path -LiteralPath $ExpectedRoot){throw "PUBLISH_ROOT_ALREADY_EXISTS $ExpectedRoot"}
        [void][IO.Directory]::CreateDirectory($PublishParent)
        $null=Wait-StepControl '案件与工作区' Button
        $null=Set-R17CaseLabel $CaseLabel
        $button=Wait-StepControl '^创建工作区$' Button
        Save-StepEvidence 'negative-create-intent.json' ([ordered]@{utc=[DateTime]::UtcNow.ToString('o');product=$Product;caseLabel=$CaseLabel;expectedPublishRoot=$ExpectedRoot})
        Invoke-StepElement $button
    }
    if(!(Test-Path -LiteralPath (Join-Path $RunDir 'negative-parent-intent.json'))){
        $dialog=Wait-StepDialog $FolderTitle
        $null=Set-R17NativePath $FolderTitle $PublishParent
        $button=Find-R17Element $dialog '.*' '' '1'
        if($button.Current.ControlType.ProgrammaticName -notin 'ControlType.Button','ControlType.SplitButton'){throw 'PUBLISH_CONFIRM_NOT_A_BUTTON'}
        Save-StepEvidence 'negative-parent-intent.json' ([ordered]@{utc=[DateTime]::UtcNow.ToString('o');selected=$PublishParent;button=$button.Current.Name})
        Invoke-StepElement $button
    }
    $w=[Diagnostics.Stopwatch]::StartNew()
    do {
        $case=Find-StepCase
        if($case){break}
        $tree=Get-R17Tree
        $errorRows=@($tree.elements|Where-Object {$_.name -match '[（(][A-Z][A-Z_]+[）)]|已阻止继续处理'}|ForEach-Object {$_.name})
        if($errorRows.Count){throw ($errorRows -join ' | ')}
        Start-Sleep -Milliseconds 240
    }while($w.Elapsed.TotalSeconds -lt 28)
}
if(!$case){throw 'NEW_CASE_NOT_YET_OBSERVED'}
if(!(Test-Path -LiteralPath (Join-Path $RunDir 'negative-case.json'))){Save-StepEvidence 'negative-case.json' $case}
[ordered]@{stage='new-case';product=$Product;workspace=$case}
