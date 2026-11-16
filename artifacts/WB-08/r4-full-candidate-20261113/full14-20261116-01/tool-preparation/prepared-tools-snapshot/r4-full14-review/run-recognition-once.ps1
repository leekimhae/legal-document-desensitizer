. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))))
$scope=Get-R14Scope;$view=Get-R14View;$choices=@(Get-R14PolicyChoices)
$evidence=Save-R14GuardEvidence 'step03-scan-before' @{workspaceId=$scope.workspaceId;view=$view;choices=$choices;expectedPage='02';intendedSubmissions=1}
Assert-R14ViewScope $view $scope
if($view.hasScanReceipt){[ordered]@{status='EXISTING_SCAN_UI_ONLY_VALIDATE_CURRENT_RECEIPT';view=$view;submitted=$false;currentScanValidated=$false;evidence=$evidence};return}
if(Test-Path -LiteralPath (Join-Path $RunDir 'step03-recognition.intent.json')){throw 'R14_FLOW_ERROR_SCAN_ALREADY_SUBMITTED_OBSERVE_ONLY'}
Assert-R14PolicyState $view $scope $choices
$intent=Invoke-R14Button '^运行本案识别$' 'step03-recognition'
[ordered]@{status='SUBMITTED_ON02_ONCE';workspaceId=$scope.workspaceId;intent=$intent;choices=$choices;evidence=$evidence;currentScanValidated=$false;entered03=$false}
