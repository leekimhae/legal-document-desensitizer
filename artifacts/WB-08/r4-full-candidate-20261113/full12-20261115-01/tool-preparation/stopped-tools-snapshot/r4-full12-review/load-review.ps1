. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'round-bindings.ps1'))))
$scope=Get-R12Scope;$proofPath=Join-Path $RunDir 'step03-current-scan-valid.json'
if(![IO.File]::Exists($proofPath)){throw 'R12_FLOW_ERROR_CURRENT_SCAN_PROOF_REQUIRED_BEFORE03'}
$proof=[IO.File]::ReadAllText($proofPath)|ConvertFrom-Json
$active=Read-R12ActiveResource scan
Assert-R12CurrentScanProof $proof $scope $active.sha256
$evidence=Save-R12GuardEvidence 'step03-before03' @{workspaceId=$scope.workspaceId;proofPath=$proofPath;proof=$proof;activeScanSha256=$active.sha256}
$null=Invoke-R12Page '复核结果'
$view=Get-R12ViewUntil {param($v) @($v.rows|Where-Object {$_.type -ceq 'Button' -and $_.name -ceq '生成初始跨文件分组'}).Count -eq 1}
$after=Save-R12GuardEvidence 'step03-group-preparation-view' @{workspaceId=$scope.workspaceId;view=$view;allOriginalDiagnostics=$view.errors}
[ordered]@{status='GROUP_PREPARATION_VIEW_ONLY';workspaceId=$scope.workspaceId;view=$view;beforeEvidence=$evidence;afterEvidence=$after;step3Pass=$false;snapshotValidated=$false;requiresPanelGuard=$true;requiresResolveBeforeSnapshotExpectation=$true}
