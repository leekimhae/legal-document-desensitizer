param([Parameter(Mandatory)][string]$Root, [Parameter(Mandatory)][string]$ConfigSha)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$configPath = Join-Path $Root 'runner-config.json'
if ($ConfigSha -cnotmatch '^[a-f0-9]{64}$' -or
    (Get-FileHash -LiteralPath $configPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $ConfigSha) { throw 'R18_RUNNER_CONFIG_SHA' }
$config = [IO.File]::ReadAllText($configPath,[Text.Encoding]::UTF8) | ConvertFrom-Json
$expectedRoot = 'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\r18-step03-single-20261121-08'
if ($Root -cne $expectedRoot -or $config.guestRoot -cne $Root -or $config.run -cne 'r18-step03-single-20261121-08' -or
    $config.maxStarts -ne 1 -or $config.preCreateBudgetMs -ne 30000 -or $config.ocrAllowed -ne $false -or
    $config.fullR4Allowed -ne $false -or $config.protection.additionalRoots.Count -ne 83 -or
    $config.install -cne 'C:\PaddleCandidate-08\CaseRedactor-Paddle' -or $config.protectedAbsentRoots.Count -ne 1) { throw 'R18_RUNNER_SCOPE' }
$cursor=Get-Item -LiteralPath $Root -Force -ErrorAction Stop
while ($cursor) {
    if ($cursor.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'R18_RUNNER_REPARSE' }
    $cursor=$cursor.Parent
}
foreach ($row in $config.initialFiles) {
    if ($row.name -cnotmatch '^[a-z0-9][a-z0-9.-]+$') { throw 'R18_INITIAL_FILE_NAME' }
    $file = Join-Path $Root $row.name
    $item = Get-Item -LiteralPath $file -Force -ErrorAction Stop
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $item.Length -ne $row.bytes -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $row.sha256) { throw 'R18_INITIAL_FILE_PIN' }
}
$source = Join-Path $Root 'context-source.ps1'
$tokens=$null; $errors=$null
$tree = [Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($source,[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)
if ($errors.Count) { throw 'R18_CONTEXT_PARSE' }
$functions = @(
    'Get-P3Sha','Assert-P3Plain','Get-P3FilePin','Read-P3Json','Write-P3NewJson','Get-P3Context','Assert-P3OrdinaryContext',
    'Get-P3OfflineNetwork','Initialize-P3DirectoryId','Normalize-P3DirectoryId','Get-P3DirectoryPin','Get-P3TreePins',
    'Assert-P3FilePins','Get-P3Protection','Get-P3CandidateSnapshot','Assert-P3CandidateSnapshot','Get-P3FlatEvidencePaths',
    'Assert-P3FlatEvidencePins','Get-P3LiveGui','Close-P3Gui'
)
foreach ($name in $functions) {
    $definition=@($tree.FindAll({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq $name},$true))
    if ($definition.Count -ne 1) { throw 'R18_CONTEXT_FUNCTION' }
    . ([scriptblock]::Create($definition[0].Extent.Text))
}
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $Root 'initial-readiness-p3.ps1'),[Text.Encoding]::UTF8)))
$mailbox=Join-Path $Root 'mailbox'
$null=Assert-P3Plain $mailbox

function Write-R18Receipt([string]$File,$Value) {
    Write-P3NewJson ($File+'.partial') $Value
    [IO.File]::Move($File+'.partial',$File)
}
function Get-R18StepFault($Record,[string]$Stage) {
    $stages=@('CONTEXT','PROTECTION_BEFORE','REQUEST','admission','start','create','import','verifyImport','parse','observeParse',
        'exportSettled','categories','detect','recognize','capture','review','group','resolve','snapshot')
    if ($Stage -cnotin $stages) { $Stage='UNKNOWN' }
    $phase='UNKNOWN'
    $knownCodes=@('R18_REVIEW_VIEW_SCHEMA','R18_REVIEW_DIAGNOSTIC_SCOPE','R18_REVIEW_PRODUCT_ERROR','R18_REVIEW_PANEL_NOT_UNIQUE',
        'R18_REVIEW_GROUP_BINDING','R18_GROUP_PREPARATION_NOT_READY','R18_STEP03_BUTTON_WAIT_TIMEOUT','R18_STEP03_BUTTON_NOT_UNIQUE',
        'R18_FLOW_ERROR_WORKSPACE_BINDING','R18_GROUP_RESOLVE_ALREADY_PRESENT_REQUIRES_AUDIT',
        'R18_CURRENT_RESOLVE_AUDIT_REQUIRED','R18_REQUEST_TIMEOUT','R18_STEP_RESULT_BLOCKED',
        'R18_WRAPPER_PIN','R18_PRIOR_ABSENCE_CHANGED','R18_EVIDENCE_PATH','R18_IDLE_AND_FRESH_SCOPE_REQUIRED',
        'R18_OFFLINE_PROOF_REQUIRED','R18_REQUEST_BINDING','R18_FINISH_BINDING','R18_STEP_ORDER','R18_PHASE_MANIFEST_BINDING',
        'R18_RESULT_SCHEMA','R18_PRODUCT_BINDING','R18_START_IDENTITY','R18_PARSE_OBSERVATION_BLOCKED','R18_COMMAND_BUDGET_EXHAUSTED')
    $knownTypes=@('System.Management.Automation.RuntimeException','System.Management.Automation.MethodInvocationException',
        'System.Management.Automation.CommandNotFoundException','System.Management.Automation.PropertyNotFoundException',
        'System.Management.Automation.ItemNotFoundException','System.Windows.Automation.ElementNotAvailableException',
        'System.Windows.Automation.ElementNotEnabledException','System.Runtime.InteropServices.COMException',
        'System.IO.IOException','System.IO.FileNotFoundException','System.IO.DirectoryNotFoundException',
        'System.UnauthorizedAccessException','System.InvalidOperationException','System.TimeoutException','System.ArgumentException')
    $code='R18_UNCLASSIFIED_EXCEPTION'
    $exception=$Record.Exception
    for ($depth=0;$null -ne $exception -and $depth -lt 16;$depth++) {
        if ($exception.Data['R18Phase'] -cin @('dependencies','before03','enter03','read-review-data','group-preparation',
            'generate-preflight','generate-invoke')) { $phase=$exception.Data['R18Phase'] }
        if ($exception.Message -cin $knownCodes) { $code=$exception.Message }
        $type=$exception.GetType().FullName
        $hresult=[int]$exception.HResult
        if ($null -eq $exception.InnerException) { break }
        $exception=$exception.InnerException
    }
    if ($type -cnotin $knownTypes) { $type='Other' }
    if ($code -ceq 'R18_UNCLASSIFIED_EXCEPTION') {
        $code=switch -CaseSensitive ($type) {
            'System.Windows.Automation.ElementNotAvailableException' {'R18_UIA_ELEMENT_UNAVAILABLE'}
            'System.Windows.Automation.ElementNotEnabledException' {'R18_UIA_ELEMENT_DISABLED'}
            'System.Runtime.InteropServices.COMException' {'R18_UIA_COM_ERROR'}
            'System.IO.IOException' {'R18_STEP_IO_ERROR'}
            'System.IO.FileNotFoundException' {'R18_STEP_INPUT_MISSING'}
            'System.IO.DirectoryNotFoundException' {'R18_STEP_INPUT_MISSING'}
            'System.UnauthorizedAccessException' {'R18_STEP_ACCESS_REFUSED'}
            'System.TimeoutException' {'R18_STEP_TIMEOUT'}
            'System.Management.Automation.CommandNotFoundException' {'R18_STEP_DEPENDENCY_MISSING'}
            default {'R18_UNCLASSIFIED_EXCEPTION'}
        }
    }
    [ordered]@{stage=$Stage;phase=$phase;code=$code;exceptionType=$type;hresult=$hresult}
}
function Get-R18Protection {
    foreach ($absent in $config.protectedAbsentRoots) {
        if (Test-Path -LiteralPath $absent) { throw 'R18_PRIOR_ABSENCE_CHANGED' }
    }
    Get-P3Protection $config
}
function Test-R18ParseObservation($Report,[string]$State) {
    $Report.page02 -is [bool] -and $Report.page02 -and $Report.specialStatus -ceq $State -and
        $Report.errors -is [array] -and $Report.errors.Count -eq 0
}
function Test-R18PollPending([string]$Id,$Report) {
    if ($Id -ceq 'observeParse') { return (Test-R18ParseObservation $Report 'PENDING') }
    if ($Report.errors.Count -or $Report.view.errors.Count) { return $false }
    switch -CaseSensitive ($Id) {
        'verifyImport' { return ($Report.status -ceq 'UNKNOWN') }
        'recognize' { return ($Report.status -ceq 'PENDING') }
        'resolve' { return ($Report.status -ceq 'RESOLVE_PENDING') }
        default { return $false }
    }
}
function Invoke-R18Entry($Target,[string]$Entry,[string]$ManifestSha) {
    $wrapper=Join-Path $Target 'invoke-checked-step03.ps1'
    if ((Get-P3FilePin $wrapper).sha256 -cne $config.wrapperSha256) { throw 'R18_WRAPPER_PIN' }
    & ([scriptblock]::Create([IO.File]::ReadAllText($wrapper,[Text.Encoding]::UTF8))) -ToolRoot $Target -ManifestPath (Join-Path $Target 'manifest.json') -ManifestSha256 $ManifestSha -EntryFile $Entry -RunDir $Target -Install $config.install
}
function Get-R18ReturnPin([string]$File,[string]$Base,[string]$Pattern) {
    if ([IO.Path]::GetDirectoryName($File) -cne $Base -or [IO.Path]::GetFileName($File) -cnotmatch $Pattern) { throw 'R18_EVIDENCE_PATH' }
    Get-P3FilePin $File
}

$null=Assert-P3Plain (Join-Path $Root 'task-dispatch.claim')
Write-R18Receipt (Join-Path $Root 'runner-entry.claim.json') @{run=$config.run;configSha=$ConfigSha;maxStarts=1}
$pin = $null
$anchor = $null
$before = $null
$protectionUnchanged = $false
$networkUnchanged = $false
$finished=$false
$fault=$null
$stage='CONTEXT'
$index=0
$pendingResponse=$null
$position=0
$close=[ordered]@{status='UNKNOWN';forceUsed=$false;closeCalls=0;normalCloseRequested=$false;remainingChecked=$false;remaining=@();exitProof=$null;error=$null}
$clock=[Diagnostics.Stopwatch]::StartNew()
try {
    $context=Get-P3Context
    Assert-P3OrdinaryContext $context
    $owner=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $networkBefore=@(Get-P3OfflineNetwork)
    $idle=Get-P3CandidateSnapshot $config.install
    Assert-P3CandidateSnapshot $idle
    if ($idle.remaining.Count -or (Test-Path -LiteralPath $config.outputRoot)) { throw 'R18_IDLE_AND_FRESH_SCOPE_REQUIRED' }
    $networkProof=Read-P3Json (Join-Path $Root 'offline-proof.json')
    if ($networkProof.run -cne $config.run -or $networkProof.status -cne 'R18_OFFLINE_CONTEXT_PASS' -or
        $networkProof.productStarts -ne 0 -or $networkProof.uiaSamples -ne 0 -or $networkProof.networkChanged -ne $false -or
        @($networkProof.flatEvidenceFiles).Count -ne $config.protection.flatEvidenceFiles.Count) {
        throw 'R18_OFFLINE_PROOF_REQUIRED'
    }
    for ($i=0; $i -lt $config.protection.flatEvidenceFiles.Count; $i++) {
        $expected=$config.protection.flatEvidenceFiles[$i]
        $observed=$networkProof.flatEvidenceFiles[$i]
        if ($observed.path -cne $expected.path -or $observed.bytes -ne $expected.bytes -or $observed.sha256 -cne $expected.sha256) {
            throw 'R18_OFFLINE_PROOF_REQUIRED'
        }
    }
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
    Add-Type -Path @((Join-Path $Root 'query-pin.cs'),(Join-Path $Root 'window-metadata.cs'))
    $windowApi=[Wb08.P2Recorder.NativeWindowMetadataApi]::new()
    $queryApi=[Wb08.P2Recorder.NativeQueryApi]::new()
    $stage='PROTECTION_BEFORE'
    $before=Get-R18Protection
    Write-R18Receipt (Join-Path $Root 'before.json') @{run=$config.run;network=$networkBefore;protection=$before}
    Write-R18Receipt (Join-Path $mailbox 'ready.json') @{run=$config.run;configSha=$ConfigSha;productStarts=0}
    $chainSha=$null
    while ($index -lt 300) {
        $stage='REQUEST'
        $index++
        $token='{0:d4}' -f $index
        $requestPath=Join-Path $mailbox ('request-'+$token+'.json')
        $wait=[Diagnostics.Stopwatch]::StartNew()
        while (!(Test-Path -LiteralPath $requestPath -PathType Leaf)) {
            if ($wait.Elapsed.TotalSeconds -ge 240 -or $clock.Elapsed.TotalMinutes -ge 20) { throw 'R18_REQUEST_TIMEOUT' }
            Start-Sleep -Milliseconds 150
        }
        $request=Read-P3Json $requestPath
        if ($request.run -cne $config.run -or $request.index -ne $index -or $request.configSha -cne $ConfigSha -or
            $clock.Elapsed.TotalMinutes -ge 20) { throw 'R18_REQUEST_BINDING' }
        if ($position -eq $config.sequence.Count) {
            if ($request.id -cne 'finish' -or $request.phase -cne 'chain') { throw 'R18_FINISH_BINDING' }
            $finished=$true
            break
        }
        $step=$config.sequence[$position]
        if ($request.phase -cne $step.phase -or $request.id -cne $step.id) { throw 'R18_STEP_ORDER' }
        $stage=$step.id
        $pendingResponse=Join-Path $mailbox ('response-'+$token+'.json')
        $null=Get-P3OfflineNetwork
        $entryRoot=$Root
        $manifestSha=$config.basicManifestSha256
        if ($step.phase -ceq 'chain') {
            $entryRoot=Join-Path $Root 'step03-tools'
            if ($step.id -ceq 'exportSettled') { $chainSha=$request.manifestSha256 }
            $manifestSha=$chainSha
        }
        if ($manifestSha -cnotmatch '^[a-f0-9]{64}$' -or $request.manifestSha256 -cne $manifestSha) { throw 'R18_PHASE_MANIFEST_BINDING' }
        if ($step.id -ceq 'start') {
            $startTime=[DateTime]::UtcNow
            $claim=Join-Path $Root 'product-start.claim.json'
            Write-R18Receipt $claim @{run=$config.run;maxStarts=1}
        }
        $result=@(Invoke-R18Entry $entryRoot $step.entry $manifestSha)
        if ($result.Count -ne 1) { throw 'R18_RESULT_SCHEMA' }
        $report=$result[0]
        if ($step.id -ceq 'start') {
            $product=Read-P3Json (Join-Path $Root 'product-bound.json')
            if ($product.mainPid -ne $report.product.mainPid -or $product.startedUtc -cne $report.product.startedUtc -or
                $product.session -ne $config.session -or $product.identity -cne $config.account) { throw 'R18_PRODUCT_BINDING' }
            $pin=[Wb08.P2Recorder.QueryPin]::Acquire($queryApi,[int]$product.mainPid)
            if ($pin.StartedUtc -cne $product.startedUtc -or $pin.BirthUtc() -lt $startTime) { throw 'R18_START_IDENTITY' }
            $window=[Wb08.P2Recorder.WindowMetadataReader]::Read($windowApi,$pin.Pid)
            $null=Get-P3LiveGui $config $pin $window.Handle $owner $windowApi
            $anchor=[ordered]@{mainPid=$pin.Pid;startedUtc=$pin.StartedUtc;handle=$window.Handle;windowClass='Chrome_WidgetWin_1';session=1;account=$config.account}
            Write-R18Receipt (Join-Path $Root 'anchor.json') $anchor
        }
        $files=@()
        $parsed=$step.id -ceq 'observeParse' -and (Test-R18ParseObservation $report 'TXT_PARSE_PASS_NO_OCR')
        if ($parsed) {
            $files=@(foreach ($name in 'product-bound.json','product-launch.intent.json','step01-materials.json','parse-proof.json') { Get-P3FilePin (Join-Path $Root $name) })
        }
        if ($step.id -cin 'exportSettled','capture') {
            $pattern=if($step.id -ceq 'capture'){'^review-capture-\d{8}T\d{13}Z\.json$'}else{'^step02-settled-\d{8}T\d{13}Z\.json$'}
            $files=@(Get-R18ReturnPin $report.path $entryRoot $pattern)
        }
        $pending=Test-R18PollPending $step.id $report
        if (!$pending) { $position++ }
        if ($step.id -ceq 'observeParse' -and !$pending -and !$parsed) { throw 'R18_PARSE_OBSERVATION_BLOCKED' }
        if ($report.status -cin 'FAIL','BLOCKED','PRODUCT_ERROR','SUBMISSION_UNKNOWN') { throw 'R18_STEP_RESULT_BLOCKED' }
        Write-R18Receipt $pendingResponse @{run=$config.run;index=$index;phase=$step.phase;id=$step.id;report=$report;files=$files}
        $pendingResponse=$null
    }
    if (!$finished) { throw 'R18_COMMAND_BUDGET_EXHAUSTED' }
} catch {
    $fault=Get-R18StepFault $_ $stage
    if ($pendingResponse -and ![IO.File]::Exists($pendingResponse)) {
        # The terminal receipt releases the host waiter. The result below remains authoritative if the mailbox fails.
        try {
            Write-R18Receipt $pendingResponse @{run=$config.run;index=$index;phase=$step.phase;id=$step.id;
                report=@{status='BLOCKED';fault=$fault};files=@()}
        } catch { }
    }
} finally {
    $startClaimed=Test-Path -LiteralPath (Join-Path $Root 'product-start.claim.json')
    if (!$startClaimed) { $close.status='NOT_STARTED' }
    elseif ($anchor -and $pin) {
        try { Close-P3Gui $config $anchor $pin $owner $windowApi $close }
        catch { $close.error='R18_NORMAL_CLOSE_UNPROVEN' }
    } else { $close.error='R18_CLOSE_ANCHOR_REQUIRED' }
    if ($pin) { try { $pin.Dispose() } catch { $close.status='UNKNOWN'; $close.error='R18_PIN_RELEASE_FAILED' } }
    if ($before) {
        try {
            $after=Get-R18Protection
            $protectionUnchanged=($before|ConvertTo-Json -Depth 64 -Compress) -ceq ($after|ConvertTo-Json -Depth 64 -Compress)
            $networkAfter=@(Get-P3OfflineNetwork)
            $networkUnchanged=($networkBefore|ConvertTo-Json -Compress) -ceq ($networkAfter|ConvertTo-Json -Compress)
            Write-R18Receipt (Join-Path $Root 'after.json') @{run=$config.run;protection=$after;network=$networkAfter;protectionUnchanged=$protectionUnchanged;networkUnchanged=$networkUnchanged}
        } catch { $protectionUnchanged=$false }
    }
    Write-R18Receipt (Join-Path $Root 'close-proof.json') $close
    $status=if($finished -and !$fault -and $close.status -ceq 'CLOSED' -and $protectionUnchanged -and $networkUnchanged){'PASS'}else{'FAIL'}
    Write-R18Receipt (Join-Path $Root 'result.json') @{
        run=$config.run;status=$status;chainFinished=$finished;fault=$fault;starts=$(if($startClaimed){1}else{0})
        fullR4Allowed=$false;ocrAllowed=$false;protectionUnchanged=$protectionUnchanged;networkUnchanged=$networkUnchanged;anchor=$anchor;close=$close
        beforePresent=(Test-Path -LiteralPath (Join-Path $Root 'before.json'))
        afterPresent=(Test-Path -LiteralPath (Join-Path $Root 'after.json'))
    }
}
