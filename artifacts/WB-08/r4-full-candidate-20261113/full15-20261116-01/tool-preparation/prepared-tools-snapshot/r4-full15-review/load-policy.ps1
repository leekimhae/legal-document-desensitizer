. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))))
$scope=Get-R15Scope;$before=Get-R15View
$beforePath=Save-R15GuardEvidence 'step03-policy-before' @{workspaceId=$scope.workspaceId;expectedPage='02';view=$before;actualChoices=@(Get-R15PolicyChoices)}
Assert-R15ViewScope $before $scope
Assert-R15NoViewErrors $before
$intent=Invoke-R15Button '^读取类别与本案识别状态$' 'step03-policy-read' -EnsureVisible -BeforeInvoke {param($current) $v=Get-R15View;Assert-R15ViewScope $v $current;Assert-R15NoViewErrors $v}
if($intent.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){$intent;return}
$view=Get-R15ViewUntil {param($v) @($v.rows|Where-Object {$_.type -ceq 'Button' -and $_.name -ceq '运行本案识别'}).Count -gt 0 -or $v.errors.Count -gt 0}
Assert-R15NoViewErrors $view
$position=Resolve-R15VisibleButton '^运行本案识别$'
$positionPath=Save-R15GuardEvidence 'step03-visibility-run-after-policy' @{workspaceId=$scope.workspaceId;position=$position.diagnostic;policyReadIntent=$intent}
if(!$position.canInvoke){[pscustomobject]@{status='BLOCKED';canInvoke=$false;submitted=$false;policyValidationPassed=$false;workspaceId=$scope.workspaceId;target='运行本案识别';reason=$position.diagnostic.reason;diagnosticPath=$positionPath;diagnostic=$position.diagnostic;policyReadIntent=$intent};return}
$scope=Assert-R15ActiveCase;$view=Get-R15View
$choices=@(Get-R15PolicyChoices)
$afterPath=Save-R15GuardEvidence 'step03-policy-after' @{workspaceId=$scope.workspaceId;intent=$intent;view=$view;actualChoices=$choices}
Assert-R15PolicyState $view $scope $choices $false
$final=Resolve-R15VisibleButton '^运行本案识别$' -MaxAttempts 0
$finalPath=Save-R15GuardEvidence 'step03-visibility-policy-final' @{workspaceId=$scope.workspaceId;position=$final.diagnostic;policyReadIntent=$intent}
if(!$final.canInvoke){[pscustomobject]@{status='BLOCKED';canInvoke=$false;submitted=$false;policyValidationPassed=$false;workspaceId=$scope.workspaceId;target='运行本案识别';reason=$final.diagnostic.reason;diagnosticPath=$finalPath;diagnostic=$final.diagnostic;policyReadIntent=$intent};return}
[ordered]@{stage='policy-read';status='POLICY_READ_ON02';workspaceId=$scope.workspaceId;intent=$intent;choices=$choices;errors=$view.errors;rows=$view.rows;beforeEvidence=$beforePath;afterEvidence=$afterPath;positionEvidence=$positionPath;finalPositionEvidence=$finalPath;policyValidationPassed=$true;entered03=$false}
