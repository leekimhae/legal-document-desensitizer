# Definitions only. The parent binds exact option labels from fresh UI reads.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))

function Read-R15FieldValue([string]$FieldName,[string]$AreaName,[string]$TypeName='ComboBox') {
    $areaRoot=Get-R15Area $AreaName
    $uiField=Find-R15Element $areaRoot ('^'+[regex]::Escape($FieldName)+'\s*$') $TypeName
    $uiField.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value
}

function Get-R15Step4Options([string[]]$FieldNames,[string]$AreaName='逐项核对替换建议') {
    $null=Assert-R15ActiveCase
    foreach($fieldName in $FieldNames){
        [ordered]@{field=$fieldName;area=$AreaName;current=Read-R15FieldValue $fieldName $AreaName;
            options=@(Get-R15Options $fieldName $AreaName)}
    }
}

function Prepare-R15RowDecision {
    param([Parameter(Mandatory)][string]$RowOption,[Parameter(Mandatory)][string]$KindOption,
        [string]$Token='',[string]$Actor='WB08-final-001')
    $areaName='逐项核对替换建议'
    $null=Wait-R15Control '^读取本案复核数据$'
    $null=Expand-R15Summary '^批量复核（可选，先查看影响范围）$' $false
    $null=Set-R15Choice '复核行' $RowOption $areaName
    # Row selection can rerender and collapse the controlled details element.
    # Reacquire/expand it after choosing the row, before finding the operation.
    $null=Expand-R15Summary '^指定代称或撤销已有决定$' $true
    $null=Set-R15Choice '操作' $KindOption $areaName
    if($Token){$null=Set-R15Edit '^指定代称$' $Token $areaName}
    $null=Set-R15Edit '^操作人标识$' $Actor $areaName
    [ordered]@{status='PREPARED_NOT_SUBMITTED';rowOption=$RowOption;kindOption=$KindOption;token=$Token;actor=$Actor;view=Get-R15View}
}

function Submit-R15RowDecision {
    param([Parameter(Mandatory)][string]$RowOption,[Parameter(Mandatory)][string]$KindOption,
        [Parameter(Mandatory)][string]$ActionId,[string]$Token='',[string]$Actor='WB08-final-001')
    $areaName='逐项核对替换建议'
    # Changing edit/revoke back to confirm/keep can collapse this controlled
    # details element. Expand again for an exact operation-value readback.
    $null=Expand-R15Summary '^指定代称或撤销已有决定$' $true
    if((Read-R15FieldValue '复核行' $areaName) -cne $RowOption){throw 'R15_ROW_CHANGED_BEFORE_SUBMIT'}
    if((Read-R15FieldValue '操作' $areaName) -cne $KindOption){throw 'R15_KIND_CHANGED_BEFORE_SUBMIT'}
    if((Read-R15FieldValue '操作人标识' $areaName 'Edit') -cne $Actor){throw 'R15_ACTOR_CHANGED_BEFORE_SUBMIT'}
    if($Token -and (Read-R15FieldValue '指定代称' $areaName 'Edit') -cne $Token){throw 'R15_ALIAS_CHANGED_BEFORE_SUBMIT'}
    $before=Get-R15View
    $intent=Invoke-R15Button '^确认并写入这处决定$' $ActionId $areaName
    [ordered]@{status='SUBMITTED';intent=$intent;rowOption=$RowOption;kindOption=$KindOption;before=$before}
}

function Prepare-R15EnterpriseBatch {
    param([Parameter(Mandatory)][string]$OperationOption,[Parameter(Mandatory)][string]$MethodOption,
        [Parameter(Mandatory)][string]$AxisOption,[Parameter(Mandatory)][string]$OrganizationCheckbox,
        [string]$Actor='WB08-final-001')
    $areaName='逐项核对替换建议'
    $null=Wait-R15Control '^读取本案复核数据$'
    $null=Expand-R15Summary '^指定代称或撤销已有决定$' $false
    $null=Expand-R15Summary '^批量复核（可选，先查看影响范围）$' $true
    $null=Set-R15Choice '操作' $OperationOption $areaName
    $null=Set-R15Choice '方式' $MethodOption $areaName
    $null=Set-R15Choice '范围轴' $AxisOption $areaName
    $areaRoot=Get-R15Area $areaName
    $checkType=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::CheckBox)
    $boxes=@($areaRoot.FindAll([Windows.Automation.TreeScope]::Descendants,$checkType))
    $boxNames=@($boxes|ForEach-Object {$_.Current.Name})
    if(@($boxNames|Where-Object {$_ -ceq $OrganizationCheckbox}).Count -ne 1 -or @($boxNames|Select-Object -Unique).Count -ne $boxNames.Count){throw 'R15_BATCH_CATEGORY_SCOPE_NOT_UNIQUE'}
    foreach($boxName in $boxNames){$null=Set-R15Check ('^'+[regex]::Escape($boxName)+'$') ($boxName -ceq $OrganizationCheckbox) $areaName}
    $null=Set-R15Edit '^操作人标识$' $Actor $areaName
    [ordered]@{status='PREPARED_NOT_PLANNED';operation=$OperationOption;method=$MethodOption;axis=$AxisOption;selectedCategory=$OrganizationCheckbox;allCategories=$boxNames;view=Get-R15View}
}

function Prepare-R15ManualSingle {
    param([Parameter(Mandatory)][string]$DocumentOption,[Parameter(Mandatory)][string]$CategoryOption,
        [Parameter(Mandatory)][string]$ScopeOption,[string]$Text='林示例',
        [string]$Token='【姓名99】',[string]$Actor='WB08-final-001')
    $scopeProof=Assert-R15ActiveCase
    if($DocumentOption -cne (Get-R15MaterialId '01-同名甲-合成.txt') -or $scopeProof.materials.materialId -cnotcontains $DocumentOption){throw 'R15_MANUAL_NOT_CURRENT_TXT01'}
    if($ScopeOption -cne '仅本处' -or $CategoryOption -cne 'name' -or $Text -cne '林示例' -or $Token -cne '【姓名99】'){throw 'R15_MANUAL_SINGLE_SCOPE_DIFFERS'}
    $areaName='选择原文并先看影响范围'
    $null=Set-R15Choice '材料' $DocumentOption $areaName
    $null=Set-R15Choice '类别' $CategoryOption $areaName
    $null=Set-R15Choice '范围' $ScopeOption $areaName
    $null=Set-R15Edit '^指定代称（可留空使用建议）$' $Token $areaName
    $null=Set-R15Edit '^操作人标识$' $Actor $areaName
    $selection=Select-R15SingleText $Text
    [ordered]@{status='PREPARED_NOT_PLANNED';documentId=$DocumentOption;category=$CategoryOption;scope=$ScopeOption;token=$Token;selection=$selection;view=Get-R15View}
}
