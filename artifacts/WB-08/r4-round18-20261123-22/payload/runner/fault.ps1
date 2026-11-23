function Get-R18StepPhases {
    'startup','protection-before','request','binding','load-entry','execute','operator-checkpoint','busy-wait','receipt','ack',
    'close','protection-after','dependencies','before03','enter03','read-review-data','group-preparation',
    'generate-preflight','generate-invoke','row-select','row-kind','row-fields','row-readback','row-submit',
    'batch-details','batch-options','batch-readback','batch-plan','batch-apply',
    'manual-details','manual-load','manual-fields','manual-selection','manual-readback','manual-plan','manual-apply',
    'manual-rule-binding','manual-withdraw','preview-read','preview-details','preview-ready','preview-invoke',
    'preview-page-ready','preview-page-position','release-entry','release-tab','release-ready','release-invoke',
    'release-actor','publish-dialog','publish-confirm','recovery-actor','recovery-warnings'
}

function Set-R18StepPhase([string]$Phase) {
    if($Phase -cnotin (Get-R18StepPhases)){throw 'R18_PHASE_INVALID'}
    if($stepProgress){
        $stepProgress.phase=$Phase
        if($Phase -ceq 'request'){$stepProgress.readbackFacts=@{}}
    }
}

function Set-R18ReadbackFacts($Facts) {
    if(!$stepProgress){return}
    if(!$stepProgress.readbackFacts){$stepProgress.readbackFacts=@{}}
    foreach($key in $Facts.Keys){$stepProgress.readbackFacts[$key]=$Facts[$key]}
}

function Get-R18ReadbackDiagnostics([string]$Phase) {
    $facts=$stepProgress.readbackFacts
    if(!$facts){return}
    $counts=@()
    $flags=@()
    if($Phase -ceq 'batch-readback'){
        $counts=@('checkedCategoryCount','applyControlCount','planListCount','summaryCount','plannedCount','unchangedCount',
            'listedRowCount','matchingRowCount','uniqueRowCount')
        $flags=@('operationMatches','methodMatches','axisMatches','categoryMatches','checkboxStatesValid',
            'actorMatches','categorySupported','applyEnabled','countsParsed')
    }elseif($Phase -ceq 'manual-readback'){
        $counts=@('selectionStatusCount','matchingSelectionCount','headingCount','summaryCount','plannedMaterialCount',
            'plannedHitCount','plannedCharacterCount','enumeratedCharacterCount','engineCharacterCount',
            'matchingLedgerRules','priorWithdrawalCount','ruleRowCount','withdrawButtonCount')
        $flags=@('materialMatches','categoryMatches','scopeMatches','tokenMatches','actorMatches','textSelectionMatches',
            'ruleAlreadyWithdrawn','withdrawEnabled','countsParsed')
    }
    $closed=[ordered]@{}
    foreach($key in $counts){
        $value=$facts[$key]
        if(($value -is [int] -or $value -is [long]) -and $value -ge 0){$closed[$key]=$value}
    }
    foreach($key in $flags){
        $value=$facts[$key]
        if($value -is [bool]){$closed[$key]=$value}
    }
    if($closed.Count){$closed}
}

function Get-R18StepFault($Record,[string]$Stage) {
    $stages=@('CONTEXT','PROTECTION_BEFORE','REQUEST','admission','start','create','import','verifyImport','parse','observeParse',
        'exportSettled','categories','detect','recognize','capture','review','group','resolve','snapshot')
    if ($Stage -cnotin (@($config.steps.id)+$stages)) { $Stage='REQUEST' }
    $phases=Get-R18StepPhases
    $phase=if($stepProgress.phase -cin $phases){$stepProgress.phase}else{'execute'}
    $knownCodes=@('R18_REVIEW_VIEW_SCHEMA','R18_REVIEW_DIAGNOSTIC_SCOPE','R18_REVIEW_PRODUCT_ERROR','R18_REVIEW_PANEL_NOT_UNIQUE',
        'R18_REVIEW_GROUP_BINDING','R18_GROUP_PREPARATION_NOT_READY','R18_STEP03_BUTTON_WAIT_TIMEOUT','R18_STEP03_BUTTON_NOT_UNIQUE',
        'R18_FLOW_ERROR_WORKSPACE_BINDING','R18_GROUP_RESOLVE_ALREADY_PRESENT_REQUIRES_AUDIT',
        'R18_CURRENT_RESOLVE_AUDIT_REQUIRED','R18_REQUEST_TIMEOUT','R18_STEP_RESULT_BLOCKED',
        'R18_WRAPPER_PIN','R18_PRIOR_ABSENCE_CHANGED','R18_EVIDENCE_PATH','R18_IDLE_AND_FRESH_SCOPE_REQUIRED',
        'R18_OFFLINE_PROOF_REQUIRED','R18_REQUEST_BINDING','R18_FINISH_BINDING','R18_STEP_ORDER','R18_PHASE_MANIFEST_BINDING',
        'R18_RESULT_SCHEMA','R18_PRODUCT_BINDING','R18_START_IDENTITY','R18_PARSE_OBSERVATION_BLOCKED','R18_COMMAND_BUDGET_EXHAUSTED',
        'R18_ACTION_INTENT_EXISTS','R18_SUMMARY_STATE_BLOCKED','R18_QUICK_DECISION_READBACK','R18_CONTROL_PENDING',
        'R18_ROW_CHANGED_BEFORE_SUBMIT','R18_KIND_CHANGED_BEFORE_SUBMIT','R18_ACTOR_CHANGED_BEFORE_SUBMIT','R18_ALIAS_CHANGED_BEFORE_SUBMIT',
        'R18_OPTION_NOT_UNIQUE','R18_BATCH_CATEGORY_SCOPE_NOT_UNIQUE','R18_BATCH_SELECTION_CHANGED','R18_BATCH_PLAN_UNVERIFIED',
        'R18_MANUAL_SCOPE_CHANGED','R18_MANUAL_PLAN_NOT_ONE_OCCURRENCE','R18_CURRENT_MANUAL_RULE_NOT_UNIQUE',
        'R18_REACT_SELECTION_READBACK_AMBIGUOUS','R18_REACT_SELECTION_READBACK_DIFFERS','R18_SELECTION_READBACK_DIFFERS',
        'R18_CURRENT_MANUAL_RULE_ALREADY_REVOKED_READ_ONLY','R18_MANUAL_RULE_READBACK','R18_PREVIEW_PAGE_NOT_VISIBLE','R18_PUBLISH_ACTION_NOT_RECORDED',
        'R18_PUBLISH_DIALOG_AMBIGUOUS','R18_PUBLISH_DIALOG_NOT_READY','R18_PUBLISH_DIALOG_DRIFT','R18_ACTION_PATTERN_UNSUPPORTED','R18_WARNING_CHECKBOX_COUNT',
        'R18_LATER_ACTIVE_CASE_DIFFERS','R18_VISIBILITY_PRODUCT_WINDOW_CHANGED','R18_PHASE_INVALID')
    $knownTypes=@('System.Management.Automation.RuntimeException','System.Management.Automation.MethodInvocationException',
        'System.Management.Automation.CommandNotFoundException','System.Management.Automation.PropertyNotFoundException',
        'System.Management.Automation.ItemNotFoundException','System.Windows.Automation.ElementNotAvailableException',
        'System.Windows.Automation.ElementNotEnabledException','System.Runtime.InteropServices.COMException',
        'System.IO.IOException','System.IO.FileNotFoundException','System.IO.DirectoryNotFoundException',
        'System.UnauthorizedAccessException','System.InvalidOperationException','System.TimeoutException','System.ArgumentException')
    $code='R18_UNCLASSIFIED_EXCEPTION'
    $exception=$Record.Exception
    for ($depth=0;$null -ne $exception -and $depth -lt 16;$depth++) {
        if ($exception.Data['R18Phase'] -cin $phases) { $phase=$exception.Data['R18Phase'] }
        if ($exception.Message -cin $knownCodes) { $code=$exception.Message }
        $type=$exception.GetType().FullName
        $hresult=[int]$exception.HResult
        if ($null -eq $exception.InnerException) { break }
        $exception=$exception.InnerException
    }
    if ($type -cnotin $knownTypes) { $type='Other' }
    if ($code -ceq 'R18_UNCLASSIFIED_EXCEPTION') {
        $code=switch -CaseSensitive ($type) {
            'System.Windows.Automation.ElementNotAvailableException' {'R18_UIA_ELEMENT_UNAVAILABLE'}
            'System.Windows.Automation.ElementNotEnabledException' {'R18_UIA_ELEMENT_DISABLED'}
            'System.Runtime.InteropServices.COMException' {'R18_UIA_COM_ERROR'}
            'System.IO.IOException' {'R18_STEP_IO_ERROR'}
            'System.IO.FileNotFoundException' {'R18_STEP_INPUT_MISSING'}
            'System.IO.DirectoryNotFoundException' {'R18_STEP_INPUT_MISSING'}
            'System.UnauthorizedAccessException' {'R18_STEP_ACCESS_REFUSED'}
            'System.TimeoutException' {'R18_STEP_TIMEOUT'}
            'System.Management.Automation.CommandNotFoundException' {'R18_STEP_DEPENDENCY_MISSING'}
            default {'R18_UNCLASSIFIED_EXCEPTION'}
        }
    }
    $fault=[ordered]@{stage=$Stage;phase=$phase;code=$code;exceptionType=$type;hresult=$hresult}
    $diagnostics=Get-R18ReadbackDiagnostics $phase
    if($diagnostics){$fault.readbackDiagnostics=$diagnostics}
    $fault
}
