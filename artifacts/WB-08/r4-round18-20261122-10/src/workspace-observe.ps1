function Assert-R18WorkspaceProduct($Anchor,[long]$Handle,$Session,[string]$OwnerSid,[string]$Install,$Progress) {
    $Progress.phase='workspace-process'
    if (!$Session.active -or !$Session.pin) { throw 'R18_WORKSPACE_PROCESS_UNAVAILABLE' }
    $pin=$Session.pin
    $exit=$pin.ExitProof()
    if (!$exit.Checked -or $exit.Exited) { throw 'R18_WORKSPACE_PROCESS_UNAVAILABLE' }
    $process=Read-P3ReadinessProcess $Anchor.mainPid
    if (!$process) { throw 'R18_WORKSPACE_PROCESS_UNAVAILABLE' }

    $Progress.phase='workspace-identity'
    $exe=Join-Path $Install 'runtime\electron\electron.exe'
    if (!$pin.IdentityVerified -or $pin.Pid -ne $Anchor.mainPid -or $pin.StartedUtc -cne $Anchor.startedUtc -or
        $process.pid -ne $Anchor.mainPid -or $process.session -ne $Anchor.session -or $process.ownerSid -cne $OwnerSid -or
        $process.exe -ine $exe -or $Anchor.exe -ine $exe -or
        [Math]::Abs(($pin.BirthUtc() - $process.startedUtc).Ticks) -gt 9 -or $Handle -ne $Session.anchor.handle) {
        throw 'R18_WORKSPACE_IDENTITY_DRIFT'
    }
    if (![R18Ui.Native]::IsBoundProductWindow($Anchor.mainPid,[intptr]$Handle)) { throw 'R18_WORKSPACE_IDENTITY_DRIFT' }
}

function Select-R18WorkspaceId($Elements,[int]$MainPid,$Progress) {
    if ($Elements.Count -gt 1800) { throw 'R18_WORKSPACE_TREE_LIMIT' }
    $ids=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    foreach ($element in $Elements) {
        $current=$element.Current
        if ($current.ProcessId -ne $MainPid -or $current.IsPassword) { continue }
        $name=$current.Name
        if ($name -cmatch '[（(][A-Z][A-Z0-9_]{2,}[）)]|已阻止继续处理') {
            $Progress.phase='workspace-product-error'
            throw 'R18_WORKSPACE_PRODUCT_ERROR'
        }
        if ($name -cmatch '^工作区编号[：:]\s*([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$') {
            $null=$ids.Add($Matches[1])
        }
    }
    if ($ids.Count -gt 1) { throw 'R18_WORKSPACE_TREE_AMBIGUOUS' }
    foreach ($id in $ids) { $id }
}

function Read-R18WorkspaceTree([int]$MainPid,[long]$Handle,$Progress) {
    $root=[Windows.Automation.AutomationElement]::FromHandle([intptr]$Handle)
    if (!$root) { return }
    $current=$root.Current
    if ($current.ProcessId -ne $MainPid -or $current.NativeWindowHandle -ne $Handle -or
        $current.ClassName -cne 'Chrome_WidgetWin_1') {
        $Progress.phase='workspace-identity'
        throw 'R18_WORKSPACE_IDENTITY_DRIFT'
    }
    $elements=$root.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)
    Select-R18WorkspaceId $elements $MainPid $Progress
}

function Read-R18WorkspaceManifest([string]$Id,[string]$CaseLabel,[string]$ExpectedRoot,[string]$StartedUtc,$ExistingCases,$Progress) {
    if ($Id -cnotmatch '^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$') { throw 'R18_WORKSPACE_MANIFEST_BINDING' }
    $root=Join-Path (Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces') $Id
    if ($root -in $ExistingCases) {
        $Progress.phase='workspace-predated'
        throw 'R18_WORKSPACE_PREDATED'
    }
    $cfg=Join-Path $root '00_任务配置'
    $pointer=Join-Path $cfg 'current.json'
    $null=Assert-P3Plain $pointer
    $ptr=Read-StepJson $pointer
    if ($ptr.workspaceId -cne $Id -or ($ptr.revision -isnot [int] -and $ptr.revision -isnot [long]) -or
        $ptr.revision -lt 1 -or $ptr.revision -gt [int]::MaxValue -or $ptr.manifestSha256 -cnotmatch '^[a-f0-9]{64}$') {
        throw 'R18_WORKSPACE_MANIFEST_BINDING'
    }
    $path=Join-Path $cfg ('versions\{0:D8}.json' -f $ptr.revision)
    $null=Assert-P3Plain $path
    $bytes=[IO.File]::ReadAllBytes($path)
    if ((Get-P3Sha $bytes) -cne $ptr.manifestSha256) { throw 'R18_WORKSPACE_MANIFEST_BINDING' }
    $manifest=[Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json
    if ($manifest.workspaceId -cne $Id -or $manifest.revision -cne $ptr.revision -or
        $manifest.caseLabel -cne $CaseLabel -or $manifest.publishRoot -ine $ExpectedRoot) {
        throw 'R18_WORKSPACE_MANIFEST_BINDING'
    }
    if ([DateTimeOffset]::Parse($manifest.createdAt) -lt [DateTimeOffset]::Parse($StartedUtc)) {
        $Progress.phase='workspace-predated'
        throw 'R18_WORKSPACE_PREDATED'
    }
    [ordered]@{workspaceId=$Id;caseLabel=$manifest.caseLabel;createdAt=$manifest.createdAt;caseRoot=$root;
        publishRoot=$manifest.publishRoot;manifestPath=$path;manifestSha256=$ptr.manifestSha256}
}

function Wait-R18NewWorkspace($Progress,[scriptblock]$VerifyProduct,[scriptblock]$ReadTree,[scriptblock]$ReadManifest,
    [ValidateRange(1,28000)][int]$BudgetMs=28000,[scriptblock]$Clock,
    [scriptblock]$Pause={param($Ms) Start-Sleep -Milliseconds $Ms}) {
    if (!$Clock) {
        $watch=[Diagnostics.Stopwatch]::StartNew()
        $Clock={$watch.ElapsedMilliseconds}
    }
    while ((& $Clock) -lt $BudgetMs) {
        & $VerifyProduct $Progress
        if ((& $Clock) -ge $BudgetMs) { break }
        $Progress.phase='workspace-tree'
        $id=$null
        try { $id=& $ReadTree $Progress }
        catch {
            $exception=$_.Exception
            for ($depth=0; $depth -lt 16 -and $exception; $depth++) {
                if ($exception -is [Windows.Automation.ElementNotAvailableException]) { break }
                $exception=$exception.InnerException
            }
            if ($Progress.phase -cne 'workspace-tree' -or $exception -isnot [Windows.Automation.ElementNotAvailableException]) {
                throw
            }
        }
        $remaining=$BudgetMs-(& $Clock)
        if ($remaining -le 0) { break }
        if ($id) {
            $Progress.phase='workspace-manifest'
            $case=& $ReadManifest $id $Progress
            if (!$case) { throw 'R18_WORKSPACE_MANIFEST_BINDING' }
            if ((& $Clock) -ge $BudgetMs) { break }
            & $VerifyProduct $Progress
            if ((& $Clock) -lt $BudgetMs) { return $case }
            break
        }
        $null=& $Pause ([Math]::Min(240,$remaining))
    }
    $Progress.phase='workspace-timeout'
    throw 'R18_WORKSPACE_OBSERVE_TIMEOUT'
}
