. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))))
$scope=Get-R18Scope;$view=Get-R18View;$choices=@(Get-R18PolicyChoices)
$evidence=Save-R18GuardEvidence 'step03-scan-before' @{workspaceId=$scope.workspaceId;view=$view;choices=$choices;expectedPage='02';intendedSubmissions=1}
Assert-R18ViewScope $view $scope
if($view.hasScanReceipt){[ordered]@{status='EXISTING_SCAN_UI_ONLY_VALIDATE_CURRENT_RECEIPT';view=$view;submitted=$false;currentScanValidated=$false;evidence=$evidence};return}
if(Test-Path -LiteralPath (Join-Path $RunDir 'step03-recognition.intent.json')){throw 'R18_FLOW_ERROR_SCAN_ALREADY_SUBMITTED_OBSERVE_ONLY'}
Assert-R18NoViewErrors $view
$intent=Invoke-R18Button '^运行本案识别$' 'step03-recognition' -EnsureVisible -ExpectedPage '02' -BeforeInvoke {param($current) Assert-R18PolicyState (Get-R18View) $current @(Get-R18PolicyChoices) $false}
if($intent.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){$intent;return}
[ordered]@{status='SUBMITTED_ON02_ONCE';workspaceId=$scope.workspaceId;intent=$intent;choices=$choices;evidence=$evidence;policyValidationPassed=$true;currentScanValidated=$false;entered03=$false}
