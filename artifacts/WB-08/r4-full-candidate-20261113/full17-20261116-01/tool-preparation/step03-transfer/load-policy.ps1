# Generated dependency gate: runs before any UI/helper/business script loads.
$R4DependencyRoot=[IO.Path]::GetFullPath($RunDir).TrimEnd('\')
$R4DependencyCheckerPath=Join-Path $R4DependencyRoot 'verify-dependencies.ps1'
if(![IO.File]::Exists($R4DependencyCheckerPath)){throw 'DEPENDENCY_GATE_CHECKER_MISSING'}
$R4DependencyCheckerBytes=[IO.File]::ReadAllBytes($R4DependencyCheckerPath)
$R4DependencyHasher=[Security.Cryptography.SHA256]::Create()
try{$R4DependencyCheckerSha=([BitConverter]::ToString($R4DependencyHasher.ComputeHash($R4DependencyCheckerBytes))).Replace('-','').ToLowerInvariant()}finally{$R4DependencyHasher.Dispose()}
if($R4DependencyCheckerSha -cne '8f69c7de298d99a7e1e9aaabe5a4df8c7b9eabebada45d853a020bb7a2f68f8e'){throw 'DEPENDENCY_GATE_CHECKER_SHA256_DIFFERS'}
$R4DependencyResult=@(& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($R4DependencyCheckerBytes).TrimStart([char]0xfeff))) -ToolRoot $R4DependencyRoot -ManifestPath (Join-Path $R4DependencyRoot 'manifest.json') -EntryFile 'load-policy.ps1')
if($R4DependencyResult.Count -ne 1 -or $R4DependencyResult[0].status -cne 'DEPENDENCIES_PASS'){throw 'DEPENDENCIES_NOT_PASSED'}
# Original tool follows only after the complete dependency check.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'))))
$scope=Get-R17Scope;$before=Get-R17View
$beforePath=Save-R17GuardEvidence 'step03-policy-before' @{workspaceId=$scope.workspaceId;expectedPage='02';view=$before;actualChoices=@(Get-R17PolicyChoices)}
Assert-R17ViewScope $before $scope
Assert-R17NoViewErrors $before
$intent=Invoke-R17Button '^读取类别与本案识别状态$' 'step03-policy-read' -EnsureVisible -ExpectedPage '02' -BeforeInvoke {param($current) $v=Get-R17View;Assert-R17ViewScope $v $current;Assert-R17NoViewErrors $v}
if($intent.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){$intent;return}
$view=Get-R17ViewUntil {param($v) @($v.rows|Where-Object {$_.type -ceq 'Button' -and $_.name -ceq '运行本案识别'}).Count -gt 0 -or $v.errors.Count -gt 0}
Assert-R17NoViewErrors $view
$position=Resolve-R17VisibleButton '^运行本案识别$'
$positionPath=Save-R17GuardEvidence 'step03-visibility-run-after-policy' @{workspaceId=$scope.workspaceId;position=$position.diagnostic;policyReadIntent=$intent}
if(!$position.canInvoke){[pscustomobject]@{status='BLOCKED';canInvoke=$false;submitted=$false;policyValidationPassed=$false;workspaceId=$scope.workspaceId;target='运行本案识别';reason=$position.diagnostic.reason;diagnosticPath=$positionPath;diagnostic=$position.diagnostic;policyReadIntent=$intent};return}
$scope=Assert-R17ActiveCase;$view=Get-R17View
$choices=@(Get-R17PolicyChoices)
$afterPath=Save-R17GuardEvidence 'step03-policy-after' @{workspaceId=$scope.workspaceId;intent=$intent;view=$view;actualChoices=$choices}
Assert-R17PolicyState $view $scope $choices $false
$final=Resolve-R17VisibleButton '^运行本案识别$' -MaxAttempts 0
$finalPath=Save-R17GuardEvidence 'step03-visibility-policy-final' @{workspaceId=$scope.workspaceId;position=$final.diagnostic;policyReadIntent=$intent}
if(!$final.canInvoke){[pscustomobject]@{status='BLOCKED';canInvoke=$false;submitted=$false;policyValidationPassed=$false;workspaceId=$scope.workspaceId;target='运行本案识别';reason=$final.diagnostic.reason;diagnosticPath=$finalPath;diagnostic=$final.diagnostic;policyReadIntent=$intent};return}
[ordered]@{stage='policy-read';status='POLICY_READ_ON02';workspaceId=$scope.workspaceId;intent=$intent;choices=$choices;errors=$view.errors;rows=$view.rows;beforeEvidence=$beforePath;afterEvidence=$afterPath;positionEvidence=$positionPath;finalPositionEvidence=$finalPath;policyValidationPassed=$true;entered03=$false}
