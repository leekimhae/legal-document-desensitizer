$createProgress.phase = 'dependencies'
$mayHavePicker = $false
$picker = $null
try {
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'negative-lib.ps1'))))
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'initial-readiness-p3.ps1'))))
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'readiness-poll.ps1'))))

    $createProgress.phase = 'preflight'
    $anchor = Read-StepJson (Join-Path $RunDir 'negative-product-bound.json')
    if ($anchor.identity -cne $SpecialConfig.expectedIdentity -or $anchor.session -ne $SpecialConfig.expectedSession -or
        $anchor.entry -cne (Join-Path $Install 'start-portable.cmd')) { throw 'R18_START_ANCHOR_REQUIRED' }
    foreach ($leaf in @('negative-fill.intent.json', 'negative-create-intent.json', 'negative-parent-intent.json', 'negative-case.json')) {
        if (Test-Path -LiteralPath (Join-Path $RunDir $leaf)) { throw 'R18_CREATE_ALREADY_CLAIMED' }
    }
    if ((Test-Path -LiteralPath $ExpectedRoot) -or !(Test-Path -LiteralPath $PublishParent -PathType Container)) {
        throw 'R18_FRESH_PUBLISH_PARENT_REQUIRED'
    }

    $preCreateBudgetMs = 30000
    $wholePoll = [Diagnostics.Stopwatch]::StartNew()
    function Get-R18CreateReadiness([ref]$Controls) {
        $remaining = $preCreateBudgetMs - $wholePoll.ElapsedMilliseconds
        if ($remaining -le 0) { throw 'R18_PRE_CREATE_BUDGET_EXHAUSTED' }
        Wait-R18InitialReadiness -Anchor $anchor -Install $Install -CaseLabel $CaseLabel -BudgetMs $remaining -Controls $Controls
    }
    function Confirm-R18CreateControl($Recorded, [string]$ExpectedStatus) {
        $confirmed = $null
        $readiness = Get-R18CreateReadiness ([ref]$confirmed)
        if ($readiness.status -cne $ExpectedStatus -or !$confirmed -or $confirmed.handle -ne $Recorded.handle -or
            $wholePoll.ElapsedMilliseconds -ge $preCreateBudgetMs) {
            throw 'R18_PRE_CREATE_STATE_OR_WINDOW_CHANGED'
        }
        $confirmed
    }
    $createProgress.phase = 'readiness'
    $controls = $null
    $initial = Get-R18CreateReadiness ([ref]$controls)
    Save-StepEvidence 'negative-pre-create-first.json' $initial
    if ($initial.status -ceq 'READY_TO_FILL') {
        $createProgress.phase = 'fill'
        Save-StepEvidence 'negative-fill.intent.json' ([ordered]@{mainPid=$anchor.mainPid;startedUtc=$anchor.startedUtc})
        $target = Confirm-R18CreateControl $controls 'READY_TO_FILL'
        $target.edit.SetValue($CaseLabel)
        $createProgress.phase = 'readiness'
        $initial = Get-R18CreateReadiness ([ref]$controls)
        Save-StepEvidence 'negative-pre-create-filled.json' $initial
    }
    if ($initial.status -cne 'READY_TO_CREATE' -or !$controls.button) { throw 'R18_PRE_CREATE_BLOCKED' }

    $createProgress.phase = 'create-revalidate'
    Save-StepEvidence 'negative-create-intent.json' ([ordered]@{utc=[DateTime]::UtcNow.ToString('o');product=$anchor;caseLabel=$CaseLabel;expectedPublishRoot=$ExpectedRoot})
    $target = Confirm-R18CreateControl $controls 'READY_TO_CREATE'
    $mainHandle = [intptr]$target.handle
    $createProgress.phase = 'create-invoke'
    $mayHavePicker = $true
    Invoke-StepElement $target.button
    $createProgress.phase = 'dialog-wait'
    $dialog = Wait-R18OwnedCreateDialog $FolderTitle $anchor.mainPid $mainHandle
    $picker = New-R18PickerBinding $FolderTitle $dialog $anchor.mainPid $mainHandle
    $pickerProgress.binding = $picker
    $createProgress.phase = 'native-path'
    $button = Set-R18NativePath $picker $PublishParent
    $createProgress.phase = 'parent-confirm'
    Save-StepEvidence 'negative-parent-intent.json' ([ordered]@{utc=[DateTime]::UtcNow.ToString('o');selected=$PublishParent})
    Invoke-R18PickerConfirm $picker $button $createProgress

    $case = Wait-R18NewWorkspace $createProgress -VerifyProduct {
        param($Progress)
        Assert-R18WorkspaceProduct $anchor $mainHandle $life $sid $Install $Progress
    } -ReadTree {
        param($Progress)
        Read-R18WorkspaceTree $anchor.mainPid $mainHandle $Progress
    } -ReadManifest {
        param($Id,$Progress)
        Read-R18WorkspaceManifest $Id $CaseLabel $ExpectedRoot $anchor.startedUtc $existingCases $Progress
    }
    $createProgress.phase = 'workspace-identity'
    if ((Get-StepHash (Join-Path $Install 'out\main\index.js')) -cne $anchor.mainSha256 -or
        $anchor.mainSha256 -cne $R18Config.digests.'out/main/index.js') { throw 'R18_WORKSPACE_IDENTITY_DRIFT' }
    $createProgress.phase = 'receipt'
    Save-StepEvidence 'negative-case.json' $case
    [ordered]@{status='SINGLE_CASE_CREATED';workspace=$case;product=$anchor;fullR4Allowed=$true}
} catch {
    if ($mayHavePicker) {
        $createProgress.cancel = Invoke-R18CreateCancellation $picker
    }
    throw
}
