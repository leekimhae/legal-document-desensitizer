Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

# Definitions only. Missing UIA measurements stay unavailable rather than
# becoming synthetic zero rectangles or successful positioning claims.
function Get-R18VisibilitySnapshot($Target,$Main,[scriptblock]$GetParent={param($Element) [Windows.Automation.TreeWalker]::RawViewWalker.GetParent($Element)}) {
    $rect={param($Element)
        try {
            $r=$Element.Current.BoundingRectangle
            foreach($n in @($r.X,$r.Y,$r.Width,$r.Height)){if($null -eq $n -or [double]::IsNaN([double]$n) -or [double]::IsInfinity([double]$n)){throw 'NONFINITE_RECTANGLE'}}
            if($r.Width -le 0 -or $r.Height -le 0){throw 'EMPTY_RECTANGLE'}
            [ordered]@{status='available';x=[double]$r.X;y=[double]$r.Y;width=[double]$r.Width;height=[double]$r.Height}
        } catch {[ordered]@{status='unavailable';reason=$_.Exception.Message}}
    }
    $targetState=[ordered]@{status='unavailable';name=$null;enabled=$null;offscreen=$null;focused=$null;processId=$null;bounds=@{status='unavailable';reason='TARGET_NOT_AVAILABLE'};runtimeId=@{status='unavailable';reason='TARGET_NOT_AVAILABLE'}}
    if($null -ne $Target){
        try {$p=$Target.Current;$targetState.status='available';$targetState.name=$p.Name;$targetState.enabled=$p.IsEnabled;$targetState.offscreen=$p.IsOffscreen;$targetState.focused=$p.HasKeyboardFocus;$targetState.processId=$p.ProcessId;$targetState.bounds=& $rect $Target}
        catch {$targetState.reason=$_.Exception.Message}
        try {$targetState.runtimeId=@{status='available';value=@($Target.GetRuntimeId())}}catch{$targetState.runtimeId=@{status='unavailable';reason=$_.Exception.Message}}
    }
    $mainState=[ordered]@{bounds=(& $rect $Main);processId=$null;handle=$null}
    $foreground=[ordered]@{status='unavailable';reason='NATIVE_FOREGROUND_NOT_AVAILABLE';handle=$null;matchesMain=$null}
    try {$mainState.processId=$Main.Current.ProcessId;$mainState.handle=([intptr]$Main.Current.NativeWindowHandle).ToInt64();$fg=[R18Ui.Native]::GetForegroundWindow().ToInt64();$foreground=@{status='available';handle=$fg;matchesMain=($fg -eq $mainState.handle)}}catch{$foreground.reason=$_.Exception.Message}
    $readPercent={param($ScrollPattern,[string]$Property)
        try {
            # Invoke the adapter getter as a method so PowerShell cannot silently
            # replace a throwing CLR property accessor with a null measurement.
            $currentProperty=$ScrollPattern.PSObject.Properties['Current']
            if($null -eq $currentProperty){return [ordered]@{status='unavailable';value=$null;reason='SCROLL_CURRENT_UNAVAILABLE'}}
            $state=$currentProperty.GetType().GetProperty('Value').GetValue($currentProperty,$null)
            if($null -eq $state -or $null -eq $state.PSObject.Properties[$Property]){return [ordered]@{status='unavailable';value=$null;reason='SCROLL_PERCENT_PROPERTY_UNAVAILABLE'}}
            $axisProperty=$state.PSObject.Properties[$Property]
            $raw=$axisProperty.GetType().GetProperty('Value').GetValue($axisProperty,$null)
            if($null -eq $raw){return [ordered]@{status='unavailable';value=$null;reason='SCROLL_PERCENT_NULL'}}
            if($raw -isnot [double] -and $raw -isnot [single] -and $raw -isnot [decimal] -and $raw -isnot [int] -and $raw -isnot [long]){return [ordered]@{status='unavailable';value=$null;reason='SCROLL_PERCENT_NOT_NUMERIC';observedType=$raw.GetType().FullName}}
            $number=[double]$raw
            if([double]::IsNaN($number) -or [double]::IsInfinity($number)){return [ordered]@{status='unavailable';value=$null;reason='SCROLL_PERCENT_NONFINITE';observed=$number.ToString([Globalization.CultureInfo]::InvariantCulture)}}
            if($number -ne -1 -and ($number -lt 0 -or $number -gt 100)){return [ordered]@{status='unavailable';value=$null;reason='SCROLL_PERCENT_OUT_OF_RANGE';observed=$number}}
            [ordered]@{status='available';value=$number;reason=$null}
        }catch{[ordered]@{status='unavailable';value=$null;reason=('SCROLL_PERCENT_READ_EXCEPTION: '+$_.Exception.Message)}}
    }
    $viewport=[ordered]@{status='unavailable';containerObserved=$false;reason='SCROLL_CONTAINER_NOT_FOUND';bounds=@{status='unavailable';reason='SCROLL_CONTAINER_NOT_FOUND'};horizontalPercent=@{status='unavailable';value=$null;reason='SCROLL_CONTAINER_NOT_FOUND'};verticalPercent=@{status='unavailable';value=$null;reason='SCROLL_CONTAINER_NOT_FOUND'}}
    $ancestor=$Target
    for($i=0;$i -lt 32 -and $null -ne $ancestor;$i++){
        try {
            $pattern=[object]$null
            if($ancestor.TryGetCurrentPattern([Windows.Automation.ScrollPattern]::Pattern,[ref]$pattern)){
                $bounds=& $rect $ancestor
                $viewport=[ordered]@{status=$bounds.status;containerObserved=$true;controlType=$null;automationId=$null;className=$null;bounds=$bounds;horizontalPercent=@{status='unavailable';value=$null;reason='NOT_READ'};verticalPercent=@{status='unavailable';value=$null;reason='NOT_READ'}}
                try {$p=$ancestor.Current;$viewport.controlType=$p.ControlType.ProgrammaticName;$viewport.automationId=$p.AutomationId;$viewport.className=$p.ClassName}catch{$viewport.metadataError=$_.Exception.Message}
                # Axis failures do not discard the independently measured clip.
                $viewport.horizontalPercent=& $readPercent $pattern 'HorizontalScrollPercent'
                $viewport.verticalPercent=& $readPercent $pattern 'VerticalScrollPercent'
                break
            }
            $ancestor=& $GetParent $ancestor
        }catch{$viewport.reason=$_.Exception.Message;break}
    }
    $clip=if($viewport.containerObserved){$viewport.bounds}else{$mainState.bounds}
    $intersects=$false
    if($targetState.bounds.status -ceq 'available' -and $clip.status -ceq 'available'){
        $b=$targetState.bounds;$intersects=([Math]::Min($b.x+$b.width,$clip.x+$clip.width)-[Math]::Max($b.x,$clip.x) -gt 0 -and [Math]::Min($b.y+$b.height,$clip.y+$clip.height)-[Math]::Max($b.y,$clip.y) -gt 0)
    }
    $available=$targetState.status -ceq 'available' -and $targetState.enabled -is [bool] -and $targetState.enabled -and $targetState.offscreen -is [bool] -and !$targetState.offscreen -and $targetState.focused -is [bool] -and $targetState.focused -and $intersects -and $targetState.processId -eq $mainState.processId -and $foreground.status -ceq 'available' -and $foreground.matchesMain
    [ordered]@{target=$targetState;main=$mainState;viewport=$viewport;clipSource=$(if($viewport.containerObserved){'nearest-scroll-container'}else{'main-window-bounds'});intersectsMeasuredClip=$intersects;foreground=$foreground;available=[bool]$available}
}

function Resolve-R18VisibleButton(
    [Parameter(Mandatory)][string]$Pattern,
    [scriptblock]$GetRoot={Get-R18Main},
    [scriptblock]$FindTarget={param($Root,$NamePattern)
        @($Root.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)|Where-Object {
            try {!$_.Current.IsPassword -and $_.Current.ControlType.ProgrammaticName -ceq 'ControlType.Button' -and $_.Current.Name -match $NamePattern}catch{$false}
        })
    },
    [ValidateRange(0,3)][int]$MaxAttempts=2,
    [ValidateRange(1,5000)][int]$BudgetMs=2500,
    [bool]$RequireScrollIntoView=$true
) {
    $clock=[Diagnostics.Stopwatch]::StartNew();$attempts=[Collections.Generic.List[object]]::new();$reacquires=0;$element=$null;$snapshot=$null;$count=0;$reason='POSITION_NOT_READY';$scrollAttempted=$false;$scrollReturned=$false;$focusReturned=$false
    $acquire={
        try {
            $root=& $GetRoot;$found=@(& $FindTarget $root $Pattern)
            [pscustomobject]@{root=$root;found=$found;unavailable=$false}
        }catch{
            $problem=$_.Exception;$positioning=$false
            while($null-ne$problem){
                if($problem -is [Windows.Automation.ElementNotAvailableException] -or $problem.Message -match 'R[0-9]+_(?:AREA_COUNT=|MAIN_WINDOW_COUNT=|PRODUCT_WINDOW_PROCESS_NOT_FOUND|VISIBILITY_PRODUCT_WINDOW_CHANGED|VISIBILITY_EXPECTED_PAGE(?:02|03)|DIFFERENT_PRODUCT_WINDOW|MANUAL_RULE_(?:NOT_UNIQUE|ROW_NOT_FOUND))'){$positioning=$true;break}
                $problem=$problem.InnerException
            }
            if(!$positioning){throw}
            [pscustomobject]@{root=$null;found=@();unavailable=$true;reason=$_.Exception.Message}
        }
    }
    for($attempt=0;$attempt -le $MaxAttempts;$attempt++){
        $a=& $acquire;$reacquires++
        if($a.unavailable){$reason=$a.reason;$snapshot=@{status='unavailable';available=$false;reason=$reason};$attempts.Add(@{method='reacquire';result='unavailable';reason=$reason});break}
        $count=$a.found.Count;$element=if($count -eq 1){$a.found[0]}else{$null};$snapshot=Get-R18VisibilitySnapshot $element $a.root
        $candidates=@(if($count -gt 1){$a.found|Select-Object -First 5|ForEach-Object {Get-R18VisibilitySnapshot $_ $a.root}})
        $attempts.Add([ordered]@{method='reacquire';attempt=$attempt;result='observed';count=$count;elapsedMs=$clock.ElapsedMilliseconds;snapshot=$snapshot;candidates=$candidates})
        if($count -ne 1){$reason='TARGET_COUNT_'+$count;break}
        if($snapshot.target.enabled -isnot [bool] -or !$snapshot.target.enabled){$reason='TARGET_DISABLED_OR_UNAVAILABLE';break}
        if($attempt -eq $MaxAttempts -or $clock.ElapsedMilliseconds -ge $BudgetMs){
            $sequence=$focusReturned -and $(if($RequireScrollIntoView){$scrollReturned}else{$scrollAttempted})
            $reason=if($snapshot.available -and ($MaxAttempts -eq 0 -or $sequence)){'READY'}elseif($clock.ElapsedMilliseconds -ge $BudgetMs){'POSITION_BUDGET_EXHAUSTED'}else{'POSITION_NOT_READY'}
            break
        }
        # Every positioning attempt requests ScrollIntoView, including an
        # already-visible target; final read-only checks use MaxAttempts=0.
        if($attempt -lt $MaxAttempts){
            $item=[ordered]@{method='ScrollItemPattern.ScrollIntoView';supported=$false;result='unsupported';elapsedMs=$clock.ElapsedMilliseconds}
            $scrollAttempted=$true
            try {$scroll=[object]$null;if($element.TryGetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern,[ref]$scroll)){$item.supported=$true;$scroll.ScrollIntoView();$item.result='returned'}}catch{$item.result='exception';$item.error=$_.Exception.Message}
            if($item.result -ceq 'returned'){$scrollReturned=$true}
            $attempts.Add($item)
            $a=& $acquire;$reacquires++
            if($a.unavailable){$reason=$a.reason;$snapshot=@{status='unavailable';available=$false;reason=$reason};$attempts.Add(@{method='reacquire-after-scroll';result='unavailable';reason=$reason});break}
            $count=$a.found.Count;$element=if($count -eq 1){$a.found[0]}else{$null};$snapshot=Get-R18VisibilitySnapshot $element $a.root
            $attempts.Add([ordered]@{method='reacquire-after-scroll';count=$count;result='observed';elapsedMs=$clock.ElapsedMilliseconds;snapshot=$snapshot})
            if($count -ne 1){$reason='TARGET_COUNT_'+$count;break}
            if(($RequireScrollIntoView -and $item.result -cne 'returned') -or $item.result -ceq 'exception'){$reason='SCROLL_INTO_VIEW_'+$item.result.ToUpperInvariant();break}
        }
        $focus=[ordered]@{method='SetFocus';supported=$true;result='not-attempted';elapsedMs=$clock.ElapsedMilliseconds}
        try {[void][R18Ui.Native]::SetForegroundWindow([intptr]$a.root.Current.NativeWindowHandle);$element.SetFocus();$focus.result='returned'}catch{$focus.result='exception';$focus.error=$_.Exception.Message}
        $attempts.Add($focus)
        if($focus.result -cne 'returned'){$reason='FOCUS_NOT_RETURNED';break}
        $focusReturned=$true
        if($clock.ElapsedMilliseconds -lt $BudgetMs){Start-Sleep -Milliseconds 80}
        $a=& $acquire;$reacquires++
        if($a.unavailable){$reason=$a.reason;$snapshot=@{status='unavailable';available=$false;reason=$reason};$attempts.Add(@{method='reacquire-after-focus';result='unavailable';reason=$reason});break}
        $count=$a.found.Count;$element=if($count -eq 1){$a.found[0]}else{$null};$snapshot=Get-R18VisibilitySnapshot $element $a.root
        $attempts.Add([ordered]@{method='reacquire-after-focus';count=$count;result='observed';elapsedMs=$clock.ElapsedMilliseconds;snapshot=$snapshot})
        if($count -ne 1){$reason='TARGET_COUNT_'+$count;break}
        if($snapshot.available){$reason='READY';break}
        if($clock.ElapsedMilliseconds -ge $BudgetMs){break}
    }
    $sequence=$focusReturned -and $(if($RequireScrollIntoView){$scrollReturned}else{$scrollAttempted})
    $ready=$reason -ceq 'READY' -and $count -eq 1 -and $snapshot.available -and ($MaxAttempts -eq 0 -or $sequence)
    $diagnostic=[ordered]@{status=$(if($ready){'READY'}else{'BLOCKED'});targetPattern=$Pattern;canInvoke=[bool]$ready;submitted=$false;policyValidationPassed=$false;reason=$reason;elapsedMs=$clock.ElapsedMilliseconds;reacquireCount=$reacquires;scrollAttempted=$scrollAttempted;scrollReturned=$scrollReturned;focusReturned=$focusReturned;readOnlyCheck=($MaxAttempts -eq 0);attempts=@($attempts);snapshot=$snapshot}
    # No AutomationElement/Pattern escapes the call stack. Only measured data
    # may be persisted or returned through the host bridge.
    [pscustomobject]@{status=$diagnostic.status;canInvoke=[bool]$ready;diagnostic=$diagnostic}
}
function Get-R18Windows {
    $productExe = Join-Path $Install 'runtime\electron\electron.exe'
    $productProcesses = @(Get-Process -Name electron -ErrorAction SilentlyContinue | Where-Object {
        try { $_.Path -eq $productExe } catch { $false }
    } | Select-Object -ExpandProperty Id)
    if (-not $productProcesses.Count) {throw 'R4_PRODUCT_WINDOW_PROCESS_NOT_FOUND'}
    $root = [System.Windows.Automation.AutomationElement]::RootElement
    foreach($window in $root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)) {
        if ($productProcesses -contains $window.Current.ProcessId) { $window }
    }
}

function Get-R18Main {
    $windows = @(Get-R18Windows | Where-Object {$_.Current.ClassName -eq 'Chrome_WidgetWin_1' -and $_.Current.Name})
    if ($windows.Count -ne 1) {throw "R4_MAIN_WINDOW_COUNT=$($windows.Count)"}
    return $windows[0]
}

function Get-R18Dialog([string]$Title) {
    if (!$life.active -or !$life.anchor) {throw 'R18_NATIVE_DIALOG_SCOPE'}
    $dialog = Read-R18OwnedCreateDialog $Title $life.anchor.mainPid ([intptr]$life.anchor.handle)
    if (!$dialog) {throw 'R4_DIALOG_COUNT=0'}
    $dialog
}

function Get-R18Tree([string]$DialogTitle='', [int]$Limit=450, $MainWindow=$null) {
    $win = if ($DialogTitle) {Get-R18Dialog $DialogTitle} elseif ($MainWindow) {$MainWindow} else {Get-R18Main}
    $windows = if ($DialogTitle -or $MainWindow) {@($win)} else {@(Get-R18Windows)}
    $elements = @($win.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition))
    $rows = @(foreach ($element in $elements) {
        try {
            $props=$element.Current
            if ($props.IsPassword -or !$props.ControlType -or !$props.ControlType.ProgrammaticName) {continue}
            $type=$props.ControlType.ProgrammaticName.Replace('ControlType.','')
            if (!$props.Name -and !$props.AutomationId -and $type -notin 'Edit','Document','Window') {continue}
            [ordered]@{name=$props.Name;type=$type;id=$props.AutomationId;className=$props.ClassName;enabled=$props.IsEnabled;offscreen=$props.IsOffscreen}
        } catch [System.Windows.Automation.ElementNotAvailableException] {continue}
    })
    [ordered]@{utc=[DateTime]::UtcNow.ToString('o');windows=@($windows | ForEach-Object {
        [ordered]@{name=$_.Current.Name;className=$_.Current.ClassName;pid=$_.Current.ProcessId;handle=$_.Current.NativeWindowHandle}
    });count=$rows.Count;elements=@($rows|Select-Object -First $Limit)}
}

function Test-R18TransientUiRead($Record,[switch]$RetryBusyCom) {
    $exception=$Record.Exception
    for($depth=0;$null -ne $exception -and $depth -lt 16;$depth++){
        if($exception -is [System.Windows.Automation.ElementNotAvailableException] -or
            ($exception -is [Runtime.InteropServices.COMException] -and $exception.HResult -eq -2147220991) -or
            $exception.Message -cmatch '^(?:(?:R4_CONTROL_COUNT|R18_AREA_COUNT)=0|R18_UI_TREE_EMPTY)$'){return $true}
        # RPC_E_CALL_REJECTED, RPC_E_RETRY and RPC_E_SERVERCALL_RETRYLATER.
        if($RetryBusyCom -and $exception -is [Runtime.InteropServices.COMException] -and
            $exception.HResult -in (0x80010001,0x80010109,0x8001010A)){return $true}
        $exception=$exception.InnerException
    }
    $false
}

function Wait-R18UiRead([Alias('Read')][scriptblock]$UiReadProbe,[Alias('Code')][string]$UiReadTimeoutCode,
    [Alias('Milliseconds')][int]$UiReadBudgetMs=5000,[switch]$RetryBusyCom) {
    # The callback must only observe. In particular, it must never scroll,
    # focus, expand/collapse, select, type, or invoke a control.
    # PowerShell 5.1 can resolve callback variables through this frame.
    $uiReadTimer=[Diagnostics.Stopwatch]::StartNew()
    $uiReadAttempts=0
    $uiReadTransient=0
    try{
        do{
            $uiReadAttempts++
            try{
                $uiReadSample=& $UiReadProbe
                if($null -ne $uiReadSample){return $uiReadSample}
            }catch{
                if(!(Test-R18TransientUiRead $_ -RetryBusyCom:$RetryBusyCom)){throw}
                $uiReadTransient++
            }
            $uiReadRemaining=$UiReadBudgetMs-$uiReadTimer.ElapsedMilliseconds
            if($uiReadRemaining -gt 0){Start-Sleep -Milliseconds ([Math]::Min(100,$uiReadRemaining))}
        }while($uiReadTimer.ElapsedMilliseconds -lt $UiReadBudgetMs)
        throw $UiReadTimeoutCode
    }finally{
        Set-R18ReadbackFacts @{uiReadAttempts=$uiReadAttempts;uiTransientReads=$uiReadTransient}
    }
}

function Find-R18Element($Window, [string]$NamePattern, [string]$Type='', [string]$AutomationId='',
    [switch]$RequireComplete, [switch]$IncludePassword) {
    $condition=[System.Windows.Automation.Condition]::TrueCondition
    if($Type){
        $controlType=[System.Windows.Automation.ControlType]::$Type
        $condition=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty,$controlType)
    }
    $all = $Window.FindAll([System.Windows.Automation.TreeScope]::Descendants,$condition)
    $found = @(foreach ($el in $all) {
        try {
            $p = $el.Current
            if ((!$IncludePassword -and $p.IsPassword) -or ($Type -and $p.ControlType.ProgrammaticName -ne "ControlType.$Type")) {continue}
            if ($AutomationId -and $p.AutomationId -cne $AutomationId) {continue}
            if ($p.Name -match $NamePattern -and $p.IsEnabled) {$el}
        } catch {
            if(!(Test-R18TransientUiRead $_)){throw}
            # An incomplete walk cannot prove the remaining match was unique.
            if($RequireComplete){throw}
        }
    })
    if ($found.Count -ne 1) {throw "R4_CONTROL_COUNT=$($found.Count)"}
    return $found[0]
}

function Send-R18Key($Window,$Element,[byte]$Key) {
    $hwnd=[intptr]$Window.Current.NativeWindowHandle
    [void][R18Ui.Native]::SetForegroundWindow($hwnd)
    $Element.SetFocus()
    $fg=[R18Ui.Native]::GetForegroundWindow()
    if ($fg -ne $hwnd) {throw 'R4_FOREGROUND_WINDOW_MISMATCH'}
    $focused=[System.Windows.Automation.AutomationElement]::FocusedElement
    if (![System.Windows.Automation.Automation]::Compare($focused,$Element)) {throw 'R4_FOCUSED_CONTROL_MISMATCH'}
    [R18Ui.Native]::keybd_event($Key,0,0,[uintptr]::Zero)
    [R18Ui.Native]::keybd_event($Key,0,2,[uintptr]::Zero)
}

function Invoke-R18Control([string]$NamePattern,[string]$Type='Button',[string]$DialogTitle='',[string]$AutomationId='') {
    $win = if ($DialogTitle) {Get-R18Dialog $DialogTitle} else {Get-R18Main}
    $el = Find-R18Element $win $NamePattern $Type $AutomationId
    $name = $el.Current.Name
    if ($name -match '^解析全部待处理') {throw 'USE_START_R4_BATCH_ONCE'}
    $key = if ($Type -eq 'Button') {[byte]32} else {[byte]13}
    Send-R18Key $win $el $key
    [ordered]@{utc=[DateTime]::UtcNow.ToString('o');action='activate';name=$name}
}

function Set-R18Field([string]$NamePattern,[string]$Value,[string]$DialogTitle='',[string]$AutomationId='') {
    $win = if ($DialogTitle) {Get-R18Dialog $DialogTitle} else {Get-R18Main}
    $el = Find-R18Element $win $NamePattern Edit $AutomationId
    $pattern = $el.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    $pattern.SetValue($Value)
    if ($pattern.Current.Value -cne $Value) {throw 'R4_FIELD_VALUE_READBACK_MISMATCH'}
    [ordered]@{utc=[DateTime]::UtcNow.ToString('o');action='set-field';field=$el.Current.Name;characters=$Value.Length}
}

