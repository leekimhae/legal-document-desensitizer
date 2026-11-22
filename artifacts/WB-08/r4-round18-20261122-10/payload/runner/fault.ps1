function Get-R18StepFault($Record,[string]$Stage) {
    $stages=@('CONTEXT','PROTECTION_BEFORE','REQUEST','admission','start','create','import','verifyImport','parse','observeParse',
        'exportSettled','categories','detect','recognize','capture','review','group','resolve','snapshot')
    if ($Stage -cnotin (@($config.steps.id)+$stages)) { $Stage='UNKNOWN' }
    $phase='UNKNOWN'
    $knownCodes=@('R18_REVIEW_VIEW_SCHEMA','R18_REVIEW_DIAGNOSTIC_SCOPE','R18_REVIEW_PRODUCT_ERROR','R18_REVIEW_PANEL_NOT_UNIQUE',
        'R18_REVIEW_GROUP_BINDING','R18_GROUP_PREPARATION_NOT_READY','R18_STEP03_BUTTON_WAIT_TIMEOUT','R18_STEP03_BUTTON_NOT_UNIQUE',
        'R18_FLOW_ERROR_WORKSPACE_BINDING','R18_GROUP_RESOLVE_ALREADY_PRESENT_REQUIRES_AUDIT',
        'R18_CURRENT_RESOLVE_AUDIT_REQUIRED','R18_REQUEST_TIMEOUT','R18_STEP_RESULT_BLOCKED',
        'R18_WRAPPER_PIN','R18_PRIOR_ABSENCE_CHANGED','R18_EVIDENCE_PATH','R18_IDLE_AND_FRESH_SCOPE_REQUIRED',
        'R18_OFFLINE_PROOF_REQUIRED','R18_REQUEST_BINDING','R18_FINISH_BINDING','R18_STEP_ORDER','R18_PHASE_MANIFEST_BINDING',
        'R18_RESULT_SCHEMA','R18_PRODUCT_BINDING','R18_START_IDENTITY','R18_PARSE_OBSERVATION_BLOCKED','R18_COMMAND_BUDGET_EXHAUSTED')
    $knownTypes=@('System.Management.Automation.RuntimeException','System.Management.Automation.MethodInvocationException',
        'System.Management.Automation.CommandNotFoundException','System.Management.Automation.PropertyNotFoundException',
        'System.Management.Automation.ItemNotFoundException','System.Windows.Automation.ElementNotAvailableException',
        'System.Windows.Automation.ElementNotEnabledException','System.Runtime.InteropServices.COMException',
        'System.IO.IOException','System.IO.FileNotFoundException','System.IO.DirectoryNotFoundException',
        'System.UnauthorizedAccessException','System.InvalidOperationException','System.TimeoutException','System.ArgumentException')
    $code='R18_UNCLASSIFIED_EXCEPTION'
    $exception=$Record.Exception
    for ($depth=0;$null -ne $exception -and $depth -lt 16;$depth++) {
        if ($exception.Data['R18Phase'] -cin @('dependencies','before03','enter03','read-review-data','group-preparation',
            'generate-preflight','generate-invoke')) { $phase=$exception.Data['R18Phase'] }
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
    [ordered]@{stage=$Stage;phase=$phase;code=$code;exceptionType=$type;hresult=$hresult}
}
