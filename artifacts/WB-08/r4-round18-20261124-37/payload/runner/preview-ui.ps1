# UIA only. Loading defines helpers and does not submit an application action.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))

function Get-R18PreviewRows($Root,[switch]$StateOnly) {
    foreach($element in $Root.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)) {
        if($StateOnly){
            # Explicit getters propagate stale UIA property errors in PowerShell
            # 5.1. A partial tree cannot count as a ready observation.
            $state=$element.get_Current()
            if($state.get_IsPassword()){continue}
            $type=$state.get_ControlType()
            $name=$state.get_Name()
            if($type -and $name){
                [ordered]@{name=$name;type=$type.ProgrammaticName.Replace('ControlType.','');enabled=$state.get_IsEnabled()}
            }
            continue
        }
        try {
            $p=$element.Current
            if($p.IsPassword -or !$p.ControlType -or !$p.Name){continue}
            $rectangle=$p.BoundingRectangle
            [ordered]@{name=$p.Name;type=$p.ControlType.ProgrammaticName.Replace('ControlType.','');id=$p.AutomationId;
                enabled=$p.IsEnabled;offscreen=$p.IsOffscreen;rectangle=@($rectangle.X,$rectangle.Y,$rectangle.Width,$rectangle.Height)}
        }catch [Windows.Automation.ElementNotAvailableException]{continue}
    }
}

function Get-R18PreviewView {
    Set-R18StepPhase 'preview-read'
    $scope=Assert-R18ActiveCase
    $area=Get-R18Area '核对最终结果与预览'
    $rows=@(Get-R18PreviewRows $area)
    $names=@($rows|ForEach-Object {$_.name})
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');workspaceId=$scope.workspaceId;
        errors=@($rows|Where-Object {$_.type -eq 'Text' -and $_.name -match '[（(][A-Z][A-Z0-9_]{2,}[）)]'});
        busy=($names -ccontains '正在核对案件盘上状态…');
        confirmed=($names -ccontains '已记录这版文本预览的人工确认；发布前仍会核验案件变化。');
        ready=($names -ccontains '当前案件复核检查通过');
        rows=$rows}
}

function Invoke-R18PreviewAction([ValidateSet('suggestion','plan','render','text','confirm','readiness')][string]$Action,[string]$ActionId='') {
    $labels=@{suggestion='生成 OCR 坐标建议';plan='重算最终遮挡计划';render='生成安全图片';
        text='核对当前文本预览';confirm='确认当前文本预览';readiness='复核就绪检查'}
    if(!$ActionId){$ActionId='step05-'+$Action}
    $goal=if($ActionId -ceq 'step05-unconfirmed-check'){'unconfirmed'}else{$Action}
    Invoke-R18SettledPreview $labels[$Action] $ActionId $goal
}

function Read-R18PreviewSettlement($SettlementScope,[string]$SettlementLabel,[string]$SettlementGoal) {
    $main=Get-R18BoundMain $SettlementScope.product 'R18_DIFFERENT_PRODUCT_WINDOW'
    $area=Get-R18Area '核对最终结果与预览' $main
    $alert=[Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::ClassNameProperty,'workspace-error')
    $alertCount=@($area.FindAll([Windows.Automation.TreeScope]::Descendants,$alert)).Count
    if($alertCount){
        Set-R18ReadbackFacts @{previewAlertCount=$alertCount}
        throw 'R18_PREVIEW_PRODUCT_ALERT'
    }
    $rows=@(Get-R18PreviewRows $area -StateOnly)
    if(!$rows.Count){throw 'R18_UI_TREE_EMPTY'}
    $control=@($rows|Where-Object {$_.type -ceq 'Button' -and $_.name -ceq $SettlementLabel})
    if($control.Count -gt 1){throw "R4_CONTROL_COUNT=$($control.Count)"}
    $names=@($rows.name)
    $readinessNote='该结果只说明当前案件条件；发布前仍会重新校验。'
    $resultShown=switch -CaseSensitive ($SettlementGoal) {
        'review-idle' {$true}
        'suggestion' { [bool]($names -cmatch '^OCR 建议：\d+ 份材料、\d+ 页，\d+ 个建议框；\d+ 行尚需复核。$') }
        'plan' { [bool]($names -cmatch '^最终计划：\d+ 份材料，\d+ 页；可生成安全衍生页。$') }
        'render' { [bool]($names -cmatch '^已提交安全图片清单 [0-9a-f]{16}…；展示前逐页复核来源和文件。$') }
        'text' { $names -ccontains '当前文本预览' -and [bool]($names -cmatch '^预览摘要 [0-9a-f]{16}…；复核检查会重新计算。$') }
        'page1' { $rows.Where({$_.type -ceq 'Image'}).name -ccontains '第 1 页已核验的安全衍生图片' }
        'page2' { $rows.Where({$_.type -ceq 'Image'}).name -ccontains '第 2 页已核验的安全衍生图片' }
        'unconfirmed' {
            $names -ccontains $readinessNote -and $names -ccontains '仍有复核阻断' -and
                $names -ccontains 'PREVIEW_NOT_CONFIRMED：尚未核对当前文本预览'
        }
        'confirm' { $names -ccontains '已记录这版文本预览的人工确认；发布前仍会核验案件变化。' }
        'readiness' {
            $names -ccontains $readinessNote -and $names -ccontains '当前案件复核检查通过' -and
                $names -cnotcontains '仍有复核阻断'
        }
        default {throw 'R18_PREVIEW_SETTLEMENT_GOAL'}
    }
    [ordered]@{goal=$SettlementGoal;resultShown=$resultShown;busy=($names -ccontains '正在核对案件盘上状态…');
        controlEnabled=($control.Count -eq 1 -and $control[0].enabled -eq $true);alertCount=$alertCount}
}

function Wait-R18PreviewSettlement($SettlementScope,[string]$SettlementLabel,[string]$SettlementGoal,[int]$SettlementBudgetMs) {
    Set-R18StepPhase 'preview-settle'
    $consecutive=@{idle=0}
    Wait-R18UiRead {
        $previousIdle=$consecutive.idle
        $consecutive.idle=0
        $sample=Read-R18PreviewSettlement $SettlementScope $SettlementLabel $SettlementGoal
        Set-R18ReadbackFacts @{previewBusy=$sample.busy;previewControlEnabled=$sample.controlEnabled;
            previewResultShown=$sample.resultShown;previewAlertCount=$sample.alertCount}
        if($sample.alertCount){throw 'R18_PREVIEW_PRODUCT_ALERT'}
        if(!$sample.busy -and $sample.controlEnabled -and $sample.resultShown){
            $consecutive.idle=$previousIdle+1
            if($consecutive.idle -eq 2){return $sample}
        }
    } 'R18_PREVIEW_SETTLE_TIMEOUT' $SettlementBudgetMs -RetryBusyCom
}

function Invoke-R18SettledPreview([string]$PreviewLabel,[string]$PreviewActionId,[string]$PreviewGoal) {
    $pattern='^'+[regex]::Escape($PreviewLabel)+'$'
    Set-R18StepPhase 'preview-ready'
    $null=Wait-R18Control $pattern -Area '核对最终结果与预览'
    $scope=Assert-R18ActiveCase
    $before=Wait-R18UiRead {
        $candidate=Read-R18PreviewSettlement $scope $PreviewLabel $PreviewGoal
        if($candidate.alertCount -or $candidate.resultShown -or (!$candidate.busy -and $candidate.controlEnabled)){$candidate}
    } 'R18_PREVIEW_SETTLE_TIMEOUT' -RetryBusyCom
    if($before.alertCount){throw 'R18_PREVIEW_PRODUCT_ALERT'}
    if($before.resultShown){throw 'R18_PREVIEW_RESULT_ALREADY_PRESENT'}
    Set-R18StepPhase 'preview-invoke'
    $submission=Invoke-R18Button $pattern $PreviewActionId '核对最终结果与预览'
    if($submission.status -ceq 'INVOKED'){
        $settled=Wait-R18PreviewSettlement $scope $PreviewLabel $PreviewGoal ([int]$config.budgets.preview)
        Add-Member -InputObject $submission -NotePropertyName settled -NotePropertyValue $settled -Force
        $null=Assert-R18ActiveCase
    }
    $submission
}

function Expand-R18CoordinateTools {
    Set-R18StepPhase 'preview-details'
    Expand-R18Summary '^图片坐标建议与区块明细（按需查看）$'
}

function Get-R18MaterialDisplay([string]$Id) {
    if($Id.Length -gt 24){return ('材料 '+$Id.Substring(0,8)+'…'+$Id.Substring($Id.Length-8))}
    '材料 '+$Id
}

function Get-R18SafePageControls {
    $scope=Assert-R18ActiveCase
    $scan=@($scope.materials|Where-Object {$_.name -ceq '06-全新两页扫描-合成.pdf'})
    if($scan.Count -ne 1){throw 'R18_SCAN_MATERIAL_NOT_UNIQUE'}
    $label=Get-R18MaterialDisplay $scan[0].materialId
    $area=Get-R18Area '核对最终结果与预览'
    $rows=@(Get-R18PreviewRows $area)
    [ordered]@{workspaceId=$scope.workspaceId;materialId=$scan[0].materialId;materialLabel=$label;
        buttons=@($rows|Where-Object {$_.type -eq 'Button' -and $_.name -match ('^查看 '+[regex]::Escape($label)+' 第 \d+ 页安全图片$')});
        displayedImages=@($rows|Where-Object {$_.type -eq 'Image' -and $_.name -match '^第 \d+ 页已核验的安全衍生图片$'})}
}

function Show-R18SafeScanPage([ValidateSet(1,2)][int]$Page) {
    Set-R18StepPhase 'preview-ready'
    $controls=Get-R18SafePageControls
    $name='查看 '+$controls.materialLabel+' 第 '+$Page+' 页安全图片'
    Invoke-R18SettledPreview $name ('step05-show-safe-page-'+$Page) ('page'+$Page)
}

function Scroll-R18SafePageIntoView([ValidateSet(1,2)][int]$Page) {
    $null=Assert-R18ActiveCase
    $area='核对最终结果与预览'
    $label='第 '+$Page+' 页已核验的安全衍生图片'
    $match='^'+$label+'$'
    Set-R18StepPhase 'preview-page-ready'
    $image=Wait-R18Control $match Image -Area $area
    Set-R18StepPhase 'preview-page-position'
    $pattern=$null
    if($image.TryGetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern,[ref]$pattern)){$pattern.ScrollIntoView()}
    $timer=[Diagnostics.Stopwatch]::StartNew()
    do{
        $main=Get-R18Main
        try{
            $image=Find-R18Element (Get-R18Area $area $main) $match Image
            $snapshot=Get-R18VisibilitySnapshot $image $main
            if($snapshot.target.offscreen -eq $false -and $snapshot.intersectsMeasuredClip -and $snapshot.foreground.matchesMain){
                $rectangle=$snapshot.target.bounds
                return [ordered]@{utc=[datetime]::UtcNow.ToString('o');image=$label;offscreen=$false;
                    rectangle=@($rectangle.x,$rectangle.y,$rectangle.width,$rectangle.height);scrollPattern=[bool]$pattern}
            }
        }catch{if($_.Exception -isnot [Windows.Automation.ElementNotAvailableException] -and $_.Exception.Message -notmatch '^R4_CONTROL_COUNT=0(?:\s|$)'){throw}}
        Start-Sleep -Milliseconds 100
    }while($timer.ElapsedMilliseconds -lt 4000)
    throw 'R18_PREVIEW_PAGE_NOT_VISIBLE'
}

function Wait-R18PreviewReading([string]$ExpectedText,[int]$Seconds=35) {
    $timer=[Diagnostics.Stopwatch]::StartNew()
    do {
        $view=Get-R18PreviewView
        if($view.errors.Count){return $view}
        if(!$view.busy -and @($view.rows|Where-Object {$_.name -match $ExpectedText}).Count){return $view}
        Start-Sleep -Milliseconds 500
    }while($timer.Elapsed.TotalSeconds -lt $Seconds)
    $view
}

function Get-R18ReleaseView {
    $scope=Assert-R18ActiveCase
    $area=Get-R18Area '受控发布' (Get-R18BoundMain $scope.product 'R18_DIFFERENT_PRODUCT_WINDOW')
    $rows=@(Get-R18PreviewRows $area)
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');workspaceId=$scope.workspaceId;rows=$rows}
}

function Select-R18ReleaseTab([ValidateSet('发布','签署','授权读取','恢复')][string]$Tab) {
    # Tab changes only switch the view. They create no grant, recovery, release or signature.
    Set-R18StepPhase 'release-tab'
    Invoke-R18Button ('^'+[regex]::Escape($Tab)+'$') $stage.id '受控发布' -AllowNoScrollPattern
}

function Set-R18ReleaseReviewer {
    Set-R18StepPhase 'release-ready'
    $null=Wait-R18EngineControl '复核人标识' (Get-R18Scope) -EngineControlType Edit
    Set-R18StepPhase 'release-actor'
    Set-R18Edit '^复核人标识$' 'WB08-final-001' '受控发布'
}

function Get-R18ReleaseAlertCodes($AlertNodes) {
    $textType=[Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Text)
    $codes=[Collections.Generic.SortedSet[string]]::new([StringComparer]::Ordinal)
    foreach($alertNode in $AlertNodes){
        try{
            if($alertNode.Current.IsPassword){continue}
            $names=@($alertNode.Current.Name)
            foreach($textNode in $alertNode.FindAll([Windows.Automation.TreeScope]::Descendants,$textType)){
                try{if(!$textNode.Current.IsPassword){$names+=@($textNode.Current.Name)}}
                catch [Windows.Automation.ElementNotAvailableException]{continue}
            }
            foreach($name in $names){
                foreach($match in [regex]::Matches([string]$name,'[（(]([A-Z][A-Z0-9_]{2,})[）)]')){
                    $null=$codes.Add($match.Groups[1].Value)
                }
            }
        }catch [Windows.Automation.ElementNotAvailableException]{continue}
    }
    foreach($code in $codes){$code}
}

function Wait-R18EngineControl([string]$EngineLabel,$EngineScope,
    [ValidateSet('Button','Edit')][string]$EngineControlType='Button',[switch]$CheckNativePrompt) {
    $selector=[Windows.Automation.AndCondition]::new(
        [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$EngineLabel),
        [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,
            [Windows.Automation.ControlType]::$EngineControlType))
    $alertSelector=[Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::ClassNameProperty,'release-error')
    $publishGate=$EngineLabel -ceq '发布当前计划'
    if($publishGate){
        $planButtonSelector=[Windows.Automation.PropertyCondition]::new(
            [Windows.Automation.AutomationElement]::NameProperty,'检查发布计划')
        $reviewerSelector=[Windows.Automation.PropertyCondition]::new(
            [Windows.Automation.AutomationElement]::NameProperty,'复核人标识')
    }
    $releaseDescendants=[Windows.Automation.TreeScope]::Descendants
    $engineReady=@{runtimeId=$null}
    # Read-only polling. Positioning, intent and the one invocation are in the caller.
    Wait-R18UiRead {
        $previousReadyId=$engineReady.runtimeId
        $engineReady.runtimeId=$null
        if($CheckNativePrompt){Assert-R18NoSecretPrompt}
        $main=Get-R18BoundMain $EngineScope.product 'R18_ENGINE_WINDOW_CHANGED'
        $panel=Get-R18Area '受控发布' $main
        $alerts=@($panel.FindAll($releaseDescendants,$alertSelector))
        if($alerts.Count){
            $alertFacts=@{engineAlertCount=$alerts.Count;engineAlertCodes=@()}
            try{$alertFacts.engineAlertCodes=@(Get-R18ReleaseAlertCodes $alerts)}
            catch{if(!(Test-R18TransientUiRead $_ -RetryBusyCom)){throw}}
            Set-R18ReadbackFacts $alertFacts
            throw 'R18_ENGINE_PRODUCT_ALERT'
        }
        $candidates=@($panel.FindAll($releaseDescendants,$selector))
        $gateFacts=@{engineMatches=$candidates.Count;engineAlertCount=0}
        if($candidates.Count -gt 1){
            Set-R18ReadbackFacts $gateFacts
            throw 'R18_ENGINE_CONTROL_AMBIGUOUS'
        }
        if($publishGate){
            $statusRows=@(Get-R18PreviewRows $panel -StateOnly)
            if(!$statusRows.Count){throw 'R18_UI_TREE_EMPTY'}
            $statusNames=@($statusRows|Where-Object {$_.type -ceq 'Text'}|ForEach-Object {$_.name})
            $gateFacts.enginePlanBlocked=@($statusNames -cmatch '^(?:安全检查[：:]\s*)?有阻断项$|^当前有阻断项，请回到律师复核步骤处理。$').Count -gt 0
            if($gateFacts.enginePlanBlocked){
                Set-R18ReadbackFacts $gateFacts
                throw 'R18_ENGINE_PLAN_BLOCKED'
            }
            $gateFacts.enginePlanReady=@($statusNames -cmatch '^(?:安全检查[：:]\s*)?可发布$|^计划已生成。发布时会重新核验全部输入。$').Count -gt 0
            $gateFacts.enginePlanControlEnabled=@($panel.FindAll($releaseDescendants,$planButtonSelector)|Where-Object {
                $planState=$_.get_Current()
                $planState.get_ControlType() -eq [Windows.Automation.ControlType]::Button -and $planState.get_IsEnabled()
            }).Count -eq 1
            $reviewers=@($panel.FindAll($releaseDescendants,$reviewerSelector)|Where-Object {
                $reviewerState=$_.get_Current()
                $reviewerState.get_ControlType() -eq [Windows.Automation.ControlType]::Edit -and !$reviewerState.get_IsPassword()
            })
            $reviewerValue=$null
            if($reviewers.Count -eq 1 -and $reviewers[0].TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$reviewerValue)){
                $gateFacts.engineReviewerPresent=![string]::IsNullOrWhiteSpace($reviewerValue.get_Current().get_Value())
            }
        }
        $enabled=@()
        $gateFacts.engineOffscreen=0
        if($candidates.Count -eq 1){
            $candidateState=$candidates[0].get_Current()
            if($candidateState.get_IsPassword()){throw 'R18_SECRET_FIELD_UNSUPPORTED'}
            if($candidateState.get_IsEnabled()){$enabled=@($candidates[0])}
            $gateFacts.engineOffscreen=[int]$candidateState.get_IsOffscreen()
        }
        $gateFacts.engineEnabled=$enabled.Count
        Set-R18ReadbackFacts $gateFacts
        # React can briefly expose the former enabled state after an invocation.
        # Require the same target on consecutive polls before leaving the read-only gate.
        if($enabled.Count -eq 1 -and $enabled[0].get_Current().get_IsEnabled()){
            $engineReady.runtimeId=$enabled[0].GetRuntimeId() -join '.'
            if($engineReady.runtimeId -and $engineReady.runtimeId -ceq $previousReadyId){$enabled[0]}
        }
    } 'R18_ENGINE_CONTROL_TIMEOUT' ([int]$config.timing.guestEngineControlMs) -RetryBusyCom
}

function Invoke-R18ReleaseAction([ValidateSet('status','plan','publish','sign-status','sign')][string]$Action,[string]$ActionId='') {
    $labels=@{status='读取发布状态';plan='检查发布计划';publish='发布当前计划';'sign-status'='读取当前版本';sign='签署当前版本'}
    if(!$ActionId){$ActionId='step06-'+$Action}
    $pattern='^'+[regex]::Escape($labels[$Action])+'$'
    Set-R18StepPhase 'release-ready'
    $null=Wait-R18EngineControl $labels[$Action] (Get-R18Scope)
    Set-R18StepPhase 'release-invoke'
    Invoke-R18Button $pattern $ActionId '受控发布'
}

function Get-R18PublishConfirmation($PublicationProduct) {
    $dialog=Get-R18BoundPublicationDialog $PublicationProduct
    if(!$dialog){return}
    try{
        # Windows 11 TaskDialog exposes native Buttons as UIA CCPushButton Panes.
        $buttons=@(foreach($node in $dialog.nodes){
            $props=$node.Current
            if($props.ProcessId -ne $dialog.pid -or $props.IsPassword -or !$props.IsEnabled -or $props.IsOffscreen -or
                $props.ControlType -ne [Windows.Automation.ControlType]::Pane -or $props.ClassName -cne 'CCPushButton'){continue}
            if(($props.AutomationId -ceq 'CommandButton_1' -and $props.Name -cin '确定','OK') -or
               ($props.AutomationId -ceq 'CommandButton_2' -and $props.Name -cin '取消','Cancel')){
                [pscustomobject]@{id=$props.AutomationId;caption=$props.Name;handle=[intptr]$props.NativeWindowHandle;
                    runtimeId=($node.GetRuntimeId() -join '.')}
            }
        })
        $confirm=@($buttons|Where-Object id -CEQ 'CommandButton_1')
        $cancel=@($buttons|Where-Object id -CEQ 'CommandButton_2')
        if($confirm.Count -gt 1 -or $cancel.Count -gt 1){throw 'R18_PUBLISH_DIALOG_AMBIGUOUS'}
        if($confirm.Count -ne 1 -or $cancel.Count -ne 1 -or $confirm[0].handle -eq $cancel[0].handle -or
           !$confirm[0].runtimeId -or !$cancel[0].runtimeId){return}
        foreach($button in @($confirm[0],$cancel[0])){
            if(![R18Ui.Native]::IsOwnedPublicationButton($dialog.pid,$dialog.owner,$dialog.handle,$button.handle,$button.caption)){return}
        }
        [pscustomobject]@{dialog=$dialog.handle;pid=$dialog.pid;owner=$dialog.owner;confirm=$confirm[0];cancel=$cancel[0]}
    }catch [Windows.Automation.ElementNotAvailableException]{return}
}

function Get-R18PublicationDialogView {
    $scope=Get-R18Scope
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');workspaceId=$scope.workspaceId;windows=@(
        foreach($window in (Get-R18PublicationWindows)) {
            [ordered]@{name=$window.Current.Name;className=$window.Current.ClassName;pid=$window.Current.ProcessId;
                rows=@(Get-R18PreviewRows $window)}
        }
    )}
}

function Confirm-R18PublishDialog(
    [string]$ActionId='step06-confirm-publication',
    [string]$ParentActionId='step06-publish'
) {
    Set-R18StepPhase 'publish-dialog'
    $scope=Get-R18Scope
    if(($ActionId -cne 'step06-confirm-publication' -or $ParentActionId -cne 'step06-publish') -and
       ($ActionId -cne 'step07-v2-confirm-publication' -or $ParentActionId -cne 'step07-v2-publish')){throw 'R18_ACTION_ID_REQUIRED'}
    $parentPath=Join-Path $RunDir ($ParentActionId+'.intent.json')
    if(![IO.File]::Exists($parentPath)){throw 'R18_PUBLISH_ACTION_NOT_RECORDED'}
    $parent=[IO.File]::ReadAllText($parentPath,[Text.Encoding]::UTF8)|ConvertFrom-Json
    if($parent.actionId -cne $ParentActionId -or $parent.workspaceId -cne $scope.workspaceId -or
        $parent.control -cne '发布当前计划'){throw 'R18_PUBLISH_ACTION_NOT_RECORDED'}
    $timer=[Diagnostics.Stopwatch]::StartNew()
    do{
        $target=Get-R18PublishConfirmation $scope.product
        if($target){break}
        Start-Sleep -Milliseconds 150
    }while($timer.ElapsedMilliseconds -lt 5000)
    if(!$target){throw 'R18_PUBLISH_DIALOG_NOT_READY'}
    Set-R18StepPhase 'publish-confirm'
    $record=Save-R18Intent $ActionId $target.confirm.caption $scope.workspaceId
    $liveScope=Get-R18Scope
    $fresh=Get-R18PublishConfirmation $liveScope.product
    if(!$fresh -or $liveScope.workspaceId -cne $scope.workspaceId -or
        $fresh.dialog -ne $target.dialog -or $fresh.pid -ne $target.pid -or $fresh.owner -ne $target.owner -or
        $fresh.confirm.handle -ne $target.confirm.handle -or $fresh.confirm.runtimeId -cne $target.confirm.runtimeId -or
        $fresh.confirm.caption -cne $target.confirm.caption -or $fresh.cancel.handle -ne $target.cancel.handle -or
        $fresh.cancel.runtimeId -cne $target.cancel.runtimeId -or $fresh.cancel.caption -cne $target.cancel.caption){
        throw 'R18_PUBLISH_DIALOG_DRIFT'
    }
    [R18Ui.Native]::PostOwnedPublicationConfirmation($fresh.pid,$fresh.owner,$fresh.dialog,$fresh.confirm.handle,$fresh.confirm.caption)
    $record
}
