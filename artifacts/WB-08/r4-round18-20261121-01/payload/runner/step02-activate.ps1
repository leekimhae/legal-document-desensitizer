. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'))))
$Product=Get-StepProcess
$inputs=Read-StepJson (Join-Path $RunDir 'step01-materials.json')
$case=Read-StepJson (Join-Path $RunDir 'positive-case.json')
if($inputs.status -cne 'PASS' -or $inputs.workspace.workspaceId -cne $case.workspaceId -or $Product.mainPid -ne $inputs.product.mainPid -or $inputs.materials.Count -ne 6){throw 'STEP01_EVIDENCE_BINDING_DIFFERS'}
if(Test-Path -LiteralPath (Join-Path $RunDir 'step02-activation-intent.json')){throw 'ACTIVATION_ALREADY_RECORDED_OBSERVE_ONLY'}
$main=Get-R18Main
function Read-Label([string]$Text){
    $q=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty,$Text)
    $main.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$q)
}
function Wait-Label([string]$Text){
    $w=[Diagnostics.Stopwatch]::StartNew()
    do{$el=Read-Label $Text;if($el){return $el};Start-Sleep -Milliseconds 25}while($w.Elapsed.TotalSeconds -lt 9)
}
if(!(Read-Label '批量解析案件材料')){Invoke-StepElement (Find-R18Element $main '^自动解析' Hyperlink)}
$parse=Wait-StepControl '^解析全部待处理[（(]6[）)]$' Button
if(!(Read-Label ('工作区编号：'+$case.workspaceId))){throw 'ACTIVE_POSITIVE_WORKSPACE_NOT_DISPLAYED'}
$event=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');workspaceId=$case.workspaceId;button=$parse.Current.Name;materialIds=@($inputs.materials|ForEach-Object {$_.materialId});intendedActivations=1}
Save-StepEvidence 'step02-activation-intent.json' $event
Invoke-StepElement $parse
# Step 02 has just submitted one batch. Navigate only, never resubmit.
$signal=Wait-Label '正在批量解析；切换页面后任务仍会继续。'
if(!$signal){throw 'R18_PARSE_LIVE_STATE_REQUIRED'}
$observed=[DateTime]::UtcNow.ToString('o')
$positiveId='工作区编号：'+$case.workspaceId
Invoke-StepElement (Find-R18Element (Get-R18Main) '^添加材料' Hyperlink)
$null=Wait-StepControl '^选择文件$' Button
if(!(Read-Label $positiveId)){throw 'R18_PRODUCT_BINDING'}
$left=[DateTime]::UtcNow.ToString('o')
Invoke-StepElement (Find-R18Element (Get-R18Main) '^自动解析' Hyperlink)
if(!(Wait-Label '批量解析案件材料') -or !(Read-Label $positiveId)){throw 'R18_PRODUCT_BINDING'}
$nav=[ordered]@{activation=$event;status='RETURNED_TO_02';liveUtc=$observed;observedOn01=$left;returnedAt=[DateTime]::UtcNow.ToString('o');workspaceId=$case.workspaceId}
Save-StepEvidence 'step02-navigation.json' $nav
$nav

