function Get-R18ParseStepFault($Record,[string]$Stage,$Progress){
    if($Stage -cnotin 'parse','observe-parse','settled','parse-evidence','negative-parse','observe-negative'){
        throw 'R18_PARSE_FAULT_SCOPE'
    }
    $phase=$Progress.phase
    if($phase -cnotin 'request','binding','position','intent','invoke','live-signal','nav-01','wait-01','nav-02','wait-02','receipt'){
        $phase='request'
    }
    $fault=Get-R18StepFault $Record $Stage
    $fault.phase=$phase
    $fault.code='R18_'+$Stage.ToUpperInvariant().Replace('-','_')+'_'+$phase.ToUpperInvariant().Replace('-','_')+'_FAILED'
    if($Stage -ceq 'parse' -and $phase -ceq 'live-signal' -and $Progress.liveSignalDiagnostics){
        $fault.liveSignalDiagnostics=$Progress.liveSignalDiagnostics
    }
    if($Stage -ceq 'parse' -and $phase -cin 'wait-01','wait-02' -and $Progress.pageWaitDiagnostics.timedOut){
        $fault.pageWaitDiagnostics=$Progress.pageWaitDiagnostics
    }
    $fault
}

function Get-R18ParseStatusKind([string]$Name,[string]$Type){
    if($Type -cnotin 'Text','Group','StatusBar','Pane','Custom'){return}
    if($Name -cmatch '^\s*正在\s*批量\s*解析(?:\s*$|[；;。](?:\s*$|\s*切换页面后任务仍会继续(?=$|[\s。]))|\s+已处理(?=$|\s))'){
        return 'running'
    }
    if($Name -cmatch '^\s*(正在停止并回收|本批解析已结束|本批异常停止|本批已停止)'){return 'terminal'}
}

function Get-R18ParsePage([ValidateSet('01','02')][string]$Page){
    if($Page -ceq '01'){
        return @{heading='导入案件材料';link='^添加材料(?:\s*添加待处理的案件文件)?$'}
    }
    @{heading='批量解析案件材料';link='^自动解析(?:\s*点击开始，本机处理)?$'}
}

function Read-R18ParseView {
    $main=Get-P3LiveGui $config $life.pin $life.anchor.handle $sid $windowApi
    $items=$main.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)
    if($items.Count -gt 2400){throw 'R18_PARSE_TREE_LIMIT'}
    $importPage=Get-R18ParsePage '01'
    $parsePage=Get-R18ParsePage '02'
    $elements=@(foreach($item in $items){
        $current=$item.Current
        if($current.IsPassword -or $current.ProcessId -ne $life.anchor.mainPid){continue}
        $name=$current.Name
        if(!$name){continue}
        $type=$current.ControlType.ProgrammaticName.Replace('ControlType.','')
        $offscreen=$current.IsOffscreen
        if($offscreen){
            $bindingMarker=$name -cin $importPage.heading,$parsePage.heading -or $name -cmatch '^工作区编号[：:][a-f0-9-]{36}$'
            $navLink=$type -ceq 'Hyperlink' -and ($name -cmatch $importPage.link -or $name -cmatch $parsePage.link)
            $batchButton=$type -ceq 'Button' -and $name -cmatch '^(停止本批解析|解析全部待处理[（(]6[）)])$'
            if(!$bindingMarker -and !$navLink -and !$batchButton -and !(Get-R18ParseStatusKind $name $type)){continue}
        }
        [pscustomobject]@{name=$name;type=$type;enabled=$current.IsEnabled;offscreen=$offscreen;
            focused=$current.HasKeyboardFocus;element=$item}
    })
    [pscustomobject]@{utc=[DateTime]::UtcNow.ToString('o');elements=$elements}
}

function Assert-R18ParseView($View,[string]$WorkspaceId,[switch]$AllowImportBusy,[switch]$AllowOffscreenBinding){
    $names=@($View.elements | Where-Object {!$_.offscreen} | ForEach-Object {$_.name})
    $expected='工作区编号：'+$WorkspaceId
    $workspaceNames=@($View.elements | Where-Object {(!$_.offscreen -or $AllowOffscreenBinding) -and
        $_.name -cmatch '^工作区编号[：:][a-f0-9-]{36}$'} | ForEach-Object {$_.name})
    if(@($workspaceNames|Where-Object {$_ -cne $expected}).Count){
        throw 'R18_PARSE_WORKSPACE_CHANGED'
    }
    foreach($name in $names){
        if($name -cmatch '[（(][A-Z][A-Z0-9_]{2,}[）)]$|^本批已停止|^本批异常停止|^解析失败$|^已取消$|已阻止继续处理'){
            if($AllowImportBusy -and $View.elements.name -ccontains '导入案件材料' -and
                $name -ceq '工作区正在处理另一项操作，请稍后重试。（BUSY）'){continue}
            throw 'R18_PARSE_PRODUCT_ERROR'
        }
    }
    $workspaceNames -ccontains $expected
}

function Get-R18ParseAction($View,[string]$Type,[string]$Pattern,[switch]$AllowOffscreen,[switch]$RequireFocus){
    $matches=@($View.elements | Where-Object {$_.type -ceq $Type -and $_.name -cmatch $Pattern})
    if($matches.Count -gt 1){throw 'R18_PARSE_ACTION_AMBIGUOUS'}
    if($matches.Count -eq 1 -and $matches[0].enabled -eq $true -and ($AllowOffscreen -or !$matches[0].offscreen) -and
        (!$RequireFocus -or $matches[0].focused -eq $true)){return $matches[0].element}
}

function Set-R18ParseActionPosition($Element){
    if($Element.Current.IsOffscreen){
        [object]$scroll=$null
        if($Element.TryGetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern,[ref]$scroll)){
            $scroll.ScrollIntoView()
        }
    }
    $Element.SetFocus()
}

function Get-R18ParseInvokePattern($Element){
    [object]$pattern=$null
    if(!$Element.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$pattern)){
        throw 'R18_PARSE_INVOKE_PATTERN_UNSUPPORTED'
    }
    $pattern
}

function Invoke-R18ParsePattern($Pattern){$Pattern.Invoke()}

function Measure-R18ParseSignals($View){
    $measurement=[ordered]@{runningVisible=0;runningOffscreen=0;cancelEnabledVisible=0;cancelEnabledOffscreen=0;
        cancelDisabled=0;terminal=0;parseEnabled=0;parseDisabled=0;observed=$false;active=$false}
    foreach($row in $View.elements){
        $status=Get-R18ParseStatusKind $row.name $row.type
        if($status -ceq 'terminal'){$measurement.terminal++}
        if($status -ceq 'running'){
            if($row.offscreen){$measurement.runningOffscreen++}else{$measurement.runningVisible++}
        }
        if($row.type -cne 'Button'){continue}
        if($row.name -ceq '停止本批解析'){
            if($row.enabled -ne $true){$measurement.cancelDisabled++}
            elseif($row.offscreen){$measurement.cancelEnabledOffscreen++}
            else{$measurement.cancelEnabledVisible++}
        }
        if($row.name -cmatch '^解析全部待处理[（(]6[）)]$'){
            if($row.enabled -eq $true){$measurement.parseEnabled++}else{$measurement.parseDisabled++}
        }
    }
    $enabled=$measurement.cancelEnabledVisible+$measurement.cancelEnabledOffscreen
    $running=$measurement.runningVisible+$measurement.runningOffscreen
    $measurement.observed=($running+$enabled+$measurement.cancelDisabled+$measurement.terminal) -gt 0
    $measurement.active=$measurement.terminal -eq 0 -and ($enabled+$measurement.cancelDisabled) -le 1 -and
        ($running -gt 0 -or $enabled -eq 1)
    $measurement
}

function Wait-R18ParseLiveSignal([string]$WorkspaceId,$Progress,[int]$BudgetMs=9000,[scriptblock]$Clock,
    [scriptblock]$Pause={param($Ms) Start-Sleep -Milliseconds $Ms}){
    # Evidence contains only counts/flags from matching known UI elements. Never persist the tree.
    $diagnostics=Measure-R18ParseSignals $null
    $diagnostics.samples=0
    $diagnostics.workspaceSeen=$false
    $diagnostics.page02Seen=$false
    $diagnostics.timedOut=$false
    $Progress.liveSignalDiagnostics=$diagnostics
    try{
        Wait-R18ParseRead -BudgetMs $BudgetMs -Clock $Clock -Pause $Pause -Read {
            $view=Read-R18ParseView
            $diagnostics.samples++
            $signal=Measure-R18ParseSignals $view
            foreach($field in $signal.Keys){$diagnostics[$field]=$signal[$field]}
            $diagnostics.page02Seen=$view.elements.name -ccontains '批量解析案件材料'
            $diagnostics.workspaceSeen=Assert-R18ParseView $view $WorkspaceId -AllowOffscreenBinding
            if($diagnostics.page02Seen -and $diagnostics.workspaceSeen -and $signal.active){return $view.utc}
        }
    }catch{
        $diagnostics.timedOut=$_.Exception.Message -ceq 'R18_PARSE_WAIT_EXPIRED'
        throw
    }
}

function Wait-R18ParseRead([scriptblock]$Read,[ValidateRange(1,28000)][int]$BudgetMs=9000,[scriptblock]$Clock,
    [scriptblock]$Pause={param($Ms) Start-Sleep -Milliseconds $Ms}){
    if(!$Clock){$watch=[Diagnostics.Stopwatch]::StartNew();$Clock={$watch.ElapsedMilliseconds}}
    while((& $Clock) -lt $BudgetMs){
        $value=$null
        try{$value=& $Read}catch{
            $cause=$_.Exception
            for($depth=0;$depth -lt 16 -and $cause -and $cause -isnot [Windows.Automation.ElementNotAvailableException];$depth++){
                $cause=$cause.InnerException
            }
            if($cause -isnot [Windows.Automation.ElementNotAvailableException]){throw}
        }
        $remaining=$BudgetMs-(& $Clock)
        if($remaining -le 0){break}
        if($value){return $value}
        $null=& $Pause ([Math]::Min(150,$remaining))
    }
    throw 'R18_PARSE_WAIT_EXPIRED'
}

function Wait-R18ParsePage([string]$WorkspaceId,[ValidateSet('01','02')][string]$Page,$Progress,
    [int]$BudgetMs=9000,[scriptblock]$Clock,[scriptblock]$Pause={param($Ms) Start-Sleep -Milliseconds $Ms}){
    $expected=(Get-R18ParsePage $Page).heading
    $otherPage=if($Page -ceq '01'){'02'}else{'01'}
    $other=(Get-R18ParsePage $otherPage).heading
    $diagnostics=[ordered]@{samples=0;headingVisible=0;headingOffscreen=0;otherHeadingCount=0;workspaceSeen=$false;timedOut=$false}
    $Progress.pageWaitDiagnostics=$diagnostics
    try{
        Wait-R18ParseRead -BudgetMs $BudgetMs -Clock $Clock -Pause $Pause -Read {
            $view=Read-R18ParseView
            $diagnostics.samples++
            $headings=@($view.elements | Where-Object name -CEQ $expected)
            $diagnostics.headingVisible=@($headings | Where-Object {!$_.offscreen}).Count
            $diagnostics.headingOffscreen=@($headings | Where-Object offscreen).Count
            $diagnostics.otherHeadingCount=@($view.elements | Where-Object name -CEQ $other).Count
            $diagnostics.workspaceSeen=Assert-R18ParseView $view $WorkspaceId -AllowOffscreenBinding -AllowImportBusy:($Page -ceq '01')
            if($diagnostics.workspaceSeen -and $headings.Count -gt 0 -and $diagnostics.otherHeadingCount -eq 0){return $view.utc}
        }
    }catch{
        $diagnostics.timedOut=$_.Exception.Message -ceq 'R18_PARSE_WAIT_EXPIRED'
        throw
    }
}

function Invoke-R18ParseNavigation([string]$WorkspaceId,[ValidateSet('01','02')][string]$From){
    $source=Get-R18ParsePage $From
    $to=if($From -ceq '01'){'02'}else{'01'}
    $target=Get-R18ParsePage $to
    $readLink={
        param([bool]$RequireFocus)
        $view=Read-R18ParseView
        if((Assert-R18ParseView $view $WorkspaceId -AllowOffscreenBinding -AllowImportBusy:($From -ceq '01')) -and
            $view.elements.name -ccontains $source.heading -and $view.elements.name -cnotcontains $target.heading){
            Get-R18ParseAction $view 'Hyperlink' $target.link -AllowOffscreen:(!$RequireFocus) -RequireFocus:$RequireFocus
        }
    }
    $null=Wait-R18ParseRead {
        $link=& $readLink $false
        if($link){Set-R18ParseActionPosition $link;return $true}
    }
    $pattern=Wait-R18ParseRead {
        $link=& $readLink $true
        if($link){Get-R18ParseInvokePattern $link}
    }
    Invoke-R18ParsePattern $pattern
}

function Invoke-R18ParseActivation([string]$WorkspaceId,[string[]]$MaterialIds,$Progress){
    $Progress.phase='nav-02'
    $start=Wait-R18ParseRead {
        $view=Read-R18ParseView
        $importPage=$view.elements.name -ccontains '导入案件材料'
        $parsePage=$view.elements.name -ccontains '批量解析案件材料'
        if((Assert-R18ParseView $view $WorkspaceId -AllowOffscreenBinding -AllowImportBusy:$importPage) -and $importPage -ne $parsePage){
            if($parsePage){return '02'}
            return '01'
        }
    }
    if($start -ceq '01'){Invoke-R18ParseNavigation $WorkspaceId '01'}

    $Progress.phase='position'
    $null=Wait-R18ParseRead -BudgetMs 28000 {
        $view=Read-R18ParseView
        if((Assert-R18ParseView $view $WorkspaceId -AllowOffscreenBinding) -and $view.elements.name -ccontains '批量解析案件材料'){
            $signals=Measure-R18ParseSignals $view
            if($signals.observed){throw 'R18_PARSE_PRIOR_BATCH_PRESENT'}
            $button=Get-R18ParseAction $view 'Button' '^解析全部待处理[（(]6[）)]$' -AllowOffscreen
            if($button){Set-R18ParseActionPosition $button;return $true}
        }
    }
    $pattern=Wait-R18ParseRead {
        $view=Read-R18ParseView
        if((Assert-R18ParseView $view $WorkspaceId -AllowOffscreenBinding) -and $view.elements.name -ccontains '批量解析案件材料'){
            $signals=Measure-R18ParseSignals $view
            if($signals.observed){throw 'R18_PARSE_PRIOR_BATCH_PRESENT'}
            $button=Get-R18ParseAction $view 'Button' '^解析全部待处理[（(]6[）)]$' -RequireFocus
            if($button){Get-R18ParseInvokePattern $button}
        }
    }
    $Progress.phase='intent'
    $event=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');workspaceId=$WorkspaceId;
        button='解析全部待处理（6）';materialIds=$MaterialIds;intendedActivations=1}
    Save-StepEvidence 'step02-activation-intent.json' $event
    $Progress.phase='invoke'
    Invoke-R18ParsePattern $pattern

    $Progress.phase='live-signal'
    $live=Wait-R18ParseLiveSignal $WorkspaceId $Progress

    $Progress.phase='nav-01'
    Invoke-R18ParseNavigation $WorkspaceId '02'

    $Progress.phase='wait-01'
    $left=Wait-R18ParsePage $WorkspaceId '01' $Progress

    $Progress.phase='nav-02'
    Invoke-R18ParseNavigation $WorkspaceId '01'

    $Progress.phase='wait-02'
    $returned=Wait-R18ParsePage $WorkspaceId '02' $Progress

    $Progress.phase='receipt'
    $nav=[ordered]@{activation=$event;status='RETURNED_TO_02';liveUtc=$live;observedOn01=$left;returnedAt=$returned;workspaceId=$WorkspaceId}
    Save-StepEvidence 'step02-navigation.json' $nav
    $nav
}
