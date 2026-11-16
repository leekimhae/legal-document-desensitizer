param([string]$ActionId='step03-review-refresh-after-resolve')
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'round-bindings.ps1'))))
$scope=Assert-R17ActiveCase
$proofPath=Join-Path $RunDir 'step03-current-scan-valid.json'
if(![IO.File]::Exists($proofPath)){throw 'CURRENT_SCAN_PROOF_REQUIRED_BEFORE_REFRESH'}
$proof=[IO.File]::ReadAllText($proofPath)|ConvertFrom-Json
$scan=Read-R17ActiveResource scan
Assert-R17CurrentScanProof $proof $scope $scan.sha256
$resolve=Read-R17ActiveResource resolve
if($resolve.sha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'CURRENT_RESOLVE_REQUIRED_BEFORE_REFRESH'}
$intent=Invoke-R17Button '^读取本案复核数据$' $ActionId '逐项核对替换建议' -BeforeInvoke {
    param($current)
    Assert-R17CurrentScanProof $proof $current (Read-R17ActiveResource scan).sha256
    if((Read-R17ActiveResource resolve).sha256 -cne $resolve.sha256){throw 'CURRENT_RESOLVE_CHANGED_BEFORE_REFRESH'}
}
if($intent.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){$intent;return}
[ordered]@{status='READ_REVIEW_DATA_REFRESH_SUBMITTED';workspaceId=$scope.workspaceId;intent=$intent;scanContainerSha256=$scan.sha256;resolveContainerSha256=$resolve.sha256;step3Pass=$false;snapshotValidated=$false;requiresSnapshotAudit=$true}
