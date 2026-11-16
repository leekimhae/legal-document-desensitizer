# Generated dependency gate: runs before any UI/helper/business script loads.
$R4DependencyRoot=[IO.Path]::GetFullPath($RunDir).TrimEnd('\')
$R4DependencyCheckerPath=Join-Path $R4DependencyRoot 'verify-dependencies.ps1'
if(![IO.File]::Exists($R4DependencyCheckerPath)){throw 'DEPENDENCY_GATE_CHECKER_MISSING'}
$R4DependencyCheckerBytes=[IO.File]::ReadAllBytes($R4DependencyCheckerPath)
$R4DependencyHasher=[Security.Cryptography.SHA256]::Create()
try{$R4DependencyCheckerSha=([BitConverter]::ToString($R4DependencyHasher.ComputeHash($R4DependencyCheckerBytes))).Replace('-','').ToLowerInvariant()}finally{$R4DependencyHasher.Dispose()}
if($R4DependencyCheckerSha -cne '8f69c7de298d99a7e1e9aaabe5a4df8c7b9eabebada45d853a020bb7a2f68f8e'){throw 'DEPENDENCY_GATE_CHECKER_SHA256_DIFFERS'}
$R4DependencyResult=@(& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($R4DependencyCheckerBytes).TrimStart([char]0xfeff))) -ToolRoot $R4DependencyRoot -ManifestPath (Join-Path $R4DependencyRoot 'manifest.json') -EntryFile 'generate-groups-once.ps1')
if($R4DependencyResult.Count -ne 1 -or $R4DependencyResult[0].status -cne 'DEPENDENCIES_PASS'){throw 'DEPENDENCIES_NOT_PASSED'}
# Original tool follows only after the complete dependency check.
# R12-bound single grouping submission, never a resolve/snapshot PASS assertion.
$phase='dependencies'
try {
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))))
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'round-bindings.ps1'))))
    $phase='generate-preflight'
    $scope=Assert-R12ActiveCase
    $proofPath=Join-Path $RunDir 'step03-current-scan-valid.json'
    if(![IO.File]::Exists($proofPath)){throw 'CURRENT_SCAN_PROOF_REQUIRED'}
    $proof=[IO.File]::ReadAllText($proofPath)|ConvertFrom-Json
    $active=Read-R12ActiveResource scan
    Assert-R12CurrentScanProof $proof $scope $active.sha256
    $preparedPath=Join-Path $RunDir 'step03-group-preparation.json'
    if(![IO.File]::Exists($preparedPath)){throw 'UI_GROUP_PREPARATION_EVIDENCE_REQUIRED'}
    $prepared=[IO.File]::ReadAllText($preparedPath)|ConvertFrom-Json
    if($prepared.phase -cne 'group-preparation' -or $prepared.source -cnotin @('load-review.ps1','prepare-groups-only.ps1') -or $prepared.status -cne 'GROUP_PREPARATION_VIEW_ONLY' -or $prepared.workspaceId -cne $scope.workspaceId -or $prepared.scanContainerSha256 -cne $active.sha256 -or $prepared.step3Pass -isnot [bool] -or $prepared.step3Pass -or $prepared.snapshotValidated -isnot [bool] -or $prepared.snapshotValidated){throw 'UI_GROUP_PREPARATION_BINDING_DIFFERS'}
    if($prepared.source -ceq 'prepare-groups-only.ps1'){
        . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'group-preparation.ps1'))))
        Assert-R12GroupRecoveryPreparation $prepared $scope
    }
    $readIntentPath=Join-Path $RunDir 'step03-review-data-read.intent.json'
    if(![IO.File]::Exists($readIntentPath)){throw 'REVIEW_DATA_READ_INTENT_REQUIRED'}
    $readIntent=[IO.File]::ReadAllText($readIntentPath)|ConvertFrom-Json
    foreach($record in @($prepared.readIntent,$readIntent)){
        if(!$record -or $record.actionId -cne 'step03-review-data-read' -or $record.control -cne '读取本案复核数据' -or $record.workspaceId -cne $scope.workspaceId){throw 'REVIEW_DATA_READ_INTENT_BINDING_DIFFERS'}
    }

    # A present successor requires the existing reader to verify its container.
    # Absence is only a preparation state; it is never evidence of valid resolve.
    $resolveRoot=Join-Path (Join-Path (Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces') $scope.workspaceId) '04_审计与恢复\state-v2\resolve\successors'
    if(Test-Path -LiteralPath $resolveRoot){
        $records=@(Get-ChildItem -LiteralPath $resolveRoot -File -Filter 'next-*.json' -ErrorAction Stop)
        if($records.Count -gt 0){
            $resolve=Read-R12ActiveResource resolve
            [ordered]@{status='EXISTING_RESOLVE_REQUIRES_AUDIT';phase='resolve-observation';source='generate-groups-once.ps1';workspaceId=$scope.workspaceId;resolveSha256=$resolve.sha256;submitted=$false;step3Pass=$false;snapshotValidated=$false;requiresResolveAudit=$true}
            return
        }
    }
    if([IO.File]::Exists((Join-Path $RunDir 'step03-initial-groups.intent.json'))){throw 'GROUPS_ALREADY_SUBMITTED_OBSERVE_ONLY'}
    $view=Get-R12View
    $evidence=Save-R12GuardEvidence 'step03-before-groups' @{workspaceId=$scope.workspaceId;preparedEvidence=$preparedPath;activeScanSha256=$active.sha256;view=$view;allOriginalDiagnostics=$view.errors}
    Assert-R12ViewScope $view $scope
    if(@($view.rows|Where-Object {$_.name -ceq '跨文件分组与冲突'}).Count){throw 'GROUP_UI_WITHOUT_ACTIVE_RESOLVE_REQUIRES_AUDIT'}
    if(@($view.rows|Where-Object {$_.type -ceq 'Text' -and $_.name -ceq '识别已有结果，尚无可读取的分组回执。'}).Count -eq 0){throw 'EXACT_GROUP_PREPARATION_STATE_REQUIRED'}
    $phase='generate-invoke'
    $intent=Invoke-R12Button '^生成初始跨文件分组$' 'step03-initial-groups' '逐项核对替换建议' -BeforeInvoke {
        param($current)
        Assert-R12CurrentScanProof $proof $current (Read-R12ActiveResource scan).sha256
        if($prepared.source -ceq 'prepare-groups-only.ps1'){Assert-R12GroupRecoveryPreparation $prepared $current}
    }
    if($intent.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){$intent;return}
    [ordered]@{status='SUBMITTED_REQUIRES_RESOLVE_AUDIT';phase='group-submitted';source='generate-groups-once.ps1';workspaceId=$scope.workspaceId;intent=$intent;evidence=$evidence;rawDiagnostics=$view.errors;submitted=$true;step3Pass=$false;snapshotValidated=$false;requiresResolveAudit=$true}
} catch {
    throw ('R4_TOOL_FLOW_ERROR phase='+$phase+' source=generate-groups-once.ps1 cause='+$_.Exception.Message)
}
