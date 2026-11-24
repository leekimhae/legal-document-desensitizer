. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step4-ui.ps1'))))
Set-R18StepPhase 'manual-readback'
$scope=Assert-R18ActiveCase
$target=Get-R18MaterialId '01-同名甲-合成.txt'
$audit=Join-Path (Join-Path (Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces') $scope.workspaceId) '04_审计与恢复'
$records=@(Get-ChildItem -LiteralPath $audit -File -Filter 'manual-*.json'|Where-Object {$_.Name -match '^manual-\d{6}-[a-f0-9]{16}\.json$'}|ForEach-Object {[IO.File]::ReadAllText($_.FullName)|ConvertFrom-Json})
$rules=@($records|Where-Object {$_.kind -ceq 'add' -and $_.documentId -ceq $target -and $_.start -eq 27 -and $_.end -eq 30 -and $_.scope -ceq 'this-occurrence' -and $_.categoryId -ceq 'name' -and $_.token -ceq '【姓名99】'})
Set-R18ReadbackFacts @{matchingLedgerRules=$rules.Count}
if($rules.Count -ne 1){throw 'R18_CURRENT_MANUAL_RULE_NOT_UNIQUE'}
$rule=$rules[0]
$withdrawals=@($records|Where-Object {$_.kind -ceq 'revoke' -and $_.ruleId -ceq $rule.ruleId}).Count
Set-R18ReadbackFacts @{priorWithdrawalCount=$withdrawals}
if($withdrawals){throw 'R18_CURRENT_MANUAL_RULE_ALREADY_REVOKED_READ_ONLY'}
$intent=Revoke-R18ManualRule $rule.ruleId 'step04-manual-revoke'
if($intent.status -cne 'INVOKED'){return $intent}
$readback=Wait-R18ManualWithdrawn $rule.ruleId
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'preview-ui.ps1'),[Text.Encoding]::UTF8)))
$settled=Wait-R18PreviewSettlement $scope '复核就绪检查' 'review-idle' ([int]$config.budgets.review)
$null=Assert-R18ActiveCase
[ordered]@{status='SUBMITTED';workspaceId=$scope.workspaceId;ruleId=$rule.ruleId;intent=$intent;
    scope='Current bound case';readback=$readback;settled=$settled}
