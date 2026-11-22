. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))))
$scope = Get-R18Scope
$null=Get-R18ReviewDiagnosticState (Get-R18View) $scope AfterGroup
$proof = [IO.File]::ReadAllText((Join-Path $RunDir 'step03-current-scan-valid.json')) | ConvertFrom-Json
$scan = Read-R18ActiveResource scan
Assert-R18CurrentScanProof $proof $scope $scan.sha256
$successors = Join-Path (Join-Path $env:LOCALAPPDATA ('CaseRedactor\workspaces\' + $scope.workspaceId)) '04_审计与恢复\state-v2\resolve\successors'
if (!(Test-Path -LiteralPath $successors) -or !(Get-ChildItem -LiteralPath $successors -File -Filter 'next-*.json' -ErrorAction Stop)) {
    [ordered]@{status='RESOLVE_PENDING';workspaceId=$scope.workspaceId;step3Pass=$false;fullR4Allowed=$false}
    return
}
$resolve = Read-R18ActiveResource resolve
[ordered]@{
    status = 'RESOLVE_OBSERVED_REQUIRES_AUDIT'; workspaceId = $scope.workspaceId
    scanSha256 = $scan.sha256; resolveSha256 = $resolve.sha256
    step3Pass = $false; fullR4Allowed = $false
}
