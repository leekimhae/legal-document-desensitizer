. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'))))
$Product=Get-StepProcess
$inputs=Read-StepJson (Join-Path $RunDir 'step01-materials.json')
$case=Read-StepJson (Join-Path $RunDir 'positive-case.json')
if($inputs.status -cne 'PASS' -or $inputs.workspace.workspaceId -cne $case.workspaceId -or $Product.mainPid -ne $inputs.product.mainPid -or $inputs.materials.Count -ne 6){throw 'STEP01_EVIDENCE_BINDING_DIFFERS'}
if(Test-Path -LiteralPath (Join-Path $RunDir 'step02-activation-intent.json')){throw 'ACTIVATION_ALREADY_RECORDED_OBSERVE_ONLY'}
$main=Get-R13Main
function Read-Label([string]$Text){
    $q=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty,$Text)
    $main.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$q)
}
function Wait-Label([string]$Text){
    $w=[Diagnostics.Stopwatch]::StartNew()
    do{$el=Read-Label $Text;if($el){return $el};Start-Sleep -Milliseconds 25}while($w.Elapsed.TotalSeconds -lt 9)
}
if(!(Read-Label '批量解析案件材料')){Invoke-StepElement (Find-R13Element $main '^自动解析' Hyperlink)}
$parse=Wait-StepControl '^解析全部待处理[（(]6[）)]$' Button
if(!(Read-Label ('工作区编号：'+$case.workspaceId))){throw 'ACTIVE_POSITIVE_WORKSPACE_NOT_DISPLAYED'}
$event=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');workspaceId=$case.workspaceId;button=$parse.Current.Name;materialIds=@($inputs.materials|ForEach-Object {$_.materialId});intendedActivations=1}
Save-StepEvidence 'step02-activation-intent.json' $event
Invoke-StepElement $parse
$nav=[ordered]@{activation=$event;liveText=$null;liveUtc=$null;leftAt=$null;reviewHeading=$null;reviewObservedAt=$null;returnedAt=$null;recognizeHeading=$null;recognizeObservedAt=$null;statusAfterReturn=$null;statusObservedAt=$null;error=$null;status='NOT_EXECUTED';reason='USER_ORDER_SCAN_BEFORE_03';remainedOnPage='02'}
$signal='正在批量解析；切换页面后任务仍会继续。'
try {
    $running=Wait-Label $signal
    if($running){
        $nav.liveText=$running.Current.Name
        $nav.liveUtc=[DateTime]::UtcNow.ToString('o')
    }
}catch{$nav.error=$_.Exception.Message}
Save-StepEvidence 'step02-navigation.json' $nav
$nav
