. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))))
$scope=Get-R17Scope;$view=Get-R17View;$choices=@(Get-R17PolicyChoices)
$evidence=Save-R17GuardEvidence 'step03-scan-before' @{workspaceId=$scope.workspaceId;view=$view;choices=$choices;expectedPage='02';intendedSubmissions=1}
Assert-R17ViewScope $view $scope
if($view.hasScanReceipt){[ordered]@{status='EXISTING_SCAN_UI_ONLY_VALIDATE_CURRENT_RECEIPT';view=$view;submitted=$false;currentScanValidated=$false;evidence=$evidence};return}
if(Test-Path -LiteralPath (Join-Path $RunDir 'step03-recognition.intent.json')){throw 'R17_FLOW_ERROR_SCAN_ALREADY_SUBMITTED_OBSERVE_ONLY'}
Assert-R17NoViewErrors $view
$intent=Invoke-R17Button '^运行本案识别$' 'step03-recognition' -EnsureVisible -ExpectedPage '02' -BeforeInvoke {param($current) Assert-R17PolicyState (Get-R17View) $current @(Get-R17PolicyChoices) $false}
if($intent.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){$intent;return}
[ordered]@{status='SUBMITTED_ON02_ONCE';workspaceId=$scope.workspaceId;intent=$intent;choices=$choices;evidence=$evidence;policyValidationPassed=$true;currentScanValidated=$false;entered03=$false}
