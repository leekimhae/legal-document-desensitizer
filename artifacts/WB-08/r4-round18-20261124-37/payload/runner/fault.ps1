function Get-R18StepPhases {
    'startup','protection-before','request','binding','load-entry','execute','operator-checkpoint','busy-wait','receipt','ack',
    'close','protection-after','dependencies','before03','enter03','read-review-data','group-preparation',
    'generate-preflight','generate-invoke','row-entry','row-bind-material','row-bind-options','row-wait','row-collapse',
    'row-select','row-kind','row-kind-readback','row-alias','row-actor','row-prepared-readback','row-readback','row-submit',
    'batch-entry','batch-wait','batch-details','batch-options','batch-method','batch-axis','batch-category','batch-actor',
    'batch-prepared-readback','batch-readback','batch-plan','batch-apply',
    'manual-entry','manual-details','manual-load','manual-binding','manual-material','manual-category','manual-scope',
    'manual-alias','manual-actor','manual-selection','manual-prepared-readback','manual-readback','manual-plan','manual-apply',
    'manual-rule-binding','manual-withdraw','preview-read','preview-details','preview-ready','preview-invoke','preview-settle',
    'preview-entry','preview-page-ready','preview-page-position','release-entry','release-tab','release-ready','release-invoke',
    'release-actor','later-binding','later-readback','later-content-options','later-content-selection','publish-dialog',
    'publish-confirm','recovery-entry','recovery-actor','recovery-warnings','reopen-entry','open-picker','bind-dialog',
    'workspace-readback','negative-entry','postcheck-entry'
}

function Get-R18EntryPhase([string]$Stage) {
    switch -Regex -CaseSensitive ($Stage) {
        '^step04-(name-(?:confirm|edit|revoke|keep|final)|buyer-confirm)$' {return 'row-entry'}
        '^step04-(enterprise|email|name-batch)-' {return 'batch-entry'}
        '^(step04-manual-|open-manual-load$)' {return 'manual-entry'}
        '^step05-' {return 'preview-entry'}
        '^step0[67]-' {return 'release-entry'}
        '^(step08-|open-recovery$)' {return 'recovery-entry'}
        '^(step09-|open-original$)' {return 'reopen-entry'}
        '^(step10-|negative-parse$|observe-negative$|verify-negative$)' {return 'negative-entry'}
        '^postcheck$' {return 'postcheck-entry'}
        default {'execute'}
    }
}

function Set-R18StepPhase([string]$Phase) {
    if($Phase -cnotin (Get-R18StepPhases)){throw 'R18_PHASE_INVALID'}
    if($stepProgress){
        if($Phase -cne $stepProgress.phase -and $stepProgress.readbackFacts){
            foreach($key in 'uiReadAttempts','uiTransientReads','uiOptionCount','uiMatchingOptions',
                'engineMatches','engineEnabled','engineOffscreen','engineAlertCount','enginePlanBlocked',
                'enginePlanReady','enginePlanControlEnabled','engineReviewerPresent','engineAlertCodes',
                'previewBusy','previewControlEnabled','previewResultShown','previewAlertCount'){
                $stepProgress.readbackFacts.Remove($key)
            }
        }
        $stepProgress.phase=$Phase
        if($Phase -ceq 'request'){$stepProgress.readbackFacts=@{}}
    }
}

function Set-R18ReadbackFacts($Facts) {
    if(!$stepProgress){return}
    if(!$stepProgress.readbackFacts){$stepProgress.readbackFacts=@{}}
    foreach($key in $Facts.Keys){$stepProgress.readbackFacts[$key]=$Facts[$key]}
}

function Get-R18ReadbackDiagnostics([string]$Phase,[string]$Code='') {
    $facts=$stepProgress.readbackFacts
    if(!$facts){return}
    $counts=@('uiReadAttempts','uiTransientReads','uiOptionCount','uiMatchingOptions')
    $flags=@()
    if($Phase -cin 'open-picker','bind-dialog','workspace-readback'){
        $counts+=@('reopenToolsCount','reopenSummaryCount','reopenWorkspaceCount','reopenOpenButtonCount','reopenAlertCount')
        $flags+=@('reopenProductMatches','reopenSummaryExpanded','reopenWorkspaceMatches','reopenExpandSupported',
            'reopenOpenButtonEnabled','reopenOpenInvokeSupported','reopenSummarySubmitted','reopenOpenSubmitted','reopenOwnedPickerBound')
    }
    if($Phase -cin 'manual-selection','manual-readback'){
        $counts+=@('sourceOccurrenceCount','selectionRangeCount')
        $flags+=@('sourceOffscreen','sourceVisible','sourceScrollSupported','sourceScrollRequested',
            'sourceForegroundMatches','sourceFocusMatches','sourceTextPattern','sourceRangeMatches')
    }
    if($Phase -ceq 'release-ready'){
        $counts+=@('engineMatches','engineEnabled','engineOffscreen','engineAlertCount')
        $flags+=@('enginePlanBlocked','enginePlanReady','enginePlanControlEnabled','engineReviewerPresent')
    }elseif($Phase -ceq 'preview-settle'){
        $counts+='previewAlertCount'
        $flags+=@('previewBusy','previewControlEnabled','previewResultShown')
    }elseif($Phase -ceq 'batch-readback'){
        $counts+=@('checkedCategoryCount','applyControlCount','planListCount','summaryCount','plannedCount','unchangedCount',
            'listedRowCount','matchingRowCount','uniqueRowCount')
        $flags=@('operationMatches','methodMatches','axisMatches','categoryMatches','checkboxStatesValid',
            'actorMatches','categorySupported','applyEnabled','countsParsed')
    }elseif($Phase -ceq 'manual-readback'){
        $counts+=@('selectionStatusCount','matchingSelectionCount','headingCount','summaryCount','plannedMaterialCount',
            'plannedHitCount','plannedCharacterCount','enumeratedCharacterCount','engineCharacterCount',
            'matchingLedgerRules','priorWithdrawalCount','ruleRowCount','withdrawButtonCount',
            'noPlanHeadingCount','materialItemCount','manualAlertCount','planControlCount','applyControlCount')
        $flags+=@('materialMatches','categoryMatches','scopeMatches','tokenMatches','actorMatches','textSelectionMatches',
            'ruleAlreadyWithdrawn','withdrawEnabled','countsParsed','materialItemMatches','planEnabled','applyEnabled','headingOffscreen')
    }
    if($Code -ceq 'R18_EDIT_NOT_FOCUSED'){
        $flags+=@('editForegroundMatches','editFocusMatches','editWorkspaceMatches','editMainMatches',
            'editControlMatches','editPassword','editFocusRequestFailed')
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
    if($Phase -ceq 'release-ready' -and $facts.ContainsKey('engineAlertCodes') -and $facts.engineAlertCodes -is [array]){
        $codes=[Collections.Generic.SortedSet[string]]::new([StringComparer]::Ordinal)
        foreach($value in $facts.engineAlertCodes){
            if($value -is [string] -and $value -cmatch '\A[A-Z][A-Z0-9_]{2,}\z'){$null=$codes.Add($value)}
        }
        $closed.engineAlertCodes=@(foreach($code in $codes){$code})
    }
    if($closed.Count){$closed}
}

function Get-R18StepFault($Record,[string]$Stage) {
    $stages=@('CONTEXT','PROTECTION_BEFORE','REQUEST','admission','start','create','import','verifyImport','parse','observeParse',
        'exportSettled','categories','detect','recognize','capture','review','group','resolve','snapshot')
    if ($Stage -cnotin (@($config.steps.id)+$stages)) { $Stage='REQUEST' }
    $phases=Get-R18StepPhases
    $phase=if($stepProgress.phase -cin $phases -and $stepProgress.phase -cne 'execute'){$stepProgress.phase}else{Get-R18EntryPhase $Stage}
    $knownCodes=@('R18_REVIEW_VIEW_SCHEMA','R18_REVIEW_DIAGNOSTIC_SCOPE','R18_REVIEW_PRODUCT_ERROR','R18_REVIEW_PANEL_NOT_UNIQUE',
        'R18_REVIEW_GROUP_BINDING','R18_GROUP_PREPARATION_NOT_READY','R18_STEP03_BUTTON_WAIT_TIMEOUT','R18_STEP03_BUTTON_NOT_UNIQUE',
        'R18_FLOW_ERROR_WORKSPACE_BINDING','R18_GROUP_RESOLVE_ALREADY_PRESENT_REQUIRES_AUDIT',
        'R18_CURRENT_RESOLVE_AUDIT_REQUIRED','R18_REQUEST_TIMEOUT','R18_STEP_RESULT_BLOCKED',
        'R18_WRAPPER_PIN','R18_PRIOR_ABSENCE_CHANGED','R18_EVIDENCE_PATH','R18_IDLE_AND_FRESH_SCOPE_REQUIRED',
        'R18_OFFLINE_PROOF_REQUIRED','R18_REQUEST_BINDING','R18_FINISH_BINDING','R18_STEP_ORDER','R18_PHASE_MANIFEST_BINDING',
        'R18_RESULT_SCHEMA','R18_PRODUCT_BINDING','R18_START_IDENTITY','R18_PARSE_OBSERVATION_BLOCKED','R18_COMMAND_BUDGET_EXHAUSTED',
        'R18_ACTION_INTENT_EXISTS','R18_SUMMARY_STATE_BLOCKED','R18_QUICK_DECISION_READBACK','R18_CONTROL_PENDING',
        'R18_UI_AREA_TIMEOUT','R18_UI_SCOPE_TIMEOUT','R18_UI_FIELD_TIMEOUT','R18_UI_TREE_EMPTY',
        'R18_ENGINE_CONTROL_TIMEOUT','R18_ENGINE_WINDOW_CHANGED','R18_ENGINE_CONTROL_AMBIGUOUS',
        'R18_ENGINE_PRODUCT_ALERT','R18_ENGINE_PLAN_BLOCKED','R18_PREVIEW_SETTLE_TIMEOUT',
        'R18_PREVIEW_PRODUCT_ALERT','R18_PREVIEW_RESULT_ALREADY_PRESENT','R18_PREVIEW_SETTLEMENT_GOAL',
        'R18_COMBO_UNAVAILABLE_BEFORE_SELECT','R18_COMBO_STATE_UNSUPPORTED','R18_COMBO_CLOSE_BINDING_TIMEOUT',
        'R18_OPTIONS_NOT_READY','R18_OPTION_READBACK_DIFFERS','R18_MATERIAL_NOT_UNIQUE','R18_ROW_OPTION_NOT_UNIQUE',
        'R18_EDIT_UNAVAILABLE','R18_EDIT_READBACK_DIFFERS','R18_EDIT_NOT_FOCUSED','R18_SECRET_FIELD_UNSUPPORTED',
        'R18_VISIBILITY_WORKSPACE_CHANGED','R18_DIFFERENT_PRODUCT_WINDOW','R18_ACTIVE_CASE_NOT_READ_BACK',
        'R18_IMPORT_EVIDENCE_NOT_FOUND','R18_IMPORT_EVIDENCE_NOT_PASS','R18_DIFFERENT_CASE_OR_OUTPUT','R18_DUPLICATE_MATERIAL_IDS',
        'NATIVE_SECRET_PROMPT_ACTIVE_USER_INPUT_ONLY','R18_LATER_PRODUCT_BINDING','R18_LATER_CASE_OR_OUTPUT_BINDING',
        'R18_ROW_CHANGED_BEFORE_SUBMIT','R18_KIND_CHANGED_BEFORE_SUBMIT','R18_ACTOR_CHANGED_BEFORE_SUBMIT','R18_ALIAS_CHANGED_BEFORE_SUBMIT',
        'R18_OPTION_NOT_UNIQUE','R18_BATCH_CATEGORY_SCOPE_NOT_UNIQUE','R18_BATCH_SELECTION_CHANGED','R18_BATCH_PLAN_UNVERIFIED',
        'R18_MANUAL_SCOPE_CHANGED','R18_MANUAL_PLAN_NOT_ONE_OCCURRENCE','R18_CURRENT_MANUAL_RULE_NOT_UNIQUE',
        'R18_MANUAL_PRODUCT_REFUSED','R18_MANUAL_WRITE_READBACK',
        'R18_SOURCE_EMPTY_TARGET','R18_SOURCE_CONTROL_UNAVAILABLE','R18_SOURCE_CONTROL_CHANGED',
        'R18_SOURCE_NOT_VISIBLE','R18_SOURCE_SCROLL_UNSUPPORTED','R18_SOURCE_SCROLL_FAILED',
        'R18_SOURCE_FOCUS_FAILED','R18_SOURCE_NOT_FOCUSED','R18_SOURCE_TEXT_NOT_READY',
        'R18_SOURCE_NEEDS_ONE_REAL_OCCURRENCE','R18_SOURCE_TEXT_RANGE_NOT_FOUND',
        'R18_SELECTION_SELECT_FAILED','R18_REACT_SELECTION_NOTIFY_FAILED',
        'R18_REACT_SELECTION_READBACK_AMBIGUOUS','R18_REACT_SELECTION_READBACK_DIFFERS','R18_SELECTION_READBACK_DIFFERS',
        'R18_CURRENT_MANUAL_RULE_ALREADY_REVOKED_READ_ONLY','R18_MANUAL_RULE_READBACK','R18_PREVIEW_PAGE_NOT_VISIBLE','R18_PUBLISH_ACTION_NOT_RECORDED',
        'R18_PUBLISH_DIALOG_AMBIGUOUS','R18_PUBLISH_DIALOG_NOT_READY','R18_PUBLISH_DIALOG_DRIFT','R18_PUBLISH_DIALOG_POST_FAILED',
        'R18_PUBLISH_DIALOG_DISMISS_FAILED','R18_PUBLISH_DIALOG_CLOSE_TIMEOUT','R18_ACTION_PATTERN_UNSUPPORTED','R18_WARNING_CHECKBOX_COUNT',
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
        if ($exception.Message -cmatch '^R4_CONTROL_COUNT=\d+$') { $code='R18_UI_CONTROL_COUNT' }
        if ($exception.Message -cmatch '^R18_AREA_COUNT=\d+$') { $code='R18_UI_AREA_COUNT' }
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
            default {
                if((Get-R18EntryPhase $Stage) -cne 'execute' -or
                    $phase -cmatch '^(row|batch|manual|preview|release|later|publish|recovery|reopen|negative|postcheck)-'){
                    'R18_UI_SUBPHASE_EXCEPTION'
                }else{'R18_UNCLASSIFIED_EXCEPTION'}
            }
        }
    }
    $fault=[ordered]@{stage=$Stage;phase=$phase;code=$code;exceptionType=$type;hresult=$hresult}
    $diagnostics=Get-R18ReadbackDiagnostics $phase $code
    if($diagnostics){$fault.readbackDiagnostics=$diagnostics}
    $fault
}
