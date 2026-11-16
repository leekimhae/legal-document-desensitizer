. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$scope=Assert-R16ActiveCase
$prepared=[IO.File]::ReadAllText((Join-Path $RunDir 'name-split-prepared.json'))|ConvertFrom-Json
if($prepared.workspaceId -cne $scope.workspaceId -or $prepared.resolveSha256 -cne (Read-R16ActiveResource resolve).sha256){throw 'R16_PREPARED_SPLIT_STALE'}
$fields=@(Get-R16GroupFields)
if($fields.Count -ne @($prepared.expected.PSObject.Properties).Count){throw 'R16_SPLIT_FIELD_COUNT_DIFFERS'}
foreach($field in $fields){if($prepared.expected.($field.mentionId) -cne $field.value){throw 'R16_SPLIT_FIELD_VALUE_DIFFERS'}}
$intent=Invoke-R16Button '^确认并重新绑定分组$' 'step03-split-two-wang' '逐项核对替换建议'
[ordered]@{status='SUBMITTED';fields=$fields;intent=$intent}
