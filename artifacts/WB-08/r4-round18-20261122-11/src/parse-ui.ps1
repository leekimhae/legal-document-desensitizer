function Get-R18ParseStepFault($Record,[string]$Stage,$Progress){
    if($Stage -cnotin 'parse','observe-parse','settled','parse-evidence','negative-parse','observe-negative'){
        throw 'R18_PARSE_FAULT_SCOPE'
    }
    $phase=$Progress.phase
    if($phase -cnotin 'request','binding','intent','invoke','live-signal','nav-01','wait-01','nav-02','wait-02','receipt'){
        $phase='request'
    }
    $fault=Get-R18StepFault $Record $Stage
    $fault.phase=$phase
    $fault.code='R18_'+$Stage.ToUpperInvariant().Replace('-','_')+'_'+$phase.ToUpperInvariant().Replace('-','_')+'_FAILED'
    $fault
}

function Read-R18ParseView {
    $main=Get-P3LiveGui $config $life.pin $life.anchor.handle $sid $windowApi
    $items=$main.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)
    if($items.Count -gt 2400){throw 'R18_PARSE_TREE_LIMIT'}
    $elements=@(foreach($item in $items){
        $current=$item.Current
        if($current.IsPassword -or $current.ProcessId -ne $life.anchor.mainPid -or $current.IsOffscreen){continue}
        $name=$current.Name
        if(!$name){continue}
        [pscustomobject]@{name=$name;type=$current.ControlType.ProgrammaticName.Replace('ControlType.','');
            enabled=$current.IsEnabled;offscreen=$false;element=$item}
    })
    [pscustomobject]@{utc=[DateTime]::UtcNow.ToString('o');elements=$elements}
}

function Assert-R18ParseView($View,[string]$WorkspaceId,[switch]$AllowImportBusy){
    $names=@($View.elements | ForEach-Object {$_.name})
    $expected='工作区编号：'+$WorkspaceId
    if(@($names|Where-Object {$_ -cmatch '^工作区编号[：:][a-f0-9-]{36}$' -and $_ -cne $expected}).Count){
        throw 'R18_PARSE_WORKSPACE_CHANGED'
    }
    foreach($name in $names){
        if($name -cmatch '[（(][A-Z][A-Z0-9_]{2,}[）)]$|^本批已停止|^本批异常停止|^解析失败$|^已取消$|已阻止继续处理'){
            if($AllowImportBusy -and $names -ccontains '导入案件材料' -and
                $name -ceq '工作区正在处理另一项操作，请稍后重试。（BUSY）'){continue}
            throw 'R18_PARSE_PRODUCT_ERROR'
        }
    }
    $names -ccontains $expected
}

function Get-R18ParseAction($View,[string]$Type,[string]$Pattern){
    $matches=@($View.elements | Where-Object {$_.type -ceq $Type -and $_.name -cmatch $Pattern})
    if($matches.Count -gt 1){throw 'R18_PARSE_ACTION_AMBIGUOUS'}
    if($matches.Count -eq 1 -and $matches[0].enabled -eq $true){return $matches[0].element}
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

function Invoke-R18ParseActivation([string]$WorkspaceId,[string[]]$MaterialIds,$Progress){
    $Progress.phase='nav-02'
    $start=Wait-R18ParseRead {
        $view=Read-R18ParseView
        if(!(Assert-R18ParseView $view $WorkspaceId)){return}
        if($view.elements.name -ccontains '批量解析案件材料'){return @{on02=$true}}
        $link=Get-R18ParseAction $view 'Hyperlink' '^自动解析(?:\s*点击开始，本机处理)?$'
        if($link){@{link=$link}}
    }
    if($start.link){Invoke-StepElement $start.link}

    $Progress.phase='wait-02'
    $button=Wait-R18ParseRead -BudgetMs 28000 {
        $view=Read-R18ParseView
        if((Assert-R18ParseView $view $WorkspaceId) -and $view.elements.name -ccontains '批量解析案件材料'){
            Get-R18ParseAction $view 'Button' '^解析全部待处理[（(]6[）)]$'
        }
    }
    $Progress.phase='intent'
    $event=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');workspaceId=$WorkspaceId;
        button='解析全部待处理（6）';materialIds=$MaterialIds;intendedActivations=1}
    Save-StepEvidence 'step02-activation-intent.json' $event
    $Progress.phase='invoke'
    Invoke-StepElement $button

    $Progress.phase='live-signal'
    $live=Wait-R18ParseRead {
        $view=Read-R18ParseView
        if((Assert-R18ParseView $view $WorkspaceId) -and $view.elements.name -ccontains '批量解析案件材料' -and
            @($view.elements|Where-Object {$_.name -cmatch '^正在批量解析；切换页面后任务仍会继续。(?:\s+已处理\s+[0-6]/6\s+份)?$'}).Count){return $view.utc}
    }

    $Progress.phase='nav-01'
    $link=Wait-R18ParseRead {
        $view=Read-R18ParseView
        if((Assert-R18ParseView $view $WorkspaceId) -and $view.elements.name -ccontains '批量解析案件材料'){
            Get-R18ParseAction $view 'Hyperlink' '^添加材料(?:\s*添加待处理的案件文件)?$'
        }
    }
    Invoke-StepElement $link

    $Progress.phase='wait-01'
    $left=Wait-R18ParseRead {
        $view=Read-R18ParseView
        if((Assert-R18ParseView $view $WorkspaceId -AllowImportBusy) -and $view.elements.name -ccontains '导入案件材料'){
            return $view.utc
        }
    }

    $Progress.phase='nav-02'
    $link=Wait-R18ParseRead {
        $view=Read-R18ParseView
        if((Assert-R18ParseView $view $WorkspaceId -AllowImportBusy) -and $view.elements.name -ccontains '导入案件材料'){
            Get-R18ParseAction $view 'Hyperlink' '^自动解析(?:\s*点击开始，本机处理)?$'
        }
    }
    Invoke-StepElement $link

    $Progress.phase='wait-02'
    $returned=Wait-R18ParseRead {
        $view=Read-R18ParseView
        if((Assert-R18ParseView $view $WorkspaceId) -and $view.elements.name -ccontains '批量解析案件材料'){
            return $view.utc
        }
    }

    $Progress.phase='receipt'
    $nav=[ordered]@{activation=$event;status='RETURNED_TO_02';liveUtc=$live;observedOn01=$left;returnedAt=$returned;workspaceId=$WorkspaceId}
    Save-StepEvidence 'step02-navigation.json' $nav
    $nav
}
