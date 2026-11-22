. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))))
$scope=Get-R18Scope;$before=Get-R18View
$beforePath=Save-R18GuardEvidence 'step03-policy-before' @{workspaceId=$scope.workspaceId;expectedPage='02';view=$before;actualChoices=@(Get-R18PolicyChoices)}
Assert-R18ViewScope $before $scope
Assert-R18NoViewErrors $before
$null=Wait-R18Step03Button $scope '读取类别与本案识别状态'
$intent=Invoke-R18Button '^读取类别与本案识别状态$' 'step03-policy-read' -EnsureVisible -ExpectedPage '02' -BeforeInvoke {param($current) $v=Get-R18View;Assert-R18ViewScope $v $current;Assert-R18NoViewErrors $v}
if($intent.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){$intent;return}
$view=Wait-R18Step03Button $scope '运行本案识别'
Assert-R18NoViewErrors $view
$position=Resolve-R18VisibleButton '^运行本案识别$'
$positionPath=Save-R18GuardEvidence 'step03-visibility-run-after-policy' @{workspaceId=$scope.workspaceId;position=$position.diagnostic;policyReadIntent=$intent}
if(!$position.canInvoke){[pscustomobject]@{status='BLOCKED';canInvoke=$false;submitted=$false;policyValidationPassed=$false;workspaceId=$scope.workspaceId;target='运行本案识别';reason=$position.diagnostic.reason;diagnosticPath=$positionPath;diagnostic=$position.diagnostic;policyReadIntent=$intent};return}
$scope=Assert-R18ActiveCase;$view=Get-R18View
$choices=@(Get-R18PolicyChoices)
$afterPath=Save-R18GuardEvidence 'step03-policy-after' @{workspaceId=$scope.workspaceId;intent=$intent;view=$view;actualChoices=$choices}
Assert-R18PolicyState $view $scope $choices $false
$final=Resolve-R18VisibleButton '^运行本案识别$' -MaxAttempts 0
$finalPath=Save-R18GuardEvidence 'step03-visibility-policy-final' @{workspaceId=$scope.workspaceId;position=$final.diagnostic;policyReadIntent=$intent}
if(!$final.canInvoke){[pscustomobject]@{status='BLOCKED';canInvoke=$false;submitted=$false;policyValidationPassed=$false;workspaceId=$scope.workspaceId;target='运行本案识别';reason=$final.diagnostic.reason;diagnosticPath=$finalPath;diagnostic=$final.diagnostic;policyReadIntent=$intent};return}
[ordered]@{stage='policy-read';status='POLICY_READ_ON02';workspaceId=$scope.workspaceId;intent=$intent;choices=$choices;errors=$view.errors;rows=$view.rows;beforeEvidence=$beforePath;afterEvidence=$afterPath;positionEvidence=$positionPath;finalPositionEvidence=$finalPath;policyValidationPassed=$true;entered03=$false}
