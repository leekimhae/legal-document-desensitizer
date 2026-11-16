# Generated dependency gate: runs before any UI/helper/business script loads.
$R4DependencyRoot=[IO.Path]::GetFullPath($RunDir).TrimEnd('\')
$R4DependencyCheckerPath=Join-Path $R4DependencyRoot 'verify-dependencies.ps1'
if(![IO.File]::Exists($R4DependencyCheckerPath)){throw 'DEPENDENCY_GATE_CHECKER_MISSING'}
$R4DependencyCheckerBytes=[IO.File]::ReadAllBytes($R4DependencyCheckerPath)
$R4DependencyHasher=[Security.Cryptography.SHA256]::Create()
try{$R4DependencyCheckerSha=([BitConverter]::ToString($R4DependencyHasher.ComputeHash($R4DependencyCheckerBytes))).Replace('-','').ToLowerInvariant()}finally{$R4DependencyHasher.Dispose()}
if($R4DependencyCheckerSha -cne '8f69c7de298d99a7e1e9aaabe5a4df8c7b9eabebada45d853a020bb7a2f68f8e'){throw 'DEPENDENCY_GATE_CHECKER_SHA256_DIFFERS'}
$R4DependencyResult=@(& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($R4DependencyCheckerBytes).TrimStart([char]0xfeff))) -ToolRoot $R4DependencyRoot -ManifestPath (Join-Path $R4DependencyRoot 'manifest.json') -EntryFile 'submit-name-split-once.ps1')
if($R4DependencyResult.Count -ne 1 -or $R4DependencyResult[0].status -cne 'DEPENDENCIES_PASS'){throw 'DEPENDENCIES_NOT_PASSED'}
# Original tool follows only after the complete dependency check.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$scope=Assert-R12ActiveCase
$prepared=[IO.File]::ReadAllText((Join-Path $RunDir 'name-split-prepared.json'))|ConvertFrom-Json
if($prepared.workspaceId -cne $scope.workspaceId -or $prepared.resolveSha256 -cne (Read-R12ActiveResource resolve).sha256){throw 'R12_PREPARED_SPLIT_STALE'}
$fields=@(Get-R12GroupFields)
if($fields.Count -ne @($prepared.expected.PSObject.Properties).Count){throw 'R12_SPLIT_FIELD_COUNT_DIFFERS'}
foreach($field in $fields){if($prepared.expected.($field.mentionId) -cne $field.value){throw 'R12_SPLIT_FIELD_VALUE_DIFFERS'}}
$intent=Invoke-R12Button '^确认并重新绑定分组$' 'step03-split-two-wang' '逐项核对替换建议'
if($intent.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){$intent;return}
[ordered]@{status='SUBMITTED';fields=$fields;intent=$intent}
