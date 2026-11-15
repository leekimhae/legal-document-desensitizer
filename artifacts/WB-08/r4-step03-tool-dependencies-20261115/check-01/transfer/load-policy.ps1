. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))))
$scope=Get-R12Scope;$before=Get-R12View
$beforePath=Save-R12GuardEvidence 'step03-policy-before' @{workspaceId=$scope.workspaceId;expectedPage='02';view=$before;actualChoices=@(Get-R12PolicyChoices)}
$null=Assert-R12UniqueButton $before $scope '读取类别与本案识别状态' $true
Assert-R12NoViewErrors $before
$intent=Invoke-R12Button '^读取类别与本案识别状态$' 'step03-policy-read'
$view=Get-R12ViewUntil {param($v) @($v.rows|Where-Object {$_.type -ceq 'Button' -and $_.name -ceq '运行本案识别' -and $_.enabled -and !$_.offscreen}).Count -eq 1 -or $v.errors.Count -gt 0}
$choices=@(Get-R12PolicyChoices)
$afterPath=Save-R12GuardEvidence 'step03-policy-after' @{workspaceId=$scope.workspaceId;intent=$intent;view=$view;actualChoices=$choices}
Assert-R12PolicyState $view $scope $choices
[ordered]@{stage='policy-read';status='POLICY_READ_ON02';workspaceId=$scope.workspaceId;intent=$intent;choices=$choices;errors=$view.errors;rows=$view.rows;beforeEvidence=$beforePath;afterEvidence=$afterPath;entered03=$false}
