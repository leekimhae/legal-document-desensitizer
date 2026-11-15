. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'))))
$Product=Get-StepProcess
$inputs=Read-StepJson (Join-Path $RunDir 'step01-materials.json')
$case=Read-StepJson (Join-Path $RunDir 'positive-case.json')
if($inputs.status -cne 'PASS' -or $inputs.workspace.workspaceId -cne $case.workspaceId -or $Product.mainPid -ne $inputs.product.mainPid -or $inputs.materials.Count -ne 6){throw 'STEP01_EVIDENCE_BINDING_DIFFERS'}
if(Test-Path -LiteralPath (Join-Path $RunDir 'step02-activation-intent.json')){throw 'ACTIVATION_ALREADY_RECORDED_OBSERVE_ONLY'}
$main=Get-R4Main
function Read-Label([string]$Text){
    $q=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty,$Text)
    $main.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$q)
}
function Wait-Label([string]$Text){
    $w=[Diagnostics.Stopwatch]::StartNew()
    do{$el=Read-Label $Text;if($el){return $el};Start-Sleep -Milliseconds 25}while($w.Elapsed.TotalSeconds -lt 9)
}
if(!(Read-Label '批量解析案件材料')){Invoke-StepElement (Find-R4Element $main '^自动解析' Hyperlink)}
$parse=Wait-StepControl '^解析全部待处理[（(]6[）)]$' Button
if(!(Read-Label ('工作区编号：'+$case.workspaceId))){throw 'ACTIVE_POSITIVE_WORKSPACE_NOT_DISPLAYED'}
$review=Find-R4Element $main '^复核结果' Hyperlink
$event=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');workspaceId=$case.workspaceId;button=$parse.Current.Name;materialIds=@($inputs.materials|ForEach-Object {$_.materialId});intendedActivations=1}
Save-StepEvidence 'step02-activation-intent.json' $event
Invoke-StepElement $parse
$nav=[ordered]@{activation=$event;liveText=$null;liveUtc=$null;leftAt=$null;reviewHeading=$null;reviewObservedAt=$null;returnedAt=$null;recognizeHeading=$null;recognizeObservedAt=$null;statusAfterReturn=$null;statusObservedAt=$null;error=$null}
$signal='正在批量解析；切换页面后任务仍会继续。'
try {
    $running=Wait-Label $signal
    if($running){
        $nav.liveText=$running.Current.Name
        $nav.liveUtc=[DateTime]::UtcNow.ToString('o')
        $nav.leftAt=[DateTime]::UtcNow.ToString('o')
        Invoke-StepElement $review
        $heading=Wait-Label '每一处替换，由你确认'
        if($heading){
            $nav.reviewHeading=$heading.Current.Name
            $nav.reviewObservedAt=[DateTime]::UtcNow.ToString('o')
            $recognize=Find-R4Element $main '^自动解析' Hyperlink
            $nav.returnedAt=[DateTime]::UtcNow.ToString('o')
            Invoke-StepElement $recognize
            $heading=Wait-Label '批量解析案件材料'
            if($heading){
                $nav.recognizeHeading=$heading.Current.Name
                $nav.recognizeObservedAt=[DateTime]::UtcNow.ToString('o')
                foreach($s in @($signal,'本批已停止，已完成结果保留。','本批异常停止，请查看下方提示。','本批解析已结束，请查看每份结果。')){
                    if(Read-Label $s){$nav.statusAfterReturn=$s;$nav.statusObservedAt=[DateTime]::UtcNow.ToString('o');break}
                }
            }
        }
    }
}catch{$nav.error=$_.Exception.Message}
Save-StepEvidence 'step02-navigation.json' $nav
$nav
