# R18-bound single grouping submission, never a resolve/snapshot PASS assertion.
$phase='dependencies'
try {
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))))
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'round-bindings.ps1'))))
    $phase='generate-preflight'
    $scope=Assert-R18ActiveCase
    $proofPath=Join-Path $RunDir 'step03-current-scan-valid.json'
    if(![IO.File]::Exists($proofPath)){throw 'CURRENT_SCAN_PROOF_REQUIRED'}
    $proof=[IO.File]::ReadAllText($proofPath)|ConvertFrom-Json
    $active=Read-R18ActiveResource scan
    Assert-R18CurrentScanProof $proof $scope $active.sha256
    $preparedPath=Join-Path $RunDir 'step03-group-preparation.json'
    if(![IO.File]::Exists($preparedPath)){throw 'UI_GROUP_PREPARATION_EVIDENCE_REQUIRED'}
    $prepared=[IO.File]::ReadAllText($preparedPath)|ConvertFrom-Json
    if($prepared.phase -cne 'group-preparation' -or $prepared.source -cnotin @('load-review.ps1','prepare-groups-only.ps1') -or $prepared.status -cne 'GROUP_PREPARATION_VIEW_ONLY' -or $prepared.workspaceId -cne $scope.workspaceId -or $prepared.scanContainerSha256 -cne $active.sha256 -or $prepared.step3Pass -isnot [bool] -or $prepared.step3Pass -or $prepared.snapshotValidated -isnot [bool] -or $prepared.snapshotValidated){throw 'UI_GROUP_PREPARATION_BINDING_DIFFERS'}
    if($prepared.source -ceq 'prepare-groups-only.ps1'){
        . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'group-preparation.ps1'))))
        Assert-R18GroupRecoveryPreparation $prepared $scope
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
            $resolve=Read-R18ActiveResource resolve
            [ordered]@{status='EXISTING_RESOLVE_REQUIRES_AUDIT';phase='resolve-observation';source='generate-groups-once.ps1';workspaceId=$scope.workspaceId;resolveSha256=$resolve.sha256;submitted=$false;step3Pass=$false;snapshotValidated=$false;requiresResolveAudit=$true}
            return
        }
    }
    if([IO.File]::Exists((Join-Path $RunDir 'step03-initial-groups.intent.json'))){throw 'GROUPS_ALREADY_SUBMITTED_OBSERVE_ONLY'}
    $livePreparation=Wait-R18GroupPreparationView $scope
    if (!$livePreparation.ready) { throw 'R18_GROUP_PREPARATION_NOT_READY' }
    $view=$livePreparation.view
    $evidence=Save-R18GuardEvidence 'step03-before-groups' @{workspaceId=$scope.workspaceId;preparedEvidence=$preparedPath;activeScanSha256=$active.sha256;view=$view;allOriginalDiagnostics=$view.errors}
    Assert-R18ViewScope $view $scope
    if(@($view.rows|Where-Object {$_.name -ceq '跨文件分组与冲突'}).Count){throw 'GROUP_UI_WITHOUT_ACTIVE_RESOLVE_REQUIRES_AUDIT'}
    if(@($view.rows|Where-Object {$_.type -ceq 'Text' -and $_.name -ceq '识别已有结果，尚无可读取的分组回执。'}).Count -eq 0){throw 'EXACT_GROUP_PREPARATION_STATE_REQUIRED'}
    $phase='generate-invoke'
    $intent=Invoke-R18Button '^生成初始跨文件分组$' 'step03-initial-groups' '逐项核对替换建议' -BeforeInvoke {
        param($current)
        Assert-R18CurrentScanProof $proof $current (Read-R18ActiveResource scan).sha256
        if($prepared.source -ceq 'prepare-groups-only.ps1'){Assert-R18GroupRecoveryPreparation $prepared $current}
    }
    if($intent.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){$intent;return}
    [ordered]@{status='SUBMITTED_REQUIRES_RESOLVE_AUDIT';phase='group-submitted';source='generate-groups-once.ps1';workspaceId=$scope.workspaceId;intent=$intent;evidence=$evidence;rawDiagnostics=$view.errors;submitted=$true;step3Pass=$false;snapshotValidated=$false;requiresResolveAudit=$true}
} catch {
    $_.Exception.Data['R18Phase']=$phase;throw
}
