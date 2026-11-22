# Definitions only. The parent binds exact option labels from fresh UI reads.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))

function Read-R18FieldValue([string]$FieldName,[string]$AreaName,[string]$TypeName='ComboBox') {
    $areaRoot=Get-R18Area $AreaName
    $uiField=Find-R18Element $areaRoot ('^'+[regex]::Escape($FieldName)+'\s*$') $TypeName
    $uiField.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value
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
    Set-R18StepPhase 'row-select'
    $null=Wait-R18Control '^读取本案复核数据$'
    Set-R18ReviewSummary '^批量复核（可选，先查看影响范围）$' $false
    $null=Set-R18Choice '复核行' $RowOption $areaName
    Set-R18StepPhase 'row-kind'
    if($KindOption -cin '确认建议','保留原文'){
        $label=if($KindOption -ceq '保留原文'){'保留原文'}else{'确认建议替换'}
        $choice=Invoke-R18Button ('^'+[regex]::Escape($label)+'$') ($stage.id+'-choose-kind') $areaName -ExpectedPage '03' -ActionPattern Toggle
        if($choice.status -cnotin @('INVOKED','ALREADY_SET')){return $choice}
        $timer=[Diagnostics.Stopwatch]::StartNew()
        while(!(Test-R18QuickDecision $KindOption $areaName)){
            if($timer.ElapsedMilliseconds -ge 4000){throw 'R18_QUICK_DECISION_READBACK'}
            Start-Sleep -Milliseconds 100
        }
    }else{
        # The renderer keeps this section open for edit/revoke only.
        Set-R18ReviewSummary '^指定代称或撤销已有决定$' $true
        $null=Set-R18Choice '操作' $KindOption $areaName
    }
    Set-R18StepPhase 'row-fields'
    if($Token){$null=Set-R18Edit '^指定代称$' $Token $areaName}
    $null=Set-R18Edit '^操作人标识$' $Actor $areaName
    [ordered]@{status='PREPARED_NOT_SUBMITTED';rowOption=$RowOption;kindOption=$KindOption;token=$Token;actor=$Actor;view=Get-R18View}
}

function Submit-R18RowDecision {
    param([Parameter(Mandatory)][string]$RowOption,[Parameter(Mandatory)][string]$KindOption,
        [Parameter(Mandatory)][string]$ActionId,[string]$Token='',[string]$Actor='WB08-final-001')
    $areaName='逐项核对替换建议'
    Set-R18StepPhase 'row-submit'
    $before=Get-R18View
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
    Set-R18StepPhase 'batch-details'
    $null=Wait-R18Control '^读取本案复核数据$'
    Set-R18ReviewSummary '^指定代称或撤销已有决定$' $false
    Set-R18ReviewSummary '^批量复核（可选，先查看影响范围）$' $true
    Set-R18StepPhase 'batch-options'
    $null=Set-R18Choice '操作' $OperationOption $areaName
    $null=Set-R18Choice '方式' $MethodOption $areaName
    $null=Set-R18Choice '范围轴' $AxisOption $areaName
    $areaRoot=Get-R18Area $areaName
    $checkType=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::CheckBox)
    $boxes=@($areaRoot.FindAll([Windows.Automation.TreeScope]::Descendants,$checkType))
    $boxNames=@($boxes|ForEach-Object {$_.Current.Name})
    if(@($boxNames|Where-Object {$_ -ceq $OrganizationCheckbox}).Count -ne 1 -or @($boxNames|Select-Object -Unique).Count -ne $boxNames.Count){throw 'R18_BATCH_CATEGORY_SCOPE_NOT_UNIQUE'}
    foreach($boxName in $boxNames){$null=Set-R18Check ('^'+[regex]::Escape($boxName)+'$') ($boxName -ceq $OrganizationCheckbox) $areaName}
    $null=Set-R18Edit '^操作人标识$' $Actor $areaName
    [ordered]@{status='PREPARED_NOT_PLANNED';operation=$OperationOption;method=$MethodOption;axis=$AxisOption;selectedCategory=$OrganizationCheckbox;allCategories=$boxNames;view=Get-R18View}
}

function Assert-R18BatchSelection([string]$Category) {
    $areaName='逐项核对替换建议'
    foreach($field in @(@('操作','批量替换'),@('方式','接受建议代称'),@('范围轴','类别'))){
        if((Read-R18FieldValue $field[0] $areaName) -cne $field[1]){throw 'R18_BATCH_SELECTION_CHANGED'}
    }
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::CheckBox)
    $boxes=@((Get-R18Area $areaName).FindAll([Windows.Automation.TreeScope]::Descendants,$condition))
    $checked=@(foreach($box in $boxes){
        $state=$box.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern).Current.ToggleState.ToString()
        if($state -cnotin 'On','Off'){throw 'R18_BATCH_SELECTION_CHANGED'}
        if($state -ceq 'On'){$box.Current.Name}
    })
    if($checked.Count -ne 1 -or $checked[0] -cne $Category){throw 'R18_BATCH_SELECTION_CHANGED'}
}

function Invoke-R18BatchStep([ValidateSet('plan','apply')][string]$Mode,[string]$ActionId,[string]$Category) {
    $areaName='逐项核对替换建议'
    $isPlan=$Mode -ceq 'plan'
    $label=if($isPlan){'查看批量影响计划'}else{'确认并写入批量决定'}
    $token=@{'企业名称'='企业';'电子邮箱'='邮箱';'姓名'='姓名'}[$Category]
    Set-R18StepPhase ('batch-'+$Mode)
    Invoke-R18Button ('^'+$label+'$') $ActionId $areaName -BeforeInvoke {
        Set-R18StepPhase 'batch-readback'
        Assert-R18BatchSelection $Category
        if((Read-R18FieldValue '操作人标识' $areaName 'Edit') -cne 'WB08-final-001'){throw 'R18_ACTOR_CHANGED_BEFORE_SUBMIT'}
        if(!$isPlan){
            $text=Get-R18PanelTexts $areaName
            $plan=[regex]::Matches($text,'计划影响\s+([1-9]\d*)\s+处[，,]\s*已生效\s+\d+\s+处')
            $rows=[regex]::Matches($text,'→\s*confirm\s*【'+$token+'\d+】')
            if(!$token -or $plan.Count -ne 1 -or $rows.Count -ne [int]$plan[0].Groups[1].Value){throw 'R18_BATCH_PLAN_UNVERIFIED'}
        }
        Set-R18StepPhase ('batch-'+$Mode)
    }
}

function Prepare-R18ManualSingle {
    param([Parameter(Mandatory)][string]$DocumentOption,[Parameter(Mandatory)][string]$CategoryOption,
        [Parameter(Mandatory)][string]$ScopeOption,[string]$Text='林示例',
        [string]$Token='【姓名99】',[string]$Actor='WB08-final-001')
    $scopeProof=Assert-R18ActiveCase
    if($DocumentOption -cne (Get-R18MaterialId '01-同名甲-合成.txt') -or $scopeProof.materials.materialId -cnotcontains $DocumentOption){throw 'R18_MANUAL_NOT_CURRENT_TXT01'}
    if($ScopeOption -cne '仅本处' -or $CategoryOption -cne 'name' -or $Text -cne '林示例' -or $Token -cne '【姓名99】'){throw 'R18_MANUAL_SINGLE_SCOPE_DIFFERS'}
    $areaName='选择原文并先看影响范围'
    Set-R18StepPhase 'manual-fields'
    $null=Set-R18Choice '材料' $DocumentOption $areaName
    $null=Set-R18Choice '类别' $CategoryOption $areaName
    $null=Set-R18Choice '范围' $ScopeOption $areaName
    $null=Set-R18Edit '^指定代称（可留空使用建议）$' $Token $areaName
    $null=Set-R18Edit '^操作人标识$' $Actor $areaName
    Set-R18StepPhase 'manual-selection'
    $selection=Select-R18SingleText $Text
    [ordered]@{status='PREPARED_NOT_PLANNED';documentId=$DocumentOption;category=$CategoryOption;scope=$ScopeOption;token=$Token;selection=$selection;view=Get-R18View}
}

function Assert-R18ManualScope {
    Set-R18StepPhase 'manual-readback'
    $area='选择原文并先看影响范围'
    if((Read-R18FieldValue '材料' $area) -cne (Get-R18MaterialId '01-同名甲-合成.txt') -or
        (Read-R18FieldValue '类别' $area) -cne 'name' -or (Read-R18FieldValue '范围' $area) -cne '仅本处' -or
        (Read-R18FieldValue '指定代称（可留空使用建议）' $area 'Edit') -cne '【姓名99】' -or
        (Read-R18FieldValue '操作人标识' $area 'Edit') -cne 'WB08-final-001' -or
        [regex]::Matches((Get-R18PanelTexts $area),'已选\s+27–30(?!\d)').Count -ne 1){throw 'R18_MANUAL_SCOPE_CHANGED'}
}
