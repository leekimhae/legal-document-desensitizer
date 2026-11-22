. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
Set-R18StepPhase 'manual-rule-binding'
$scope=Assert-R18ActiveCase
$target=Get-R18MaterialId '01-同名甲-合成.txt'
$audit=Join-Path (Join-Path (Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces') $scope.workspaceId) '04_审计与恢复'
$records=@(Get-ChildItem -LiteralPath $audit -File -Filter 'manual-*.json'|Where-Object {$_.Name -match '^manual-\d{6}-[a-f0-9]{16}\.json$'}|ForEach-Object {[IO.File]::ReadAllText($_.FullName)|ConvertFrom-Json})
$rules=@($records|Where-Object {$_.kind -ceq 'add' -and $_.documentId -ceq $target -and $_.start -eq 27 -and $_.end -eq 30 -and $_.scope -ceq 'this-occurrence' -and $_.categoryId -ceq 'name' -and $_.token -ceq '【姓名99】'})
if($rules.Count -ne 1){throw 'R18_CURRENT_MANUAL_RULE_NOT_UNIQUE'}
$rule=$rules[0]
if(@($records|Where-Object {$_.kind -ceq 'revoke' -and $_.ruleId -ceq $rule.ruleId}).Count){throw 'R18_CURRENT_MANUAL_RULE_ALREADY_REVOKED_READ_ONLY'}
Set-R18StepPhase 'manual-withdraw'
$intent=Revoke-R18ManualRule $rule.ruleId 'step04-manual-revoke'
if($intent.status -cne 'INVOKED'){return $intent}
[ordered]@{status='SUBMITTED';workspaceId=$scope.workspaceId;ruleId=$rule.ruleId;intent=$intent;scope='Current bound case'}
