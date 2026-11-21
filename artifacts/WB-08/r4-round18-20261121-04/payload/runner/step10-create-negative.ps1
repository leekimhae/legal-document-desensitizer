$createProgress.phase = 'dependencies'
$mayHavePicker = $false
$dialogHandle = [intptr]::Zero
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
    $dialogHandle = [intptr]$dialog.Current.NativeWindowHandle
    $createProgress.phase = 'native-path'
    $null = Set-R18NativePath $FolderTitle $PublishParent -Dialog $dialog
    $createProgress.phase = 'parent-button'
    $dialog = Read-R18OwnedCreateDialog $FolderTitle $anchor.mainPid $mainHandle
    if (!$dialog -or [intptr]$dialog.Current.NativeWindowHandle -ne $dialogHandle) { throw 'R18_CREATE_DIALOG_CHANGED' }
    $button = Read-R18CreateButton $dialog '1' $anchor.mainPid
    $createProgress.phase = 'parent-confirm'
    Save-StepEvidence 'negative-parent-intent.json' ([ordered]@{utc=[DateTime]::UtcNow.ToString('o');selected=$PublishParent})
    Invoke-StepElement $button

    $createProgress.phase = 'workspace-observe'
    $watch = [Diagnostics.Stopwatch]::StartNew()
    do {
        $product = Get-StepProcess
        if (!(Test-R18ReadinessIdentity $product $anchor)) { throw 'R18_IDENTITY_DRIFT_AFTER_CREATE' }
        $case = Find-StepCase
        if ($case) { break }
        Start-Sleep -Milliseconds 240
    } while ($watch.Elapsed.TotalSeconds -lt 28)
    if (!$case) { throw 'NEW_CASE_NOT_YET_OBSERVED' }
    Save-StepEvidence 'negative-case.json' $case
    [ordered]@{status='SINGLE_CASE_CREATED';workspace=$case;product=$product;fullR4Allowed=$true}
} catch {
    if ($mayHavePicker) {
        $createProgress.cancel = Invoke-R18CreateCancellation {
            Read-R18OwnedCreateDialog $FolderTitle $anchor.mainPid $mainHandle
        } {
            param($picker)
            Invoke-StepElement (Read-R18CreateButton $picker '2' $anchor.mainPid)
        } $dialogHandle
    }
    throw
}
