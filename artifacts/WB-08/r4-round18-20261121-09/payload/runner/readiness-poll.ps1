# Read-only, pre-create only. Live controls are returned only via the internal reference.
function Test-R18ReadinessIdentity($Actual, $Anchor) {
    $null -ne $Actual -and (Test-P3ProcessId $Actual.mainPid) -and
        $Actual.mainPid -eq $Anchor.mainPid -and $Actual.startedUtc -is [string] -and
        $Actual.startedUtc -ceq $Anchor.startedUtc -and $Actual.exe -is [string] -and
        [string]::Equals($Actual.exe, $Anchor.exe, [StringComparison]::OrdinalIgnoreCase) -and
        $Actual.session -is [int] -and $Actual.session -eq $Anchor.session
}

function Read-R18ReadinessRoot($Anchor, [string]$Install) {
    $exe = Join-Path $Install 'runtime\electron\electron.exe'
    if (![string]::Equals($Anchor.exe, $exe, [StringComparison]::OrdinalIgnoreCase)) { return }
    $process = Get-Process -Id $Anchor.mainPid -ErrorAction Stop
    try {
        $identity = [pscustomobject]@{
            mainPid = $process.Id; startedUtc = $process.StartTime.ToUniversalTime().ToString('o')
            exe = $process.Path; session = $process.SessionId
        }
        if (!(Test-R18ReadinessIdentity $identity $Anchor)) { return }
        $proof = Read-P3ProcessProof ${function:Read-P3ReadinessProcess} $process.Id
        if (!$proof -or $proof.ownerSid -cne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -or
            $proof.session -ne $Anchor.session -or
            ![string]::Equals($proof.exe, $exe, [StringComparison]::OrdinalIgnoreCase) -or
            [Math]::Abs(($proof.startedUtc - $process.StartTime.ToUniversalTime()).Ticks) -gt 9) { return }
        $handle = $process.MainWindowHandle
        if ($handle -eq [IntPtr]::Zero) { return }
        $root = [Windows.Automation.AutomationElement]::FromHandle($handle)
        $current = $root.Current
        if ($current.ProcessId -ne $Anchor.mainPid -or
            $current.NativeWindowHandle -ne $handle.ToInt64() -or
            $current.ClassName -cne 'Chrome_WidgetWin_1') { return }
        [pscustomobject]@{ root = $root; identity = $identity; handle = $handle.ToInt64() }
    } finally { $process.Dispose() }
}

function Read-R18PreCreateControls($Root, $Elements, [int]$MainPid, [string]$CaseLabel, [ref]$Controls) {
    $edit = $null
    $button = $null
    $bounds = $Root.Current.BoundingRectangle
    foreach ($element in $Elements) {
        $current = $element.Current
        if ($current.IsPassword -isnot [bool] -or $current.IsPassword) { return 'BLOCKED' }
        $isEdit = $current.AutomationId -ceq 'case-label'
        $type = $current.ControlType.ProgrammaticName
        $isButton = $current.Name -ceq '创建工作区'
        if (!$isEdit -and !$isButton) { continue }
        $rect = $current.BoundingRectangle
        if ($current.ProcessId -isnot [int] -or $current.ProcessId -ne $MainPid -or
            $current.IsOffscreen -isnot [bool] -or $current.IsOffscreen -or
            $current.IsEnabled -isnot [bool] -or $rect.IsEmpty -or
            $rect.Width -le 0 -or $rect.Height -le 0 -or !$bounds.IntersectsWith($rect)) { return 'BLOCKED' }
        if ($isEdit) {
            if ($edit -or $type -cne 'ControlType.Edit') { return 'BLOCKED' }
            $edit = $element
        }
        if ($isButton) {
            if ($button -or $type -cne 'ControlType.Button') { return 'BLOCKED' }
            $button = $element
        }
    }
    if (!$edit -or !$button) { return 'BLOCKED' }
    foreach ($element in @($edit,$button)) {
        $current = $element.Current
        if ($current.IsPassword -isnot [bool] -or $current.IsPassword -or $current.ProcessId -isnot [int] -or
            $current.ProcessId -ne $MainPid -or $current.IsOffscreen -isnot [bool] -or $current.IsOffscreen) { return 'BLOCKED' }
    }
    $pattern = $null
    if (!$edit.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) { return 'BLOCKED' }
    $value = $pattern.Current
    if ($value.IsReadOnly -isnot [bool] -or $value.IsReadOnly -or $value.Value -isnot [string]) { return 'BLOCKED' }
    $editEnabled = $edit.Current.IsEnabled
    $buttonEnabled = $button.Current.IsEnabled
    if ($editEnabled -isnot [bool] -or $buttonEnabled -isnot [bool]) { return 'BLOCKED' }
    if ($value.Value -cne '' -and $value.Value -cne $CaseLabel) { return 'BLOCKED' }
    if (!$editEnabled -or ($value.Value -ceq $CaseLabel -and !$buttonEnabled)) { return 'WAIT' }
    if ($value.Value -ceq '' -and !$buttonEnabled) {
        $Controls.Value = @{ edit = $pattern; elements = @($edit,$button) }
        return 'READY_TO_FILL'
    }
    if ($value.Value -ceq $CaseLabel -and $buttonEnabled) {
        $Controls.Value = @{ button = $button; elements = @($edit,$button) }
        return 'READY_TO_CREATE'
    }
    'BLOCKED'
}

function Wait-R18InitialReadiness {
    param(
        [Parameter(Mandatory)]$Anchor,
        [Parameter(Mandatory)][string]$Install,
        [Parameter(Mandatory)][string]$CaseLabel,
        [ValidateRange(1, 30000)][int]$BudgetMs = 30000,
        [ValidateRange(1, 1000)][int]$IntervalMs = 120,
        [ref]$Controls,
        [scriptblock]$ReadRoot = ${function:Read-R18ReadinessRoot},
        [scriptblock]$Enumerate = {
            param($Root)
            $Root.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)
        },
        [scriptblock]$ReadTree = {
            param($Root, $Path, $ReadElements)
            Get-P3ReadinessTree -Main $Root -Install $Path -ReadElements $ReadElements
        },
        [scriptblock]$ReadControls = ${function:Read-R18PreCreateControls},
        [scriptblock]$Clock,
        [scriptblock]$Pause = { param($Ms) Start-Sleep -Milliseconds $Ms }
    )
    $ErrorActionPreference = 'Stop'
    $result = [ordered]@{ status = 'BLOCKED'; reason = 'PROVIDER_UNAVAILABLE'; attempts = 0; elapsedMs = 0; tree = $null }
    if ($Controls) { $Controls.Value = $null }
    if (!$Clock) {
        $timer = [Diagnostics.Stopwatch]::StartNew()
        $Clock = { $timer.ElapsedMilliseconds }
    }
    try {
        $begin = & $Clock
        $last = $begin
        $maxAttempts = 1 + [Math]::Ceiling($BudgetMs / $IntervalMs)
        if (!(Test-R18ReadinessIdentity $Anchor $Anchor) -or $Anchor.session -lt 0 -or
            ![string]::Equals($Anchor.exe, (Join-Path $Install 'runtime\electron\electron.exe'), [StringComparison]::OrdinalIgnoreCase)) {
            $result.reason = 'IDENTITY_DRIFT'
            return [pscustomobject]$result
        }
        while ($result.attempts -lt $maxAttempts) {
            $now = & $Clock
            if ($now -lt $last) { $result.reason = 'CLOCK_REGRESSED'; return [pscustomobject]$result }
            $last = $now
            $result.elapsedMs = $now - $begin
            if ($result.elapsedMs -ge $BudgetMs) { break }
            $before = & $ReadRoot $Anchor $Install
            if (!$before.root -or !$before.handle -or !(Test-R18ReadinessIdentity $before.identity $Anchor)) {
                $result.reason = 'IDENTITY_DRIFT'; return [pscustomobject]$result
            }
            $capture = @{ elements = @(); calls = 0 }
            $readElements = {
                param($Root)
                $capture.calls++
                if ($capture.calls -ne 1) { throw 'R18_ENUMERATION_REPEATED' }
                $capture.elements = @(& $Enumerate $Root)
                $capture.elements
            }.GetNewClosure()
            $result.attempts++
            $tree = & $ReadTree $before.root $Install $readElements
            $result.tree = [ordered]@{
                status = $tree.status; reason = $tree.reason; count = $tree.count; ownedChildCount = $tree.ownedChildCount
                caseLabelCount = $tree.caseLabelCount; createButtonCount = $tree.createButtonCount
                busyCount = @($tree.busy).Count; errorCount = @($tree.errors).Count; treeDiagnostics = $tree.treeDiagnostics
            }
            if ($tree.reason -ceq 'PRODUCT_ERROR' -or @($tree.errors).Count -gt 0) {
                $result.reason = 'PRODUCT_ERROR'; return [pscustomobject]$result
            }
            $diag = $tree.treeDiagnostics
            $stale = $tree.status -ceq 'BLOCKED' -and $tree.complete -is [bool] -and !$tree.complete -and
                $diag.complete -is [bool] -and !$diag.complete -and
                $diag.subCondition -ceq 'PROPERTY_READ_FAILED' -and
                $diag.errorType -ceq 'System.Windows.Automation.ElementNotAvailableException' -and
                $diag.hresult -is [int] -and $diag.hresult -eq -2147220991
            if (!$stale) {
                if ($tree.status -cnotin 'OBSERVED','PENDING_INITIAL_STATUS' -or
                    $tree.complete -isnot [bool] -or !$tree.complete -or $capture.calls -ne 1) {
                    $result.reason = 'TREE_BLOCKED'; return [pscustomobject]$result
                }
                if ($tree.mainPid -ne $Anchor.mainPid) { $result.reason = 'IDENTITY_DRIFT'; return [pscustomobject]$result }
                if ($tree.caseLabelCount -gt 1 -or $tree.createButtonCount -gt 1) {
                    $result.reason = 'DUPLICATE_CONTROLS'; return [pscustomobject]$result
                }
            }
            $candidate = $null
            # A stale sample supplies no controls. Recheck the window identity and poll a fresh tree.
            $state = 'WAIT'
            if ($tree.status -ceq 'OBSERVED' -and !@($tree.busy).Count -and
                $tree.caseLabelCount -eq 1 -and $tree.createButtonCount -eq 1) {
                $state = & $ReadControls $before.root $capture.elements $Anchor.mainPid $CaseLabel ([ref]$candidate)
                if ($state -cnotin 'WAIT','READY_TO_FILL','READY_TO_CREATE') {
                    $result.reason = 'PRE_CREATE_CONTROLS_BLOCKED'; return [pscustomobject]$result
                }
            }
            $after = & $ReadRoot $Anchor $Install
            if (!$after.root -or $after.handle -ne $before.handle -or !(Test-R18ReadinessIdentity $after.identity $Anchor)) {
                $result.reason = 'IDENTITY_DRIFT'; return [pscustomobject]$result
            }
            $now = & $Clock
            if ($now -lt $last) { $result.reason = 'CLOCK_REGRESSED'; return [pscustomobject]$result }
            $last = $now
            $result.elapsedMs = $now - $begin
            if ($result.elapsedMs -ge $BudgetMs) { break }
            if ($state -cne 'WAIT') {
                if ($Controls) {
                    $candidate.handle = $after.handle
                    $Controls.Value = $candidate
                }
                $result.status = $state; $result.reason = $null
                return [pscustomobject]$result
            }
            if ($result.attempts -lt $maxAttempts) { $null = & $Pause ([Math]::Min($IntervalMs, $BudgetMs - $result.elapsedMs)) }
        }
        $result.status = 'TIMEOUT'; $result.reason = 'BUDGET_EXHAUSTED'
    } catch { $result.reason = 'PROVIDER_UNAVAILABLE' }
    [pscustomobject]$result
}
