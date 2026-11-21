. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$scope=Assert-R18ActiveCase
$prepared=[IO.File]::ReadAllText((Join-Path $RunDir 'name-split-prepared.json'))|ConvertFrom-Json
if($prepared.workspaceId -cne $scope.workspaceId -or $prepared.resolveSha256 -cne (Read-R18ActiveResource resolve).sha256){throw 'R18_PREPARED_SPLIT_STALE'}
$fields=@(Get-R18GroupFields)
if($fields.Count -ne @($prepared.expected.PSObject.Properties).Count){throw 'R18_SPLIT_FIELD_COUNT_DIFFERS'}
foreach($field in $fields){if($prepared.expected.($field.mentionId) -cne $field.value){throw 'R18_SPLIT_FIELD_VALUE_DIFFERS'}}
$intent=Invoke-R18Button '^确认并重新绑定分组$' 'step03-split-two-wang' '逐项核对替换建议'
if($intent.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){$intent;return}
[ordered]@{status='SUBMITTED';fields=$fields;intent=$intent}
