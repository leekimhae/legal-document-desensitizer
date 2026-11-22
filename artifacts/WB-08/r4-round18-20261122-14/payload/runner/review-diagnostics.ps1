# The passive review panel automatically requests a snapshot before a new case has a resolve.
# Match its exact UIA Text sequence; keep the original diagnostics in every evidence view.
function Get-R18ReviewDiagnosticState($View,$Scope,[ValidateSet('Strict','BeforeGroup','AfterGroup','Final')][string]$Phase) {
    Assert-R18ViewScope $View $Scope
    if ($View.errors -isnot [array] -or $View.rows -isnot [array]) { throw 'R18_REVIEW_VIEW_SCHEMA' }
    if ($View.errors.Count -eq 0) { return 'CLEAR' }
    $message='发现清单输入无效（回执版本不符或缺少必要字段），未生成清单。（SENSITIVE_REVIEW_INPUT_INVALID）'
    if ($Phase -ceq 'Strict' -or $View.errors.Count -ne 1 -or $View.errors[0] -cne $message) {
        throw 'R18_REVIEW_PRODUCT_ERROR'
    }
    $rows=$View.rows
    $titles=@(for ($i=0;$i -lt $rows.Count;$i++) { if ($rows[$i].id -ceq 'review-title') { $i } })
    $messages=@($rows | Where-Object { $_.name -ceq $message })
    if ($titles.Count -ne 1 -or $messages.Count -ne 1) { throw 'R18_REVIEW_DIAGNOSTIC_SCOPE' }
    $i=$titles[0]
    if ($i -lt 2 -or $i+2 -ge $rows.Count -or
        $rows[$i-2].type -cne 'Group' -or $rows[$i-2].name -cne '这一步读不出结果' -or
        $rows[$i-1].type -cne 'Text' -or $rows[$i-1].name -cne '律师复核' -or
        $rows[$i].type -cne 'Text' -or $rows[$i].name -cne '这一步读不出结果' -or
        $rows[$i+1].type -cne 'Text' -or $rows[$i+1].name -cne $message -or
        $rows[$i+2].type -cne 'Text' -or $rows[$i+2].name -cne '当前仅供查看：复核有效性校验尚未完成，暂不能据此发布。') {
        throw 'R18_REVIEW_DIAGNOSTIC_SCOPE'
    }
    if ($Phase -ceq 'BeforeGroup') {
        $null=Assert-R18ResolveNoneForPreparation $Scope
    } else {
        $prepared=(Read-R18GroupFact (Join-Path $RunDir 'step03-group-preparation.json')).value
        $intent=(Read-R18GroupFact (Join-Path $RunDir 'step03-initial-groups.intent.json')).value
        if ($prepared.workspaceId -cne $Scope.workspaceId -or $prepared.status -cne 'GROUP_PREPARATION_VIEW_ONLY' -or
            $prepared.resolveNone.state -cne 'none' -or $prepared.scanContainerSha256 -cne (Read-R18ActiveResource scan).sha256 -or
            $intent.workspaceId -cne $Scope.workspaceId -or $intent.actionId -cne 'step03-initial-groups' -or
            $intent.control -cne '生成初始跨文件分组') { throw 'R18_REVIEW_GROUP_BINDING' }
    }
    return 'PASSIVE_SNAPSHOT_REFUSAL'
}
