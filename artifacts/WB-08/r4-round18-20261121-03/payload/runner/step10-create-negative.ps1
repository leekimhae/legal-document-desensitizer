. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'negative-lib.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'initial-readiness-p3.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'readiness-poll.ps1'))))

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
function Confirm-R18PreCreateControls($Recorded, [string]$ExpectedStatus) {
    $fresh = Read-R18ReadinessRoot $anchor $Install
    if (!$fresh -or $fresh.handle -ne $Recorded.handle) { throw 'R18_PRE_CREATE_WINDOW_CHANGED' }
    $confirmed = $null
    $state = Read-R18PreCreateControls $fresh.root $Recorded.elements $anchor.mainPid $CaseLabel ([ref]$confirmed)
    if ($state -cne $ExpectedStatus -or $wholePoll.ElapsedMilliseconds -ge $preCreateBudgetMs) { throw 'R18_PRE_CREATE_STATE_CHANGED' }
    $confirmed
}

$wholePoll = [Diagnostics.Stopwatch]::StartNew()
$controls = $null
$initial = Wait-R18InitialReadiness -Anchor $anchor -Install $Install -CaseLabel $CaseLabel -BudgetMs $preCreateBudgetMs -Controls ([ref]$controls)
Save-StepEvidence 'negative-pre-create-first.json' $initial
if ($initial.status -ceq 'READY_TO_FILL') {
    if (!$controls.edit) { throw 'R18_PRE_CREATE_EDIT_REQUIRED' }
    Save-StepEvidence 'negative-fill.intent.json' ([ordered]@{mainPid=$anchor.mainPid;startedUtc=$anchor.startedUtc})
    $target = Confirm-R18PreCreateControls $controls 'READY_TO_FILL'
    $target.edit.SetValue($CaseLabel)
    $remaining = $preCreateBudgetMs - $wholePoll.ElapsedMilliseconds
    if ($remaining -le 0) { throw 'R18_PRE_CREATE_BUDGET_EXHAUSTED' }
    $initial = Wait-R18InitialReadiness -Anchor $anchor -Install $Install -CaseLabel $CaseLabel -BudgetMs $remaining -Controls ([ref]$controls)
    Save-StepEvidence 'negative-pre-create-filled.json' $initial
}
if ($initial.status -cne 'READY_TO_CREATE' -or !$controls.button) {
    throw 'R18_PRE_CREATE_BLOCKED'
}
Save-StepEvidence 'negative-create-intent.json' ([ordered]@{utc=[DateTime]::UtcNow.ToString('o');product=$anchor;caseLabel=$CaseLabel;expectedPublishRoot=$ExpectedRoot})
$target = Confirm-R18PreCreateControls $controls 'READY_TO_CREATE'
Invoke-StepElement $target.button

$null = Wait-StepDialog $FolderTitle
$null = Set-R18NativePath $FolderTitle $PublishParent
$dialog = Get-StepDialog $FolderTitle
$button = Find-R18Element $dialog '.*' '' '1'
if ($button.Current.ControlType.ProgrammaticName -cnotin 'ControlType.Button','ControlType.SplitButton') {
    throw 'PUBLISH_CONFIRM_NOT_A_BUTTON'
}
Save-StepEvidence 'negative-parent-intent.json' ([ordered]@{utc=[DateTime]::UtcNow.ToString('o');selected=$PublishParent})
Invoke-StepElement $button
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
