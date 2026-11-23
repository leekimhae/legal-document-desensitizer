# Definitions only. The parent binds exact option labels from fresh UI reads.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))

function Read-R18FieldValue([string]$FieldName,[string]$AreaName,[string]$TypeName='ComboBox') {
    $scope=Get-R18Scope
    Wait-R18UiRead {
        $bound=Get-R18ScopedUiField $scope $AreaName ('^'+[regex]::Escape($FieldName)+'\s*$') $TypeName
        $bound.field.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value
    } 'R18_UI_FIELD_TIMEOUT'
}

function Get-R18Step4Options([string[]]$FieldNames,[string]$AreaName='逐项核对替换建议') {
    $null=Assert-R18ActiveCase
    foreach($fieldName in $FieldNames){
        [ordered]@{field=$fieldName;area=$AreaName;current=Read-R18FieldValue $fieldName $AreaName;
            options=@(Get-R18Options $fieldName $AreaName)}
    }
}

function Set-R18ReviewSummary([string]$Pattern,[bool]$Expanded) {
    $result=Expand-R18Summary $Pattern $Expanded
    if($result.status -cnotin 'INVOKED','ALREADY_SET'){throw 'R18_SUMMARY_STATE_BLOCKED'}
}

function Get-R18PanelTexts([string]$AreaName) {
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Text)
    $area=Get-R18Area $AreaName
    (@($area.FindAll([Windows.Automation.TreeScope]::Descendants,$condition) | ForEach-Object {$_.Current.Name}) -join '')
}

function Test-R18QuickDecision([string]$KindOption,[string]$AreaName) {
    $label=if($KindOption -ceq '保留原文'){'保留原文'}else{'确认建议替换'}
    $text=Get-R18PanelTexts $AreaName
    [regex]::Matches($text,[regex]::Escape('本次选择：'+$label+'；点击下方按钮后保存。')).Count -eq 1
}

function Prepare-R18RowDecision {
    param([Parameter(Mandatory)][string]$RowOption,[Parameter(Mandatory)][string]$KindOption,
        [string]$Token='',[string]$Actor='WB08-final-001')
    $areaName='逐项核对替换建议'
    Set-R18StepPhase 'row-wait'
    $null=Wait-R18Control '^读取本案复核数据$'
    Set-R18StepPhase 'row-collapse'
    Set-R18ReviewSummary '^批量复核（可选，先查看影响范围）$' $false
    Set-R18StepPhase 'row-select'
    $null=Set-R18Choice '复核行' $RowOption $areaName
    Set-R18StepPhase 'row-kind'
    if($KindOption -cin '确认建议','保留原文'){
        $label=if($KindOption -ceq '保留原文'){'保留原文'}else{'确认建议替换'}
        $choice=Invoke-R18Button ('^'+[regex]::Escape($label)+'$') ($stage.id+'-choose-kind') $areaName -ExpectedPage '03' -ActionPattern Toggle
        if($choice.status -cnotin @('INVOKED','ALREADY_SET')){return $choice}
        Set-R18StepPhase 'row-kind-readback'
        $null=Wait-R18UiRead {if(Test-R18QuickDecision $KindOption $areaName){$true}} 'R18_QUICK_DECISION_READBACK' 4000
    }else{
        # The renderer keeps this section open for edit/revoke only.
        Set-R18ReviewSummary '^指定代称或撤销已有决定$' $true
        $null=Set-R18Choice '操作' $KindOption $areaName
    }
    if($Token){
        Set-R18StepPhase 'row-alias'
        $null=Set-R18Edit '^指定代称$' $Token $areaName
    }
    Set-R18StepPhase 'row-actor'
    $null=Set-R18Edit '^操作人标识$' $Actor $areaName
    Set-R18StepPhase 'row-prepared-readback'
    [ordered]@{status='PREPARED_NOT_SUBMITTED';rowOption=$RowOption;kindOption=$KindOption;token=$Token;actor=$Actor;view=Get-R18View}
}

function Submit-R18RowDecision {
    param([Parameter(Mandatory)][string]$RowOption,[Parameter(Mandatory)][string]$KindOption,
        [Parameter(Mandatory)][string]$ActionId,[string]$Token='',[string]$Actor='WB08-final-001')
    $areaName='逐项核对替换建议'
    Set-R18StepPhase 'row-readback'
    $before=Get-R18View
    Set-R18StepPhase 'row-submit'
    $intent=Invoke-R18Button '^确认并写入这处决定$' $ActionId $areaName -BeforeInvoke {
        Set-R18StepPhase 'row-readback'
        if((Read-R18FieldValue '复核行' $areaName) -cne $RowOption){throw 'R18_ROW_CHANGED_BEFORE_SUBMIT'}
        if($KindOption -cin '确认建议','保留原文'){
            if(!(Test-R18QuickDecision $KindOption $areaName)){throw 'R18_QUICK_DECISION_READBACK'}
        }elseif((Read-R18FieldValue '操作' $areaName) -cne $KindOption){throw 'R18_KIND_CHANGED_BEFORE_SUBMIT'}
        if((Read-R18FieldValue '操作人标识' $areaName 'Edit') -cne $Actor){throw 'R18_ACTOR_CHANGED_BEFORE_SUBMIT'}
        if($Token -and (Read-R18FieldValue '指定代称' $areaName 'Edit') -cne $Token){throw 'R18_ALIAS_CHANGED_BEFORE_SUBMIT'}
        Set-R18StepPhase 'row-submit'
    }
    if($intent.status -cne 'INVOKED'){return $intent}
    [ordered]@{status='SUBMITTED';intent=$intent;rowOption=$RowOption;kindOption=$KindOption;before=$before}
}

function Prepare-R18EnterpriseBatch {
    param([Parameter(Mandatory)][string]$OperationOption,[Parameter(Mandatory)][string]$MethodOption,
        [Parameter(Mandatory)][string]$AxisOption,[Parameter(Mandatory)][string]$OrganizationCheckbox,
        [string]$Actor='WB08-final-001')
    $areaName='逐项核对替换建议'
    Set-R18StepPhase 'batch-wait'
    $null=Wait-R18Control '^读取本案复核数据$'
    Set-R18StepPhase 'batch-details'
    Set-R18ReviewSummary '^指定代称或撤销已有决定$' $false
    Set-R18ReviewSummary '^批量复核（可选，先查看影响范围）$' $true
    Set-R18StepPhase 'batch-options'
    $null=Set-R18Choice '操作' $OperationOption $areaName
    Set-R18StepPhase 'batch-method'
    $null=Set-R18Choice '方式' $MethodOption $areaName
    Set-R18StepPhase 'batch-axis'
    $null=Set-R18Choice '范围轴' $AxisOption $areaName
    Set-R18StepPhase 'batch-category'
    $areaRoot=Get-R18Area $areaName
    $checkType=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::CheckBox)
    $boxes=@($areaRoot.FindAll([Windows.Automation.TreeScope]::Descendants,$checkType))
    $boxNames=@($boxes|ForEach-Object {$_.Current.Name})
    if(@($boxNames|Where-Object {$_ -ceq $OrganizationCheckbox}).Count -ne 1 -or @($boxNames|Select-Object -Unique).Count -ne $boxNames.Count){throw 'R18_BATCH_CATEGORY_SCOPE_NOT_UNIQUE'}
    foreach($boxName in $boxNames){$null=Set-R18Check ('^'+[regex]::Escape($boxName)+'$') ($boxName -ceq $OrganizationCheckbox) $areaName}
    Set-R18StepPhase 'batch-actor'
    $null=Set-R18Edit '^操作人标识$' $Actor $areaName
    Set-R18StepPhase 'batch-prepared-readback'
    [ordered]@{status='PREPARED_NOT_PLANNED';operation=$OperationOption;method=$MethodOption;axis=$AxisOption;selectedCategory=$OrganizationCheckbox;allCategories=$boxNames;view=Get-R18View}
}

function Assert-R18BatchSelection([string]$Category) {
    $areaName='逐项核对替换建议'
    $facts=[ordered]@{
        operationMatches=(Read-R18FieldValue '操作' $areaName) -ceq '批量替换'
        methodMatches=(Read-R18FieldValue '方式' $areaName) -ceq '接受建议代称'
        axisMatches=(Read-R18FieldValue '范围轴' $areaName) -ceq '类别'
        checkboxStatesValid=$true
    }
    $checked=@(foreach($box in (Get-R18TypedNodes (Get-R18Area $areaName) ([Windows.Automation.ControlType]::CheckBox))){
        $state=$box.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern).Current.ToggleState.ToString()
        if($state -cnotin 'On','Off'){$facts.checkboxStatesValid=$false}
        if($state -ceq 'On'){$box.Current.Name}
    })
    $facts.checkedCategoryCount=$checked.Count
    $facts.categoryMatches=$checked.Count -eq 1 -and $checked[0] -ceq $Category
    Set-R18ReadbackFacts $facts
    if(!$facts.operationMatches -or !$facts.methodMatches -or !$facts.axisMatches -or
        !$facts.categoryMatches -or !$facts.checkboxStatesValid){throw 'R18_BATCH_SELECTION_CHANGED'}
}

function Get-R18PlanParagraphs($Group) {
    foreach($paragraph in (Get-R18RawChildren $Group | Where-Object {$_.Current.ControlType -eq [Windows.Automation.ControlType]::Group})){
        Get-R18ScopedText $paragraph
    }
}

function Measure-R18BatchPlan([string[]]$Paragraphs,[string[]]$Items,[string]$Category) {
    $token=@{'企业名称'='企业';'电子邮箱'='邮箱';'姓名'='姓名'}[$Category]
    $summaryPattern='^计划影响\s*(?<affected>[0-9]+)\s*处[，,]\s*已生效\s*(?<unchanged>[0-9]+)\s*处。$'
    $summaries=@($Paragraphs | Where-Object {$_ -cmatch '^计划影响'})
    $affected=0;$unchanged=0;$countsValid=$false
    if($summaries.Count -eq 1){
        $summary=[regex]::Match($summaries[0],$summaryPattern)
        $countsValid=$summary.Success -and [int]::TryParse($summary.Groups['affected'].Value,[ref]$affected) -and
            [int]::TryParse($summary.Groups['unchanged'].Value,[ref]$unchanged)
    }
    $ids=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    $matched=0
    if($token){
        $rowPattern='^\s*(?<id>[^：\s]+)\s*：[^→\r\n]+→\s*confirm\s*【'+$token+'[0-9]+】\s*$'
        foreach($text in $Items){
            $match=[regex]::Match($text,$rowPattern)
            if($match.Success){$matched++;$null=$ids.Add($match.Groups['id'].Value)}
        }
    }
    [ordered]@{summaryCount=$summaries.Count;countsParsed=$countsValid;plannedCount=$affected;unchangedCount=$unchanged;
        listedRowCount=@($Items).Count;matchingRowCount=$matched;uniqueRowCount=$ids.Count;categorySupported=[bool]$token;
        ready=($countsValid -and $affected -gt 0 -and $affected -eq @($Items).Count -and $affected -eq $matched -and $matched -eq $ids.Count)}
}

function Get-R18BatchPlanFacts($Area,[string]$Category) {
    $apply=@(Get-R18TypedNodes $Area ([Windows.Automation.ControlType]::Button) |
        Where-Object {!$_.Current.IsPassword -and $_.Current.Name -ceq '确认并写入批量决定'})
    $paragraphs=@();$listCount=0;$items=@()
    if($apply.Count -eq 1){
        # Chromium can flatten the plan div. Its paragraph, List and apply button
        # remain adjacent in raw sibling order, even with other lists in the area.
        $walker=[Windows.Automation.TreeWalker]::RawViewWalker
        $list=$walker.GetPreviousSibling($apply[0])
        if($list -and $list.Current.ControlType -eq [Windows.Automation.ControlType]::List){
            $listCount=1
            $paragraph=$walker.GetPreviousSibling($list)
            if($paragraph -and $paragraph.Current.ControlType -eq [Windows.Automation.ControlType]::Group){
                $paragraphs=@(Get-R18ScopedText $paragraph)
            }
            $items=@(Get-R18RawChildren $list | Where-Object {$_.Current.ControlType -eq [Windows.Automation.ControlType]::ListItem} |
                ForEach-Object {if($_.Current.Name){$_.Current.Name}else{Get-R18ScopedText $_}})
        }
    }
    $facts=Measure-R18BatchPlan $paragraphs $items $Category
    $facts.applyControlCount=$apply.Count
    $facts.planListCount=$listCount
    $facts.applyEnabled=$apply.Count -eq 1 -and $apply[0].Current.IsEnabled
    $facts.ready=$facts.ready -and $facts.applyEnabled -and $listCount -eq 1
    $facts
}

function Wait-R18PlanReadback([Alias('Read')][scriptblock]$PlanFactsProbe,[Alias('Code')][string]$PlanFailureCode) {
    $null=Wait-R18UiRead {
        $planFacts=& $PlanFactsProbe
        Set-R18ReadbackFacts $planFacts
        if($planFacts.ready){$true}
    } $PlanFailureCode 4000
}

function Invoke-R18BatchStep([ValidateSet('plan','apply')][string]$Mode,[string]$ActionId,[string]$Category) {
    $areaName='逐项核对替换建议'
    $isPlan=$Mode -ceq 'plan'
    $label=if($isPlan){'查看批量影响计划'}else{'确认并写入批量决定'}
    if(!$isPlan){
        Set-R18StepPhase 'batch-readback'
        Wait-R18PlanReadback {Get-R18BatchPlanFacts (Get-R18Area $areaName) $Category} 'R18_BATCH_PLAN_UNVERIFIED'
    }else{Set-R18StepPhase 'batch-plan'}
    Invoke-R18Button ('^'+$label+'$') $ActionId $areaName -BeforeInvoke {
        Set-R18StepPhase 'batch-readback'
        Assert-R18BatchSelection $Category
        $actorMatches=(Read-R18FieldValue '操作人标识' $areaName 'Edit') -ceq 'WB08-final-001'
        Set-R18ReadbackFacts @{actorMatches=$actorMatches}
        if(!$actorMatches){throw 'R18_ACTOR_CHANGED_BEFORE_SUBMIT'}
        if(!$isPlan){
            $facts=Get-R18BatchPlanFacts (Get-R18Area $areaName) $Category
            Set-R18ReadbackFacts $facts
            if(!$facts.ready){throw 'R18_BATCH_PLAN_UNVERIFIED'}
        }
        Set-R18StepPhase ('batch-'+$Mode)
    }
}

function Prepare-R18ManualSingle {
    param([Parameter(Mandatory)][string]$DocumentOption,[Parameter(Mandatory)][string]$CategoryOption,
        [Parameter(Mandatory)][string]$ScopeOption,[string]$Text='林示例',
        [string]$Token='【姓名99】',[string]$Actor='WB08-final-001')
    Set-R18StepPhase 'manual-binding'
    $scopeProof=Wait-R18UiRead {Assert-R18ActiveCase} 'R18_UI_SCOPE_TIMEOUT'
    if($DocumentOption -cne (Get-R18MaterialId '01-同名甲-合成.txt') -or $scopeProof.materials.materialId -cnotcontains $DocumentOption){throw 'R18_MANUAL_NOT_CURRENT_TXT01'}
    if($ScopeOption -cne '仅本处' -or $CategoryOption -cne 'name' -or $Text -cne '林示例' -or $Token -cne '【姓名99】'){throw 'R18_MANUAL_SINGLE_SCOPE_DIFFERS'}
    $areaName='选择原文并先看影响范围'
    Set-R18StepPhase 'manual-material'
    $null=Set-R18Choice '材料' $DocumentOption $areaName
    Set-R18StepPhase 'manual-category'
    $null=Set-R18Choice '类别' $CategoryOption $areaName
    Set-R18StepPhase 'manual-scope'
    $null=Set-R18Choice '范围' $ScopeOption $areaName
    Set-R18StepPhase 'manual-alias'
    $null=Set-R18Edit '^指定代称（可留空使用建议）$' $Token $areaName
    Set-R18StepPhase 'manual-actor'
    $null=Set-R18Edit '^操作人标识$' $Actor $areaName
    Set-R18StepPhase 'manual-selection'
    $selection=Select-R18SingleText $Text
    Set-R18StepPhase 'manual-prepared-readback'
    [ordered]@{status='PREPARED_NOT_PLANNED';documentId=$DocumentOption;category=$CategoryOption;scope=$ScopeOption;token=$Token;selection=$selection;view=Get-R18View}
}

function Assert-R18ManualScope {
    Set-R18StepPhase 'manual-readback'
    $area='选择原文并先看影响范围'
    $facts=Get-R18ManualSelectionFacts (Get-R18Area $area) '已选 27–30'
    $facts.materialMatches=(Read-R18FieldValue '材料' $area) -ceq (Get-R18MaterialId '01-同名甲-合成.txt')
    $facts.categoryMatches=(Read-R18FieldValue '类别' $area) -ceq 'name'
    $facts.scopeMatches=(Read-R18FieldValue '范围' $area) -ceq '仅本处'
    $facts.tokenMatches=(Read-R18FieldValue '指定代称（可留空使用建议）' $area 'Edit') -ceq '【姓名99】'
    $facts.actorMatches=(Read-R18FieldValue '操作人标识' $area 'Edit') -ceq 'WB08-final-001'
    Set-R18ReadbackFacts $facts
    if(!$facts.materialMatches -or !$facts.categoryMatches -or !$facts.scopeMatches -or !$facts.tokenMatches -or
        !$facts.actorMatches -or $facts.selectionStatusCount -ne 1 -or $facts.matchingSelectionCount -ne 1){throw 'R18_MANUAL_SCOPE_CHANGED'}
}

function Get-R18ManualPlanFacts($Area,[string]$DocumentId=(Get-R18MaterialId '01-同名甲-合成.txt')) {
    $headings=@(Get-R18ManualHeadings $Area '^这一次选词会做什么$')
    $absent=@(Get-R18ManualHeadings $Area '^还没有选区$')
    $buttons=@(Get-R18TypedNodes $Area ([Windows.Automation.ControlType]::Button))
    $apply=@($buttons | Where-Object {$_.Current.Name -ceq '确认并写入规则'})
    $plan=@($buttons | Where-Object {$_.Current.Name -ceq '查看影响范围'})
    $facts=[ordered]@{headingCount=$headings.Count;noPlanHeadingCount=$absent.Count;summaryCount=0;
        plannedMaterialCount=0;plannedHitCount=0;plannedCharacterCount=0;enumeratedCharacterCount=0;engineCharacterCount=0;
        materialItemCount=0;manualAlertCount=(Get-R18ManualAlertCount $Area);
        applyControlCount=$apply.Count;planControlCount=$plan.Count;applyEnabled=($apply.Count -eq 1 -and $apply[0].Current.IsEnabled);
        planEnabled=($plan.Count -eq 1 -and $plan[0].Current.IsEnabled);headingOffscreen=$false;
        materialItemMatches=$false;countsParsed=$false;ready=$false}
    if($headings.Count -ne 1){return $facts}
    $facts.headingOffscreen=$headings[0].Current.IsOffscreen
    # Chromium exposes the h3 as Text and the reach p as a Group with Text
    # children. The per-material List immediately follows the reach paragraph.
    $parts=@(Get-R18ManualSectionSiblings $headings[0])
    $summaries=@(for($index=0;$index -lt $parts.Count;$index++){
        $part=$parts[$index]
        if($part.Current.ControlType -eq [Windows.Automation.ControlType]::Group){
            $line=Get-R18ScopedText $part
            if($line -cmatch '^影响'){@{text=$line;index=$index}}
        }
    })
    $facts.summaryCount=$summaries.Count
    if($summaries.Count -ne 1){return $facts}
    $match=[regex]::Match($summaries[0].text,
        '^影响\s*([0-9]+)\s*份材料、\s*([0-9]+)\s*处、共\s*([0-9]+)\s*字——只落在一份材料里。（枚举自身求和\s*([0-9]+)\s*字，引擎统计\s*([0-9]+)\s*字。）$')
    if(!$match.Success){return $facts}
    $keys=@('plannedMaterialCount','plannedHitCount','plannedCharacterCount','enumeratedCharacterCount','engineCharacterCount')
    for($i=0;$i -lt $keys.Count;$i++){
        $count=0
        if(![int]::TryParse($match.Groups[$i+1].Value,[ref]$count)){return $facts}
        $facts[$keys[$i]]=$count
    }
    $facts.countsParsed=$true
    $listIndex=$summaries[0].index+1
    if($listIndex -lt $parts.Count -and $parts[$listIndex].Current.ControlType -eq [Windows.Automation.ControlType]::List){
        $items=@(Get-R18RawChildren $parts[$listIndex] | Where-Object {$_.Current.ControlType -eq [Windows.Automation.ControlType]::ListItem})
        $facts.materialItemCount=$items.Count
        if($items.Count -eq 1 -and $DocumentId){
            $itemText=Get-R18ScopedText $items[0]
            if(!$itemText){$itemText=$items[0].Current.Name}
            $facts.materialItemMatches=$itemText -cmatch ('^'+[regex]::Escape($DocumentId)+'：\s*1\s*处、\s*3\s*字$')
        }
    }
    $facts.ready=$facts.applyEnabled -and $facts.planEnabled -and $facts.manualAlertCount -eq 0 -and
        $facts.noPlanHeadingCount -eq 0 -and $facts.materialItemMatches -and
        $facts.plannedMaterialCount -eq 1 -and $facts.plannedHitCount -eq 1 -and
        $facts.plannedCharacterCount -eq 3 -and $facts.enumeratedCharacterCount -eq 3 -and $facts.engineCharacterCount -eq 3
    $facts
}

function Wait-R18ManualPlan([int]$ManualPlanBudgetMs=4000) {
    Set-R18StepPhase 'manual-readback'
    Wait-R18UiRead {
        $manualPlanFacts=Get-R18ManualPlanFacts (Get-R18Area '选择原文并先看影响范围')
        Set-R18ReadbackFacts $manualPlanFacts
        if($manualPlanFacts.manualAlertCount){throw 'R18_MANUAL_PRODUCT_REFUSED'}
        if($manualPlanFacts.ready){$manualPlanFacts}
    } 'R18_MANUAL_PLAN_NOT_ONE_OCCURRENCE' $ManualPlanBudgetMs
}

function Wait-R18ManualApplied([string]$ExpectedDocumentId,[int]$ManualApplyBudgetMs=210000) {
    Set-R18StepPhase 'manual-readback'
    Wait-R18UiRead {
        $area=Get-R18Area '选择原文并先看影响范围'
        $rows=@(Get-R18ManualRuleRows $area | Where-Object {
            !$_.withdrawn -and $_.text -cmatch ('^仅本处\s*·\s*'+[regex]::Escape($ExpectedDocumentId)+
                '\s*\[27,\s*30\)\s*·\s*1\s*处\s*·\s*代称\s*【姓名99】$')
        })
        $facts=[ordered]@{ruleRowCount=$rows.Count;manualAlertCount=(Get-R18ManualAlertCount $area)}
        Set-R18ReadbackFacts $facts
        if($facts.manualAlertCount){throw 'R18_MANUAL_PRODUCT_REFUSED'}
        if($rows.Count -eq 1){$facts}
        if($rows.Count -gt 1){throw 'R18_MANUAL_WRITE_READBACK'}
    } 'R18_MANUAL_WRITE_READBACK' $ManualApplyBudgetMs
}

function Wait-R18ManualWithdrawn([string]$ExpectedRuleId,[int]$ManualWithdrawBudgetMs=210000) {
    Set-R18StepPhase 'manual-readback'
    Wait-R18UiRead {
        $area=Get-R18Area '选择原文并先看影响范围'
        $facts=(Find-R18ManualWithdrawal $area $ExpectedRuleId).facts
        $facts.manualAlertCount=Get-R18ManualAlertCount $area
        Set-R18ReadbackFacts $facts
        if($facts.manualAlertCount){throw 'R18_MANUAL_PRODUCT_REFUSED'}
        if($facts.ruleRowCount -eq 1 -and $facts.ruleAlreadyWithdrawn -and $facts.withdrawButtonCount -eq 0){$facts}
    } 'R18_MANUAL_RULE_READBACK' $ManualWithdrawBudgetMs
}
