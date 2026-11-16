# Generated dependency gate: runs before any UI/helper/business script loads.
$R4DependencyRoot=[IO.Path]::GetFullPath($RunDir).TrimEnd('\')
$R4DependencyCheckerPath=Join-Path $R4DependencyRoot 'verify-dependencies.ps1'
if(![IO.File]::Exists($R4DependencyCheckerPath)){throw 'DEPENDENCY_GATE_CHECKER_MISSING'}
$R4DependencyCheckerBytes=[IO.File]::ReadAllBytes($R4DependencyCheckerPath)
$R4DependencyHasher=[Security.Cryptography.SHA256]::Create()
try{$R4DependencyCheckerSha=([BitConverter]::ToString($R4DependencyHasher.ComputeHash($R4DependencyCheckerBytes))).Replace('-','').ToLowerInvariant()}finally{$R4DependencyHasher.Dispose()}
if($R4DependencyCheckerSha -cne '8f69c7de298d99a7e1e9aaabe5a4df8c7b9eabebada45d853a020bb7a2f68f8e'){throw 'DEPENDENCY_GATE_CHECKER_SHA256_DIFFERS'}
$R4DependencyResult=@(& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($R4DependencyCheckerBytes).TrimStart([char]0xfeff))) -ToolRoot $R4DependencyRoot -ManifestPath (Join-Path $R4DependencyRoot 'manifest.json') -EntryFile 'refresh-review-only.ps1')
if($R4DependencyResult.Count -ne 1 -or $R4DependencyResult[0].status -cne 'DEPENDENCIES_PASS'){throw 'DEPENDENCIES_NOT_PASSED'}
# Original tool follows only after the complete dependency check.
param([string]$ActionId='step03-review-refresh-after-resolve')
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'round-bindings.ps1'))))
$scope=Assert-R12ActiveCase
$proofPath=Join-Path $RunDir 'step03-current-scan-valid.json'
if(![IO.File]::Exists($proofPath)){throw 'CURRENT_SCAN_PROOF_REQUIRED_BEFORE_REFRESH'}
$proof=[IO.File]::ReadAllText($proofPath)|ConvertFrom-Json
$scan=Read-R12ActiveResource scan
Assert-R12CurrentScanProof $proof $scope $scan.sha256
$resolve=Read-R12ActiveResource resolve
if($resolve.sha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'CURRENT_RESOLVE_REQUIRED_BEFORE_REFRESH'}
$intent=Invoke-R12Button '^读取本案复核数据$' $ActionId '逐项核对替换建议' -BeforeInvoke {
    param($current)
    Assert-R12CurrentScanProof $proof $current (Read-R12ActiveResource scan).sha256
    if((Read-R12ActiveResource resolve).sha256 -cne $resolve.sha256){throw 'CURRENT_RESOLVE_CHANGED_BEFORE_REFRESH'}
}
if($intent.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){$intent;return}
[ordered]@{status='READ_REVIEW_DATA_REFRESH_SUBMITTED';workspaceId=$scope.workspaceId;intent=$intent;scanContainerSha256=$scan.sha256;resolveContainerSha256=$resolve.sha256;step3Pass=$false;snapshotValidated=$false;requiresSnapshotAudit=$true}
