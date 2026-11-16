# R17-bound preparation only. Entering 03 also mounts the product's automatic
# snapshot reader; keep its diagnostics without claiming a usable snapshot.
$phase='dependencies'
try {
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))))
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'round-bindings.ps1'))))

    $phase='before03'
    $scope=Assert-R17ActiveCase
    $proofPath=Join-Path $RunDir 'step03-current-scan-valid.json'
    if(![IO.File]::Exists($proofPath)){throw 'CURRENT_SCAN_PROOF_REQUIRED_BEFORE03'}
    $proof=[IO.File]::ReadAllText($proofPath)|ConvertFrom-Json
    $active=Read-R17ActiveResource scan
    Assert-R17CurrentScanProof $proof $scope $active.sha256
    $preparedPath=Join-Path $RunDir 'step03-group-preparation.json'
    if([IO.File]::Exists($preparedPath) -or [IO.File]::Exists((Join-Path $RunDir 'step03-review-data-read.intent.json'))){throw 'PREPARATION_ALREADY_ATTEMPTED_OBSERVE_ONLY'}
    $beforeEvidence=Save-R17GuardEvidence 'step03-before03' @{workspaceId=$scope.workspaceId;proofPath=$proofPath;proof=$proof;activeScanSha256=$active.sha256}

    $phase='enter03'
    $navigation=Invoke-R17Page '复核结果'
    if($navigation.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){$navigation;return}
    $phase='read-review-data'
    $readView=Get-R17ViewUntil {param($v) @($v.rows|Where-Object {$_.type -ceq 'Button' -and $_.name -ceq '读取本案复核数据'}).Count -gt 0}
    $readEvidence=Save-R17GuardEvidence 'step03-before-review-data-read' @{workspaceId=$scope.workspaceId;view=$readView;allOriginalDiagnostics=$readView.errors}
    $intent=Invoke-R17Button '^读取本案复核数据$' 'step03-review-data-read' '逐项核对替换建议'
    if($intent.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){$intent;return}

    $phase='group-preparation'
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'group-preparation.ps1'))))
    $context=[pscustomobject]@{navigation=$navigation;readView=$readView;beforeEvidence=$beforeEvidence;readEvidence=$readEvidence}
    Complete-R17GroupPreparation -PreparationSource 'load-review.ps1' -ReadSubmission $intent -ReadContext $context
} catch {
    throw ('R4_TOOL_FLOW_ERROR phase='+$phase+' source=load-review.ps1 cause='+$_.Exception.Message)
}
