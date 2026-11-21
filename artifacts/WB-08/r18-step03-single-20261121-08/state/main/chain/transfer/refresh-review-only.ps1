param([string]$ActionId='step03-review-refresh-after-resolve')
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'round-bindings.ps1'))))
$scope=Assert-R18ActiveCase
$proofPath=Join-Path $RunDir 'step03-current-scan-valid.json'
if(![IO.File]::Exists($proofPath)){throw 'CURRENT_SCAN_PROOF_REQUIRED_BEFORE_REFRESH'}
$proof=[IO.File]::ReadAllText($proofPath)|ConvertFrom-Json
$scan=Read-R18ActiveResource scan
Assert-R18CurrentScanProof $proof $scope $scan.sha256
$resolve=Read-R18ActiveResource resolve
$resolveProof = [IO.File]::ReadAllText((Join-Path $RunDir 'step03-resolve-valid.json')) | ConvertFrom-Json
if ($resolveProof.run -cne 'r18-step03-single-20261121-08' -or $resolveProof.status -cne 'CURRENT_RESOLVE_VALID' -or
    $resolveProof.workspaceId -cne $scope.workspaceId -or $resolveProof.scanSha256 -cne $scan.sha256 -or
    $resolveProof.resolveSha256 -cne $resolve.sha256) { throw 'R18_CURRENT_RESOLVE_AUDIT_REQUIRED' }
if($resolve.sha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'CURRENT_RESOLVE_REQUIRED_BEFORE_REFRESH'}
$null=Wait-R18Step03Button $scope '读取本案复核数据' -ReviewPhase AfterGroup
$intent=Invoke-R18Button '^读取本案复核数据$' $ActionId '逐项核对替换建议' -BeforeInvoke {
    param($current)
    Assert-R18CurrentScanProof $proof $current (Read-R18ActiveResource scan).sha256
    if((Read-R18ActiveResource resolve).sha256 -cne $resolve.sha256){throw 'CURRENT_RESOLVE_CHANGED_BEFORE_REFRESH'}
}
if($intent.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){$intent;return}
[ordered]@{status='READ_REVIEW_DATA_REFRESH_SUBMITTED';workspaceId=$scope.workspaceId;intent=$intent;scanContainerSha256=$scan.sha256;resolveContainerSha256=$resolve.sha256;step3Pass=$false;snapshotValidated=$false;requiresSnapshotAudit=$true}
