# Loading this file defines UI helpers. It does not start recognition or a write.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'controls.ps1'))))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step03-assertions.ps1'),[Text.Encoding]::UTF8)))
Add-Type -AssemblyName System.Windows.Forms

function Get-R18LiveProductBinding([string]$FailureCode='R18_PRODUCT_BINDING') {
    $anchor=$life.anchor
    if(!$life.active -or !$anchor -or $anchor.mainPid -le 0 -or $anchor.handle -le 0 -or !$anchor.startedUtc){
        throw $FailureCode
    }
    [pscustomobject]@{mainPid=$anchor.mainPid;handle=$anchor.handle;startedUtc=$anchor.startedUtc}
}

function Get-R18BoundMain($Product,[string]$FailureCode) {
    $liveProduct=Get-R18LiveProductBinding $FailureCode
    if($Product.mainPid -ne $liveProduct.mainPid -or $Product.handle -ne $liveProduct.handle -or
        $Product.startedUtc -cne $liveProduct.startedUtc){throw $FailureCode}
    $main=Get-R18Main
    if($main.Current.ProcessId -ne $liveProduct.mainPid -or
        $main.Current.NativeWindowHandle -ne $liveProduct.handle){throw $FailureCode}
    $main
}

function Get-R18Scope {
    $direct=Join-Path $RunDir 'step01-materials.json'
    if([IO.File]::Exists($direct)){$proof=[IO.File]::ReadAllText($direct)|ConvertFrom-Json}
    else{throw 'R18_IMPORT_EVIDENCE_NOT_FOUND'}
    if($proof.status -cne 'PASS' -or $proof.materials.Count -ne 6){throw 'R18_IMPORT_EVIDENCE_NOT_PASS'}
    $expected=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'WB08-R4-Round18-20261124-35\positive\02_Agent脱敏材料'
    if($proof.workspace.publishRoot -ine $expected -or $proof.workspace.caseLabel -cne 'WB08-R18-20261124-35-正例'){throw 'R18_DIFFERENT_CASE_OR_OUTPUT'}
    if(@($proof.materials.materialId|Select-Object -Unique).Count -ne 6){throw 'R18_DUPLICATE_MATERIAL_IDS'}
    # The import receipt pins the original process. Only the active session carries its HWND.
    $liveProduct=Get-R18LiveProductBinding
    if($proof.product.mainPid -ne $liveProduct.mainPid -or $proof.product.startedUtc -cne $liveProduct.startedUtc){throw 'R18_PRODUCT_BINDING'}
    $proof.product | Add-Member -NotePropertyName handle -NotePropertyValue $liveProduct.handle -Force
    [pscustomobject]@{workspaceId=$proof.workspace.workspaceId;caseLabel=$proof.workspace.caseLabel;publishRoot=$expected;materials=$proof.materials;product=$proof.product}
}

function Assert-R18ActiveCase {
    $scope=Get-R18Scope
    $main=Get-R18BoundMain $scope.product 'R18_DIFFERENT_PRODUCT_WINDOW'
    $view=Get-R18Tree -Limit 1800 -MainWindow $main
    if(!$view.count){throw 'R18_UI_TREE_EMPTY'}
    $names=($view.elements|ForEach-Object {$_.name}) -join ' '
    if(!$names.Contains($scope.workspaceId) -or !$names.Contains($scope.caseLabel)){throw 'R18_ACTIVE_CASE_NOT_READ_BACK'}
    $scope
}

function Get-R18View {
    $sample=Wait-R18UiRead {
        $current=Assert-R18ActiveCase
        $tree=Get-R18Tree -Limit 3500
        if($tree.count){[pscustomobject]@{scope=$current;tree=$tree}}
    } 'R18_UI_SCOPE_TIMEOUT'
    $scope=$sample.scope
    $view=$sample.tree
    $texts=@($view.elements|Where-Object {$_.name}|ForEach-Object {$_.name})
    $receipt=[regex]::Match(($texts -join ''),'当前识别[：:]\s*(\d+)\s*份材料[，,]\s*(\d+)\s*处建议')
    [ordered]@{utc=$view.utc;workspaceId=$scope.workspaceId;hasScanReceipt=$receipt.Success;
        documents=$(if($receipt.Success){[int]$receipt.Groups[1].Value}else{$null});
        findings=$(if($receipt.Success){[int]$receipt.Groups[2].Value}else{$null});
        errors=@($texts|Where-Object {$_ -match '[（(][A-Z][A-Z0-9_]{2,}[）)]|识别回执已失效'});
        rows=$view.elements}
}

function Get-R18Area([string]$Name,$Main=$null) {
    if($null -eq $Main){
        return Wait-R18UiRead {Get-R18Area $Name (Get-R18Main)} 'R18_UI_AREA_TIMEOUT'
    }
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$Name)
    $matches=@($Main.FindAll([Windows.Automation.TreeScope]::Descendants,$condition))
    $roots=@($matches|Where-Object {
        $_.FindAll([Windows.Automation.TreeScope]::Descendants,
            [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Button)).Count -gt 0
    })
    if($roots.Count -ne 1){throw "R18_AREA_COUNT=$($roots.Count)"}
    $roots[0]
}

function Wait-R18Control([string]$Pattern,[string]$Type='Button',[int]$Seconds=20,[string]$Area='') {
    Wait-R18UiRead {
        $main=Get-R18Main
        $root=if($Area){Get-R18Area $Area $main}else{$main}
        Find-R18Element $root $Pattern $Type -RequireComplete
    } 'R18_CONTROL_PENDING' ($Seconds*1000)
}

function Get-R18ScopedUiField($Scope,[string]$Area,[string]$Pattern,[string]$Type,[switch]$IncludePassword) {
    $main=Get-R18BoundMain $Scope.product 'R18_VISIBILITY_PRODUCT_WINDOW_CHANGED'
    $root=if($Area){Get-R18Area $Area $main}else{$main}
    $field=Find-R18Element $root $Pattern $Type -RequireComplete -IncludePassword:$IncludePassword
    [pscustomobject]@{main=$main;field=$field}
}

function Save-R18Intent([string]$ActionId,[string]$Control,[string]$WorkspaceId) {
    if($ActionId -notmatch '^[a-z0-9-]+$'){throw 'R18_ACTION_ID_REQUIRED'}
    if($WorkspaceId -cnotmatch '^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'){throw 'R18_ACTION_WORKSPACE_REQUIRED'}
    $record=[ordered]@{utc=[datetime]::UtcNow.ToString('o');actionId=$ActionId;control=$Control;workspaceId=$WorkspaceId}
    $path=Join-Path $RunDir ($ActionId+'.intent.json')
    $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($record|ConvertTo-Json -Depth 5))
    $stream=[IO.File]::Open($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
    try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
    $record
}

function Get-R18ActionPattern($Control,[ValidateSet('Invoke','Toggle','Expand','Collapse')][string]$Action) {
    $id=switch($Action){
        'Invoke' {[Windows.Automation.InvokePattern]::Pattern}
        'Toggle' {[Windows.Automation.TogglePattern]::Pattern}
        default {[Windows.Automation.ExpandCollapsePattern]::Pattern}
    }
    $provider=$null
    if($Control.TryGetCurrentPattern($id,[ref]$provider)){return ,$provider}
}

function Get-R18ActionState($Provider,[string]$Action) {
    if($null -eq $Provider){return 'ACTION_PATTERN_UNSUPPORTED'}
    if($Action -ceq 'Invoke'){return 'READY'}
    if($Action -ceq 'Toggle'){
        switch($Provider.Current.ToggleState.ToString()){
            'Off' {return 'READY'}
            'On' {return 'ALREADY_SET'}
            default {return 'ACTION_STATE_UNAVAILABLE'}
        }
    }
    $state=$Provider.Current.ExpandCollapseState.ToString()
    if($state -cnotin 'Collapsed','Expanded'){return 'ACTION_STATE_UNAVAILABLE'}
    if(($Action -ceq 'Expand' -and $state -ceq 'Expanded') -or
        ($Action -ceq 'Collapse' -and $state -ceq 'Collapsed')){return 'ALREADY_SET'}
    'READY'
}

function Invoke-R18Button(
    [string]$Pattern,[string]$ActionId='',[Alias('Area')][string]$ButtonArea='',[switch]$EnsureVisible,[scriptblock]$BeforeInvoke,
    [ValidateSet('Button','Hyperlink')][string]$ControlType='Button',
    [ValidateSet('Invoke','Toggle','Expand','Collapse')][string]$ActionPattern='Invoke',
    [scriptblock]$FindTargets,[string]$IntentControl='',
    [ValidateSet('','02','03')][string]$ExpectedPage='',
    [scriptblock]$GetCaseScope={Assert-R18ActiveCase},[switch]$AllowNoScrollPattern
) {
    # EnsureVisible is retained for old callers. There is no unguarded path.
    $expectedWorkspace=$null
    $positioningError={param($Record)
        $problem=$Record.Exception
        while($null-ne$problem){
            if($problem -is [Windows.Automation.ElementNotAvailableException] -or $problem.Message -match 'R[0-9]+_(?:AREA_COUNT=|MAIN_WINDOW_COUNT=|PRODUCT_WINDOW_PROCESS_NOT_FOUND|VISIBILITY_PRODUCT_WINDOW_CHANGED|VISIBILITY_EXPECTED_PAGE(?:02|03)|DIFFERENT_PRODUCT_WINDOW|MANUAL_RULE_(?:NOT_UNIQUE|ROW_NOT_FOUND))'){return $true}
            $problem=$problem.InnerException
        }
        $false
    }
    $blocked={param([string]$Reason)
        $diagnostic=@{status='BLOCKED';canInvoke=$false;submitted=$false;reason=$Reason;snapshot=@{status='unavailable';available=$false;reason=$Reason}}
        $evidence=Save-R18GuardEvidence 'step03-visibility-context-blocked' @{workspaceId=$expectedWorkspace;target=$Pattern;diagnostic=$diagnostic}
        [pscustomobject]@{status='BLOCKED';canInvoke=$false;submitted=$false;policyValidationPassed=$false;workspaceId=$expectedWorkspace;reason=$Reason;diagnostic=$diagnostic;diagnosticPath=$evidence;automaticRetryAllowed=$false}
    }
    try {$scope=& $GetCaseScope}catch{if(& $positioningError $_){return (& $blocked $_.Exception.Message)};throw}
    $expectedWorkspace=$scope.workspaceId;$expectedPid=$scope.product.mainPid
    $bindingError=if(($expectedPid -isnot [int] -and $expectedPid -isnot [long]) -or $expectedPid -le 0){'POSITIVE_PRODUCT_PID_BINDING_REQUIRED'}elseif($ActionId -cnotmatch '^[a-z0-9-]+$'){'ACTION_ID_REQUIRED'}else{''}
    if($bindingError){
        $evidence=Save-R18GuardEvidence 'step03-visibility-context-blocked' @{workspaceId=$expectedWorkspace;target=$Pattern;reason=$bindingError}
        return [pscustomobject]@{status='BLOCKED';canInvoke=$false;submitted=$false;policyValidationPassed=$false;workspaceId=$expectedWorkspace;reason=$bindingError;diagnosticPath=$evidence;automaticRetryAllowed=$false}
    }
    $intentPath=Join-Path $RunDir ($ActionId+'.intent.json')
    if($ActionPattern -ceq 'Invoke' -and [IO.File]::Exists($intentPath)){throw 'R18_ACTION_INTENT_EXISTS'}
    if(!$ExpectedPage){if($Pattern -cin @('^读取类别与本案识别状态$','^运行本案识别$')){$ExpectedPage='02'}elseif($ButtonArea -ceq '逐项核对替换建议'){$ExpectedPage='03'}}
    $expectedProduct=$scope.product
    $expectedHandle=[long]$expectedProduct.handle
    $getBoundMain={
        Get-R18BoundMain $expectedProduct 'R18_VISIBILITY_PRODUCT_WINDOW_CHANGED'
    }
    $find={param($Main,$NamePattern)
        $root=if($ButtonArea){Get-R18Area $ButtonArea $Main}else{$Main}
        if($FindTargets){@(& $FindTargets $root $NamePattern)}else{
            @($root.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)|Where-Object {
                try {!$_.Current.IsPassword -and $_.Current.ControlType.ProgrammaticName -ceq ('ControlType.'+$ControlType) -and $_.Current.Name -match $NamePattern}catch{$false}
            })
        }
    }
    $checkContext={
        $current=& $GetCaseScope
        if($current.workspaceId -cne $expectedWorkspace){throw 'R18_VISIBILITY_WORKSPACE_CHANGED'}
        if($current.product.mainPid -ne $expectedPid -or $current.product.handle -ne $expectedHandle -or
            $current.product.startedUtc -cne $expectedProduct.startedUtc){
            throw 'R18_VISIBILITY_PRODUCT_WINDOW_CHANGED'
        }
        $null=& $getBoundMain
        if($ExpectedPage){
            $view=Get-R18View;Assert-R18ViewScope $view $current
            if ($ExpectedPage -ceq '03') {
                $phaseGuard=if ($ActionId -ceq 'step03-review-refresh-after-resolve') {'AfterGroup'} else {'BeforeGroup'}
                $null=Get-R18ReviewDiagnosticState $view $current $phaseGuard
            }
            $group=if($ExpectedPage -ceq '02'){'选择类别并查看识别建议'}else{'逐项核对替换建议'}
            if(@($view.rows|Where-Object {$_.type -ceq 'Group' -and $_.name -ceq $group}).Count -ne 1){throw ('R18_VISIBILITY_EXPECTED_PAGE'+$ExpectedPage)}
        }
        $current
    }
    try {$null=& $checkContext}catch{if(& $positioningError $_){return (& $blocked $_.Exception.Message)};throw}
    $scrollRequired=$ControlType -ceq 'Button' -and !$AllowNoScrollPattern
    $position=Resolve-R18VisibleButton $Pattern -GetRoot $getBoundMain -FindTarget $find -RequireScrollIntoView $scrollRequired
    $diagnosticPath=Save-R18GuardEvidence 'step03-visibility-position' @{workspaceId=$expectedWorkspace;target=$Pattern;area=$ButtonArea;position=$position.diagnostic;navigationPerformed=$false}
    if(!$position.canInvoke){return [pscustomobject]@{status='BLOCKED';canInvoke=$false;submitted=$false;policyValidationPassed=$false;workspaceId=$expectedWorkspace;target=$Pattern;reason=$position.diagnostic.reason;diagnosticPath=$diagnosticPath;diagnostic=$position.diagnostic}}
    $expectedHandle=[long]$position.diagnostic.snapshot.main.handle
    $targetId=$position.diagnostic.snapshot.target.runtimeId
    if(!$expectedHandle -or $targetId.status -cne 'available' -or !@($targetId.value).Count){return (& $blocked 'TARGET_IDENTITY_UNAVAILABLE')}
    $runtimeId=$targetId.value -join '.'
    try {$current=& $checkContext}catch{if(& $positioningError $_){return (& $blocked $_.Exception.Message)};throw}
    if($BeforeInvoke){$null=& $BeforeInvoke $current}
    try {$current=& $checkContext}catch{if(& $positioningError $_){return (& $blocked $_.Exception.Message)};throw}
    # Bind the final sample to the original target and its main window.
    $visibilityReason={param($snapshot)
        if($snapshot.main.processId -ne $expectedPid -or $snapshot.main.handle -ne $expectedHandle -or $snapshot.target.processId -ne $expectedPid){return 'PRODUCT_WINDOW_CHANGED'}
        if($snapshot.target.runtimeId.status -cne 'available' -or ($snapshot.target.runtimeId.value -join '.') -cne $runtimeId){return 'TARGET_IDENTITY_CHANGED'}
        if($snapshot.target.name -isnot [string] -or $snapshot.target.name -notmatch $Pattern){return 'TARGET_NAME_UNAVAILABLE_OR_CHANGED'}
        if($snapshot.target.enabled -ne $true){return 'TARGET_DISABLED_OR_UNAVAILABLE'}
        if($snapshot.available -ne $true -or $snapshot.intersectsMeasuredClip -ne $true){return 'FINAL_POSITION_NOT_AVAILABLE'}
        'READY'
    }
    $measure={
        $main=& $getBoundMain
        $targets=@(& $find $main $Pattern)
        if($targets.Count -ne 1){return @{reason=('TARGET_COUNT_'+$targets.Count);snapshot=$null}}
        $control=$targets[0]
        $snapshot=Get-R18VisibilitySnapshot $control $main
        @{main=$main;control=$control;snapshot=$snapshot;reason=(& $visibilityReason $snapshot)}
    }
    $alreadySet={
        [pscustomobject]@{status='ALREADY_SET';canInvoke=$false;submitted=$false;workspaceId=$expectedWorkspace;diagnosticPath=$diagnosticPath}
    }
    try {
        $finalTarget=& $measure
        if($ActionPattern -cne 'Invoke' -and $finalTarget.reason -cin @('READY','FINAL_POSITION_NOT_AVAILABLE')){
            $state=Get-R18ActionState (Get-R18ActionPattern $finalTarget.control $ActionPattern) $ActionPattern
            if($state -ceq 'ALREADY_SET'){return (& $alreadySet)}
            if($state -cne 'READY'){return (& $blocked $state)}
            if([IO.File]::Exists($intentPath)){throw 'R18_ACTION_INTENT_EXISTS'}
        }
        $beforeRecovery=$finalTarget.snapshot
        $recovery=$null
        $clipBounds=if($beforeRecovery.viewport.containerObserved){$beforeRecovery.viewport.bounds}else{$beforeRecovery.main.bounds}
        $recoverable=$finalTarget.reason -ceq 'FINAL_POSITION_NOT_AVAILABLE' -and $beforeRecovery.target.bounds.status -ceq 'available' -and
            $beforeRecovery.foreground.status -ceq 'available' -and $beforeRecovery.foreground.matchesMain -eq $true -and
            $clipBounds.status -ceq 'available' -and ($beforeRecovery.target.offscreen -eq $true -or $beforeRecovery.intersectsMeasuredClip -eq $false)
        if($recoverable){
            # Context and business validation are finished. Recover viewport drift only before the intent.
            $recovery=Resolve-R18VisibleButton $Pattern -GetRoot $getBoundMain -FindTarget $find -RequireScrollIntoView $scrollRequired
            $finalTarget=& $measure
            if(!$recovery.canInvoke -and $finalTarget.reason -ceq 'READY'){$finalTarget.reason='FINAL_POSITION_NOT_AVAILABLE'}
        }
    }catch{if(& $positioningError $_){return (& $blocked $_.Exception.Message)};throw}
    $canInvoke=$finalTarget.reason -ceq 'READY'
    $final=[ordered]@{status=$(if($canInvoke){'READY'}else{'BLOCKED'});canInvoke=$canInvoke;targetPattern=$Pattern;area=$ButtonArea;
        reason=$finalTarget.reason;snapshot=$finalTarget.snapshot;beforeRecovery=$beforeRecovery;
        recoveryDiagnostic=$recovery.diagnostic;submitted=$false;policyValidationPassed=$false}
    $finalPath=Save-R18GuardEvidence 'step03-visibility-before-intent' @{workspaceId=$expectedWorkspace;target=$Pattern;position=$final;navigationPerformed=$false}
    if(!$canInvoke){return [pscustomobject]@{status='BLOCKED';canInvoke=$false;submitted=$false;policyValidationPassed=$false;workspaceId=$expectedWorkspace;target=$Pattern;reason=$final.reason;diagnosticPath=$finalPath;diagnostic=$final;automaticRetryAllowed=$false}}
    $control=$finalTarget.control
    try {
        $provider=Get-R18ActionPattern $control $ActionPattern
        if(!$provider){return (& $blocked 'ACTION_PATTERN_UNSUPPORTED')}
        $state=Get-R18ActionState $provider $ActionPattern
        if($state -ceq 'ALREADY_SET'){return (& $alreadySet)}
        if($state -cne 'READY'){return (& $blocked $state)}
    }catch{if(& $positioningError $_){return (& $blocked 'ACTION_TARGET_UNAVAILABLE')};throw}
    $intentName=if($IntentControl){$IntentControl}else{$finalTarget.snapshot.target.name}
    $event=Save-R18Intent $ActionId $intentName $expectedWorkspace
    # The CreateNew intent is durable and irrevocable. There is no positioning or retry after it.
    $lastSnapshot=Get-R18VisibilitySnapshot $control $finalTarget.main
    $lastReason=& $visibilityReason $lastSnapshot
    if($lastReason -ceq 'READY'){
        try {
            $provider=Get-R18ActionPattern $control $ActionPattern
            $lastReason=Get-R18ActionState $provider $ActionPattern
            if($lastReason -ceq 'ALREADY_SET'){$lastReason='ACTION_STATE_CHANGED'}
        }catch{if(& $positioningError $_){$lastReason='ACTION_TARGET_UNAVAILABLE'}else{throw}}
    }
    if($lastReason -cne 'READY'){
        $late=Save-R18GuardEvidence 'step03-visibility-after-intent-blocked' @{workspaceId=$expectedWorkspace;reason=$lastReason;intent=$event;snapshot=$lastSnapshot}
        return [pscustomobject]@{status='BLOCKED';canInvoke=$false;submitted=$false;workspaceId=$expectedWorkspace;reason=$lastReason;intent=$event;diagnosticPath=$late;automaticRetryAllowed=$false}
    }
    try {
        switch($ActionPattern){
            'Invoke' {$provider.Invoke()}
            'Toggle' {$provider.Toggle()}
            'Expand' {$provider.Expand()}
            'Collapse' {$provider.Collapse()}
        }
    }catch{
        $unknown=Save-R18GuardEvidence 'step03-visibility-submission-unknown' @{workspaceId=$expectedWorkspace;target=$Pattern;intent=$event;position=$final;error='UI_ACTION_CALL_FAILED';automaticRetryAllowed=$false}
        return [pscustomobject]@{status='SUBMISSION_UNKNOWN';canInvoke=$false;submitted=$null;policyValidationPassed=$false;workspaceId=$expectedWorkspace;intent=$event;diagnosticPath=$unknown;automaticRetryAllowed=$false}
    }
    [pscustomobject]@{status='INVOKED';canInvoke=$true;submitted=$true;policyValidationPassed=$false;actionId=$event.actionId;control=$event.control;workspaceId=$expectedWorkspace;intent=$event;diagnosticPath=$finalPath;value=$null}
}

function Invoke-R18Page([ValidateSet('自动解析','复核结果','导出材料','添加材料')][string]$Label,[string]$ActionId='') {
    if(!$ActionId){$ids=@{'自动解析'='parse';'复核结果'='review';'导出材料'='export';'添加材料'='import'};$ActionId='step03-page-'+$ids[$Label]}
    $result=Invoke-R18Button ('^'+[regex]::Escape($Label)) $ActionId -ControlType Hyperlink
    if($result.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){return $result}
    $result|Add-Member -NotePropertyName page -NotePropertyValue $Label
    $result
}

function Expand-R18Summary([string]$Pattern,[bool]$Expanded=$true,[string]$ActionId='') {
    if(!$ActionId){
        if($stage.id -cnotmatch '^[a-z0-9-]+$'){throw 'R18_ACTION_ID_REQUIRED'}
        $hash=[Security.Cryptography.SHA256]::Create()
        try{$key=([BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($Pattern+'|'+$Expanded)))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}
        $ActionId=$stage.id+'-summary-'+$key.Substring(0,16)
    }
    $wanted=if($Expanded){'Expanded'}else{'Collapsed'}
    $action=if($Expanded){'Expand'}else{'Collapse'}
    $result=Invoke-R18Button $Pattern $ActionId -ExpectedPage '03' -ActionPattern $action -GetCaseScope {
        Wait-R18UiRead {Assert-R18ActiveCase} 'R18_UI_SCOPE_TIMEOUT'
    }
    if($result.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){return $result}
    if($result.status -ceq 'INVOKED'){
        $null=Wait-R18UiRead {
            $scope=Assert-R18ActiveCase
            if($scope.workspaceId -cne $result.workspaceId){throw 'R18_VISIBILITY_WORKSPACE_CHANGED'}
            $control=(Get-R18ScopedUiField $scope '' $Pattern 'Button').field
            $state=Get-R18ActionState (Get-R18ActionPattern $control $action) $action
            if($state -ceq 'ALREADY_SET'){return $true}
            if($state -cne 'READY'){throw 'R18_SUMMARY_STATE_BLOCKED'}
        } 'R18_SUMMARY_STATE_BLOCKED' 4000
    }
    $result|Add-Member -NotePropertyName summary -NotePropertyValue $Pattern
    $result|Add-Member -NotePropertyName state -NotePropertyValue $wanted
    $result
}

function Test-R18EditFocus($EditField,[intptr]$EditHandle,$EditFocusFacts) {
    $EditFocusFacts.editForegroundMatches=[R18Ui.Native]::GetForegroundWindow() -eq $EditHandle
    $focused=[Windows.Automation.AutomationElement]::FocusedElement
    $EditFocusFacts.editFocusMatches=$null -ne $focused -and [Windows.Automation.Automation]::Compare($focused,$EditField)
    Set-R18ReadbackFacts $EditFocusFacts
    $EditFocusFacts.editForegroundMatches -and $EditFocusFacts.editFocusMatches
}

function Set-R18Edit([string]$Pattern,[string]$Value,[string]$Area='',[scriptblock]$GetCaseScope={Assert-R18ActiveCase}) {
    $editFocusFacts=[ordered]@{}
    $scope=Wait-R18UiRead $GetCaseScope 'R18_UI_SCOPE_TIMEOUT'
    $ready=Wait-R18UiRead {
        $current=& $GetCaseScope
        if($current.workspaceId -cne $scope.workspaceId){throw 'R18_VISIBILITY_WORKSPACE_CHANGED'}
        # Identify a password control only to refuse it before reading a value pattern.
        $bound=Get-R18ScopedUiField $scope $Area $Pattern 'Edit' -IncludePassword
        if($bound.field.Current.IsPassword){
            $editFocusFacts.editPassword=$true
            Set-R18ReadbackFacts $editFocusFacts
            throw 'R18_EDIT_NOT_FOCUSED'
        }
        $provider=$bound.field.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern)
        if(!$provider.Current.IsReadOnly){$bound}
    } 'R18_EDIT_UNAVAILABLE'
    $field=$ready.field
    $handle=[intptr]$ready.main.Current.NativeWindowHandle
    try{
        [void][R18Ui.Native]::SetForegroundWindow($handle)
        $field.SetFocus()
    }catch{
        $editFocusFacts.editFocusRequestFailed=$true
        Set-R18ReadbackFacts $editFocusFacts
        throw 'R18_EDIT_NOT_FOCUSED'
    }
    $null=Wait-R18UiRead {
        $editFocusFacts.editPassword=$field.Current.IsPassword
        if($editFocusFacts.editPassword){
            Set-R18ReadbackFacts $editFocusFacts
            throw 'R18_EDIT_NOT_FOCUSED'
        }
        if(!(Test-R18EditFocus $field $handle $editFocusFacts)){return}

        $focusScope=& $GetCaseScope
        $editFocusFacts.editWorkspaceMatches=$focusScope.workspaceId -ceq $scope.workspaceId
        $editFocusFacts.editMainMatches=[intptr]$focusScope.product.handle -eq $handle
        Set-R18ReadbackFacts $editFocusFacts
        if(!$editFocusFacts.editWorkspaceMatches -or !$editFocusFacts.editMainMatches){throw 'R18_EDIT_NOT_FOCUSED'}
        $focusTarget=Get-R18ScopedUiField $scope $Area $Pattern 'Edit' -IncludePassword
        $editFocusFacts.editMainMatches=[intptr]$focusTarget.main.Current.NativeWindowHandle -eq $handle
        $editFocusFacts.editPassword=$focusTarget.field.Current.IsPassword
        $editFocusFacts.editControlMatches=[Windows.Automation.Automation]::Compare($focusTarget.field,$field)
        Set-R18ReadbackFacts $editFocusFacts
        if(!$editFocusFacts.editMainMatches -or $editFocusFacts.editPassword -or !$editFocusFacts.editControlMatches){
            throw 'R18_EDIT_NOT_FOCUSED'
        }
        if(Test-R18EditFocus $focusTarget.field $handle $editFocusFacts){$true}
    } 'R18_EDIT_NOT_FOCUSED' 3000
    $previous=[Windows.Forms.Clipboard]::GetDataObject()
    try{
        [Windows.Forms.Clipboard]::SetText($Value)
        [Windows.Forms.SendKeys]::SendWait('^a')
        [Windows.Forms.SendKeys]::SendWait('^v')
        [Windows.Forms.SendKeys]::SendWait('{TAB}')
    }finally{if($previous){[Windows.Forms.Clipboard]::SetDataObject($previous,$true)}else{[Windows.Forms.Clipboard]::Clear()}}
    $readback=Wait-R18UiRead {
        $current=& $GetCaseScope
        if($current.workspaceId -cne $scope.workspaceId){throw 'R18_VISIBILITY_WORKSPACE_CHANGED'}
        $fresh=Get-R18ScopedUiField $scope $Area $Pattern 'Edit'
        if([intptr]$fresh.main.Current.NativeWindowHandle -ne $handle){throw 'R18_VISIBILITY_PRODUCT_WINDOW_CHANGED'}
        $actual=$fresh.field.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value
        if($actual -ceq $Value){[pscustomobject]@{field=$fresh.field.Current.Name;value=$actual}}
    } 'R18_EDIT_READBACK_DIFFERS' 4000
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');field=$readback.field;value=$readback.value}
}

function Get-R18ComboAccess($Scope,[string]$Area,[string]$Pattern) {
    $bound=Get-R18ScopedUiField $Scope $Area $Pattern 'ComboBox'
    $expand=$bound.field.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern)
    [pscustomobject]@{bound=$bound;provider=$expand;state=$expand.Current.ExpandCollapseState.ToString()}
}

function Read-R18OptionItems($Combo) {
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::ListItem)
    $items=@($Combo.field.FindAll([Windows.Automation.TreeScope]::Descendants,$condition))
    if(!$items.Count){
        # Chromium may expose a sibling popup. A different select cannot supply a match.
        $items=@($Combo.main.FindAll([Windows.Automation.TreeScope]::Descendants,$condition)|Where-Object {
            if($_.Current.IsOffscreen){return $false}
            $provider=$null
            if(!$_.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$provider)){return $false}
            $container=$provider.Current.SelectionContainer
            $null -ne $container -and [Windows.Automation.Automation]::Compare($container,$Combo.field)
        })
    }
    $items
}

function Wait-R18ChoiceItems($Scope,[string]$Area,[string]$Pattern,[scriptblock]$Accept,[scriptblock]$ReadScope,[switch]$Selection,[switch]$RequireUnique) {
    Wait-R18UiRead {
        $current=& $ReadScope
        if($current.workspaceId -cne $Scope.workspaceId){throw 'R18_VISIBILITY_WORKSPACE_CHANGED'}
        $combo=Get-R18ComboAccess $Scope $Area $Pattern
        if($combo.state -cne 'Expanded'){return}
        $items=@(Read-R18OptionItems $combo.bound)
        $matched=@(foreach($item in $items){
            $name=$item.Current.Name
            if(!$name -or !(& $Accept $name)){continue}
            if($Selection){
                $provider=$null
                $ready=$item.Current.IsEnabled -and $item.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$provider)
                [pscustomobject]@{name=$name;provider=$provider;ready=$ready}
            }else{[pscustomobject]@{name=$name}}
        })
        Set-R18ReadbackFacts @{uiOptionCount=$items.Count;uiMatchingOptions=$matched.Count}
        if($RequireUnique -and $matched.Count -gt 1){throw 'R18_OPTION_NOT_UNIQUE'}
        if($matched.Count -and (!$Selection -or $matched[0].ready)){
            [pscustomobject]@{options=$matched}
        }
    } 'R18_OPTIONS_NOT_READY'
}

function Set-R18Choice([string]$Field,[string]$Option,[string]$Area='', [scriptblock]$GetCaseScope={Assert-R18ActiveCase}) {
    $scope=Wait-R18UiRead $GetCaseScope 'R18_UI_SCOPE_TIMEOUT'
    $pattern='^'+[regex]::Escape($Field)+'\s*$'
    $combo=Wait-R18UiRead {Get-R18ComboAccess $scope $Area $pattern} 'R18_COMBO_UNAVAILABLE_BEFORE_SELECT'
    if($combo.state -ceq 'Collapsed'){$combo.provider.Expand()}
    elseif($combo.state -cne 'Expanded'){throw 'R18_COMBO_STATE_UNSUPPORTED'}
    $choice=Wait-R18ChoiceItems $scope $Area $pattern {param($Name) $Name -ceq $Option} $GetCaseScope -Selection -RequireUnique
    # A Select error may arrive after the UI accepted the action. Never replay.
    $choice.options[0].provider.Select()
    $null=Wait-R18UiRead {
        $current=& $GetCaseScope
        if($current.workspaceId -cne $scope.workspaceId){throw 'R18_VISIBILITY_WORKSPACE_CHANGED'}
        $fresh=Get-R18ScopedUiField $scope $Area $pattern 'ComboBox'
        $actual=$fresh.field.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value
        if($actual -ceq $Option){$true}
    } 'R18_OPTION_READBACK_DIFFERS'
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');field=$Field;option=$Option}
}

function Get-R18PolicyChoices {
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::CheckBox)
    foreach($box in (Get-R18Main).FindAll([Windows.Automation.TreeScope]::Descendants,$condition)){
        $toggle=$null
        if($box.Current.IsPassword -or !$box.TryGetCurrentPattern([Windows.Automation.TogglePattern]::Pattern,[ref]$toggle)){continue}
        [ordered]@{label=$box.Current.Name;state=$toggle.Current.ToggleState.ToString();enabled=$box.Current.IsEnabled}
    }
}

function Set-R18Check([string]$Pattern,[bool]$Checked,[string]$Area='',[scriptblock]$GetCaseScope={Assert-R18ActiveCase}) {
    $scope=& $GetCaseScope
    $main=Get-R18BoundMain $scope.product 'R18_VISIBILITY_PRODUCT_WINDOW_CHANGED'
    $root=if($Area){Get-R18Area $Area $main}else{$main}
    $box=Find-R18Element $root $Pattern CheckBox
    $toggle=$box.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern)
    $target=if($Checked){'On'}else{'Off'}
    $before=$toggle.Current.ToggleState.ToString()
    if($before -eq 'Indeterminate'){throw 'R18_CHECK_INDETERMINATE'}
    if($before -ne $target){$toggle.Toggle()}
    $timer=[Diagnostics.Stopwatch]::StartNew()
    do{
        $main=Get-R18BoundMain $scope.product 'R18_VISIBILITY_PRODUCT_WINDOW_CHANGED'
        $root=if($Area){Get-R18Area $Area $main}else{$main}
        $box=Find-R18Element $root $Pattern CheckBox
        $actual=$box.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern).Current.ToggleState.ToString()
        if($actual -eq $target){break}
        Start-Sleep -Milliseconds 100
    }while($timer.Elapsed.TotalSeconds -lt 4)
    if($actual -ne $target){throw 'R18_CHECK_READBACK_DIFFERS'}
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');field=$box.Current.Name;before=$before;after=$actual}
}

function Get-R18Table([string]$Name) {
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$Name)
    $matches=@((Get-R18Main).FindAll([Windows.Automation.TreeScope]::Descendants,$condition))
    if($matches.Count -ne 1){throw 'R18_TABLE_NOT_UNIQUE'}
    foreach($cell in $matches[0].FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)){
        $p=$cell.Current
        if($p.IsPassword -or !$p.ControlType -or !$p.Name){continue}
        [ordered]@{type=$p.ControlType.ProgrammaticName;name=$p.Name;id=$p.AutomationId}
    }
}

function Get-R18ViewUntil([scriptblock]$Predicate,[int]$Seconds=35) {
    $timer=[Diagnostics.Stopwatch]::StartNew()
    do{
        $view=Get-R18View
        if(& $Predicate $view){return $view}
        Start-Sleep -Milliseconds 500
    }while($timer.Elapsed.TotalSeconds -lt $Seconds)
    $view
}

function Get-R18GroupFields {
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Edit)
    foreach($field in (Get-R18Main).FindAll([Windows.Automation.TreeScope]::Descendants,$condition)){
        $p=$field.Current
        if($p.IsPassword -or $p.Name -notmatch '^([A-Za-z0-9_-]+:\d+) 分组$'){continue}
        [ordered]@{mentionId=$Matches[1];control=$p.Name;value=$field.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value}
    }
}

function Get-R18Options([string]$Field,[string]$Area='',[string]$RequiredPrefix='', [scriptblock]$GetCaseScope={Assert-R18ActiveCase}) {
    $scope=Wait-R18UiRead $GetCaseScope 'R18_UI_SCOPE_TIMEOUT'
    $pattern='^'+[regex]::Escape($Field)+'\s*$'
    $combo=Wait-R18UiRead {Get-R18ComboAccess $scope $Area $pattern} 'R18_COMBO_UNAVAILABLE_BEFORE_SELECT'
    $opened=$combo.state -ceq 'Collapsed'
    if($opened){$combo.provider.Expand()}
    elseif($combo.state -cne 'Expanded'){throw 'R18_COMBO_STATE_UNSUPPORTED'}
    $fault=$null
    try{
        $result=Wait-R18ChoiceItems $scope $Area $pattern {
            param($Name) !$RequiredPrefix -or $Name.StartsWith($RequiredPrefix,[StringComparison]::Ordinal)
        } $GetCaseScope -RequireUnique:([bool]$RequiredPrefix)
    }catch{$fault=$_;throw}
    finally{
        if($opened){
            try{
                $fresh=Wait-R18UiRead {Get-R18ComboAccess $scope $Area $pattern} 'R18_COMBO_CLOSE_BINDING_TIMEOUT'
                if($fresh.state -ceq 'Expanded'){$fresh.provider.Collapse()}
            }catch{if(!$fault){throw}}
        }
    }
    $result.options.name
}

function Get-R18TypedNodes($Root,$Type) {
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,$Type)
    $Root.FindAll([Windows.Automation.TreeScope]::Descendants,$condition)
}

function Get-R18RawChildren($Root) {
    $walker=[Windows.Automation.TreeWalker]::RawViewWalker
    for($child=$walker.GetFirstChild($Root);$child;$child=$walker.GetNextSibling($child)){$child}
}

function Get-R18ScopedText($Root) {
    (@(Get-R18RawChildren $Root | Where-Object {$_.Current.ControlType -eq [Windows.Automation.ControlType]::Text} |
        ForEach-Object {$_.Current.Name}) -join '')
}

function Get-R18ManualSelectionFacts($Area,[string]$Expected) {
    $statuses=@(Get-R18TypedNodes $Area ([Windows.Automation.ControlType]::StatusBar))
    $selection=@($statuses | ForEach-Object {Get-R18ScopedText $_} | Where-Object {$_ -cmatch '^已选\s*[0-9]+–[0-9]+$'})
    [ordered]@{selectionStatusCount=$selection.Count;matchingSelectionCount=@($selection | Where-Object {$_ -ceq $Expected}).Count}
}

function Get-R18ManualSourceFrame($Scope,$OriginalField=$null) {
    $bound=Get-R18ScopedUiField $Scope '选择原文并先看影响范围' '^原文选区$' 'Edit'
    if($OriginalField -and ![Windows.Automation.Automation]::Compare($OriginalField,$bound.field)){throw 'R18_SOURCE_CONTROL_CHANGED'}
    $snapshot=Get-R18VisibilitySnapshot $bound.field $bound.main
    $visible=$snapshot.target.offscreen -eq $false -and $snapshot.target.enabled -eq $true -and
        $snapshot.target.processId -eq $Scope.product.mainPid -and $snapshot.intersectsMeasuredClip
    [pscustomobject]@{field=$bound.field;main=$bound.main;offscreen=$snapshot.target.offscreen;visible=$visible}
}

function Test-R18ManualSourceFocus($Field,[intptr]$Handle) {
    $foregroundMatches=[R18Ui.Native]::GetForegroundWindow() -eq $Handle
    $focusedElement=[Windows.Automation.AutomationElement]::FocusedElement
    $focusMatches=$null -ne $focusedElement -and [Windows.Automation.Automation]::Compare($focusedElement,$Field)
    Set-R18ReadbackFacts @{sourceForegroundMatches=$foregroundMatches;sourceFocusMatches=$focusMatches}
    $foregroundMatches -and $focusMatches
}

function Wait-R18ManualSourceFocus($Scope,$Field,[intptr]$Handle,[int]$FocusBudgetMs=3000) {
    $null=Wait-R18UiRead {
        $focusFrame=Get-R18ManualSourceFrame $Scope $Field
        $focusObserved=Test-R18ManualSourceFocus $focusFrame.field $Handle
        Set-R18ReadbackFacts @{sourceVisible=$focusFrame.visible}
        if($focusFrame.visible -and $focusObserved){$true}
    } 'R18_SOURCE_NOT_FOCUSED' $FocusBudgetMs
}

function Get-R18ManualSourceRange($Field,[string]$Text) {
    $provider=$null
    $patternFound=$Field.TryGetCurrentPattern([Windows.Automation.TextPattern]::Pattern,[ref]$provider)
    Set-R18ReadbackFacts @{sourceTextPattern=$patternFound}
    if(!$patternFound){return}
    $document=$provider.DocumentRange
    if(!$document){return}
    $source=[string]$document.GetText(-1)
    $occurrences=[regex]::Matches($source,[regex]::Escape($Text))
    Set-R18ReadbackFacts @{sourceOccurrenceCount=$occurrences.Count}
    if(!$occurrences.Count){return}
    if($occurrences.Count -gt 1){throw 'R18_SOURCE_NEEDS_ONE_REAL_OCCURRENCE'}
    $range=$document.FindText($Text,$false,$false)
    $rangeMatches=$null -ne $range -and $range.GetText(-1) -ceq $Text
    Set-R18ReadbackFacts @{sourceRangeMatches=$rangeMatches}
    if(!$rangeMatches){throw 'R18_SOURCE_TEXT_RANGE_NOT_FOUND'}
    # React reports Unicode code points, while .NET string indices are UTF-16.
    $codePoint='[\uD800-\uDBFF][\uDC00-\uDFFF]|[\s\S]'
    $start=[regex]::Matches($source.Substring(0,$occurrences[0].Index),$codePoint).Count
    $characters=[regex]::Matches($Text,$codePoint).Count
    @{provider=$provider;range=$range;characters=$characters;status=('已选 '+$start+'–'+($start+$characters))}
}

function Select-R18SingleText([string]$Text) {
    if([string]::IsNullOrEmpty($Text)){throw 'R18_SOURCE_EMPTY_TARGET'}
    $scope=Wait-R18UiRead {Assert-R18ActiveCase} 'R18_UI_SCOPE_TIMEOUT'
    $initial=Wait-R18UiRead {Get-R18ManualSourceFrame $scope} 'R18_SOURCE_CONTROL_UNAVAILABLE'
    Set-R18ReadbackFacts @{sourceOffscreen=$initial.offscreen;sourceVisible=$initial.visible;sourceScrollRequested=$false}
    $field=$initial.field
    $handle=[intptr]$initial.main.Current.NativeWindowHandle
    if(!$initial.visible){
        $scroll=$null
        $scrollSupported=$field.TryGetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern,[ref]$scroll)
        Set-R18ReadbackFacts @{sourceScrollSupported=$scrollSupported}
        if(!$scrollSupported){throw 'R18_SOURCE_SCROLL_UNSUPPORTED'}
        Set-R18ReadbackFacts @{sourceScrollRequested=$true}
        try{$scroll.ScrollIntoView()}catch{throw 'R18_SOURCE_SCROLL_FAILED'}
        $null=Wait-R18UiRead {
            $scrolled=Get-R18ManualSourceFrame $scope $field
            Set-R18ReadbackFacts @{sourceVisible=$scrolled.visible}
            if($scrolled.visible){$true}
        } 'R18_SOURCE_NOT_VISIBLE' 3000
    }
    try{
        [void][R18Ui.Native]::SetForegroundWindow($handle)
        $field.SetFocus()
    }catch{throw 'R18_SOURCE_FOCUS_FAILED'}
    Wait-R18ManualSourceFocus $scope $field $handle
    $selection=Wait-R18UiRead {
        $sourceFrame=Get-R18ManualSourceFrame $scope $field
        Get-R18ManualSourceRange $sourceFrame.field $Text
    } 'R18_SOURCE_TEXT_NOT_READY'
    if((Assert-R18ActiveCase).workspaceId -cne $scope.workspaceId){throw 'R18_VISIBILITY_WORKSPACE_CHANGED'}
    if(!(Test-R18ManualSourceFocus $field $handle)){throw 'R18_SOURCE_NOT_FOCUSED'}
    try{$selection.range.Select()}catch{throw 'R18_SELECTION_SELECT_FAILED'}

    Set-R18StepPhase 'manual-readback'
    $null=Wait-R18UiRead {
        $ranges=@($selection.provider.GetSelection())
        $matchesText=$ranges.Count -eq 1 -and $ranges[0].GetText(-1) -ceq $Text
        Set-R18ReadbackFacts @{selectionRangeCount=$ranges.Count;textSelectionMatches=$matchesText}
        if($matchesText){$true}
    } 'R18_SELECTION_READBACK_DIFFERS' 3000
    # A modifier notification lets Chromium dispatch React onSelect without changing the range.
    if(!(Test-R18ManualSourceFocus $field $handle)){throw 'R18_SOURCE_NOT_FOCUSED'}
    try{
        [R18Ui.Native]::keybd_event(0x10,0,0,[uintptr]::Zero)
        [R18Ui.Native]::keybd_event(0x10,0,2,[uintptr]::Zero)
    }catch{throw 'R18_REACT_SELECTION_NOTIFY_FAILED'}
    $null=Wait-R18UiRead {
        $statusFacts=Get-R18ManualSelectionFacts (Get-R18Area '选择原文并先看影响范围' (Get-R18Main)) $selection.status
        Set-R18ReadbackFacts $statusFacts
        if($statusFacts.selectionStatusCount -gt 1){throw 'R18_REACT_SELECTION_READBACK_AMBIGUOUS'}
        if($statusFacts.matchingSelectionCount -eq 1){$true}
    } 'R18_REACT_SELECTION_READBACK_DIFFERS' 3000
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');characters=$selection.characters;selectionStatus=$selection.status}
}

function Get-R18ManualHeadings($Area,[string]$HeadingPattern) {
    Get-R18TypedNodes $Area ([Windows.Automation.ControlType]::Text) |
        Where-Object {$_.Current.Name -cmatch $HeadingPattern}
}

function Get-R18ManualAlertCount($Area) {
    # Chromium exposes role=alert as a Text container with an unnamed value.
    # Count roles inside the workbench without reading the message contents.
    @(Get-R18TypedNodes $Area ([Windows.Automation.ControlType]::Text) | Where-Object {
        $_.Current.LocalizedControlType -in '警报','alert'
    }).Count
}

function Get-R18ManualSectionSiblings($Heading) {
    $walker=[Windows.Automation.TreeWalker]::RawViewWalker
    for($node=$walker.GetNextSibling($Heading);$node;$node=$walker.GetNextSibling($node)){
        if($node.Current.ControlType -eq [Windows.Automation.ControlType]::Text -and
            $node.Current.Name -cmatch '^规则（|^组合后的草稿$'){break}
        $node
    }
}

function Get-R18ManualRuleRows($Area) {
    $headings=@(Get-R18ManualHeadings $Area '^规则（[0-9]+ 条，在效 [0-9]+ 条）$')
    if($headings.Count -ne 1){return}
    $parts=@(Get-R18ManualSectionSiblings $headings[0])
    if($parts.Count -lt 2 -or $parts[0].Current.ControlType -ne [Windows.Automation.ControlType]::Group -or
        (Get-R18ScopedText $parts[0]) -cnotmatch '^规则清单里只有坐标与摘要：' -or
        $parts[1].Current.ControlType -ne [Windows.Automation.ControlType]::List){return}
    foreach($item in (Get-R18RawChildren $parts[1])){
        if($item.Current.ControlType -ne [Windows.Automation.ControlType]::ListItem){continue}
        # A ListItem may have an empty accessible Name. Its DOM spans are
        # separate Text siblings, and the revoke button is a separate control.
        $texts=@(Get-R18RawChildren $item | Where-Object {$_.Current.ControlType -eq [Windows.Automation.ControlType]::Text} |
            ForEach-Object {$_.Current.Name})
        $ids=@($texts | Where-Object {$_ -cmatch '^rule-[0-9]{6}$'})
        $summaries=@($texts | Where-Object {$_ -cmatch '^仅本处\s*·'})
        if($ids.Count -eq 1 -and $summaries.Count -eq 1){
            @{id=$ids[0];text=$summaries[0];element=$item;
                withdrawn=(@($texts | Where-Object {$_ -cmatch '^已撤销（第 [0-9]+ 条记录）$'}).Count -gt 0)}
        }
    }
}

function Find-R18ManualWithdrawal($Root,[string]$RuleId) {
    $ruleRows=@(Get-R18ManualRuleRows $Root | Where-Object {$_.id -ceq $RuleId})
    $facts=[ordered]@{ruleRowCount=$ruleRows.Count;withdrawButtonCount=0;ruleAlreadyWithdrawn=$false;withdrawEnabled=$false}
    $target=$null
    if($ruleRows.Count -eq 1){
        $facts.ruleAlreadyWithdrawn=$ruleRows[0].withdrawn
        $buttons=@(Get-R18TypedNodes $ruleRows[0].element ([Windows.Automation.ControlType]::Button) |
            Where-Object {!$_.Current.IsPassword -and $_.Current.Name -ceq '撤销这一条'})
        $facts.withdrawButtonCount=$buttons.Count
        $facts.withdrawEnabled=$buttons.Count -eq 1 -and $buttons[0].Current.IsEnabled
        if($facts.withdrawEnabled -and !$facts.ruleAlreadyWithdrawn){$target=$buttons[0]}
    }
    @{facts=$facts;target=$target}
}

function Revoke-R18ManualRule([string]$RuleId,[string]$ActionId) {
    if($RuleId -cnotmatch '^rule-\d{6}$'){throw 'R18_CURRENT_MANUAL_RULE_NOT_UNIQUE'}
    $area='选择原文并先看影响范围'
    $findRule={param($Root,$NamePattern)
        Set-R18StepPhase 'manual-readback'
        $candidate=Find-R18ManualWithdrawal $Root $RuleId
        Set-R18ReadbackFacts $candidate.facts
        if(!$candidate.target){throw 'R18_MANUAL_RULE_READBACK'}
        $candidate.target
    }
    Invoke-R18Button '^撤销这一条$' $ActionId $area -ExpectedPage '03' -FindTargets $findRule -IntentControl ('撤销规则 '+$RuleId) -BeforeInvoke {
        $actorMatches=(Read-R18FieldValue '操作人标识' $area 'Edit') -ceq 'WB08-final-001'
        Set-R18ReadbackFacts @{actorMatches=$actorMatches}
        if(!$actorMatches){throw 'R18_ACTOR_CHANGED_BEFORE_SUBMIT'}
    }
}

. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'round-bindings.ps1'))))


function Wait-R18Step03Button($Scope,[string]$Name,[ValidateSet('Strict','BeforeGroup','AfterGroup','Final')][string]$ReviewPhase='Strict') {
    $timer=[Diagnostics.Stopwatch]::StartNew()
    while ($timer.ElapsedMilliseconds -lt 35000) {
        $view=Get-R18View
        Assert-R18ViewScope $view $Scope
        $diagnostic=Get-R18ReviewDiagnosticState $view $Scope $ReviewPhase
        $buttons=@($view.rows | Where-Object { $_.type -ceq 'Button' -and $_.name -ceq $Name })
        if ($buttons.Count -gt 1) { throw 'R18_STEP03_BUTTON_NOT_UNIQUE' }
        $pageReady=$true
        if ($ReviewPhase -cne 'Strict') {
            $panels=@($view.rows | Where-Object { $_.type -ceq 'Group' -and $_.name -ceq '逐项核对替换建议' })
            if ($panels.Count -gt 1) { throw 'R18_REVIEW_PANEL_NOT_UNIQUE' }
            $pageReady=$panels.Count -eq 1
        }
        $busy=@($view.rows | Where-Object {
            $_.type -ceq 'Text' -and $_.name -match '^正在处理复核操作|^正在读取本案(?:件)?|^其他步骤正在运行'
        })
        $remaining=35000-$timer.ElapsedMilliseconds
        if ($remaining -le 0) { break }
        $finalReady=$ReviewPhase -cne 'Final' -or ($diagnostic -ceq 'CLEAR' -and @($view.rows | Where-Object {
            $_.type -ceq 'Text' -and $_.id -ceq 'review-title' -and $_.name -ceq '复核进度'
        }).Count -eq 1)
        if ($pageReady -and $finalReady -and $buttons.Count -eq 1 -and $buttons[0].enabled -is [bool] -and $buttons[0].enabled -and !$busy.Count) {
            return $view
        }
        Start-Sleep -Milliseconds ([int][Math]::Min(200,$remaining))
    }
    throw 'R18_STEP03_BUTTON_WAIT_TIMEOUT'
}
