. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$scope=Assert-R15ActiveCase
$prepared=[IO.File]::ReadAllText((Join-Path $RunDir 'name-split-prepared.json'))|ConvertFrom-Json
if($prepared.workspaceId -cne $scope.workspaceId -or $prepared.resolveSha256 -cne (Read-R15ActiveResource resolve).sha256){throw 'R15_PREPARED_SPLIT_STALE'}
$fields=@(Get-R15GroupFields)
if($fields.Count -ne @($prepared.expected.PSObject.Properties).Count){throw 'R15_SPLIT_FIELD_COUNT_DIFFERS'}
foreach($field in $fields){if($prepared.expected.($field.mentionId) -cne $field.value){throw 'R15_SPLIT_FIELD_VALUE_DIFFERS'}}
$intent=Invoke-R15Button '^确认并重新绑定分组$' 'step03-split-two-wang' '逐项核对替换建议'
[ordered]@{status='SUBMITTED';fields=$fields;intent=$intent}
