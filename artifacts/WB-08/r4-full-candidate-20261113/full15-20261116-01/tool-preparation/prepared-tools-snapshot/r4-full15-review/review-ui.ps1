# Loading this file defines UI helpers. It does not start recognition or a write.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'controls.ps1'))))
Add-Type -AssemblyName System.Windows.Forms

function Get-R15Scope {
    $direct=Join-Path $RunDir 'step01-materials.json'
    if([IO.File]::Exists($direct)){$proof=[IO.File]::ReadAllText($direct)|ConvertFrom-Json}
    else{throw 'R15_IMPORT_EVIDENCE_NOT_FOUND'}
    if($proof.status -cne 'PASS' -or $proof.materials.Count -ne 6){throw 'R15_IMPORT_EVIDENCE_NOT_PASS'}
    $expected=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'WB08虚拟机输出-R4-20261113-第15次\正例\02_Agent脱敏材料'
    if($proof.workspace.publishRoot -ine $expected -or $proof.workspace.caseLabel -cne 'WB08-VM-R4-20261113-正例'){throw 'R15_DIFFERENT_CASE_OR_OUTPUT'}
    if(@($proof.materials.materialId|Select-Object -Unique).Count -ne 6){throw 'R15_DUPLICATE_MATERIAL_IDS'}
    [pscustomobject]@{workspaceId=$proof.workspace.workspaceId;caseLabel=$proof.workspace.caseLabel;publishRoot=$expected;materials=$proof.materials;product=$proof.product}
}

function Assert-R15ActiveCase {
    $scope=Get-R15Scope
    $main=Get-R15Main
    if($scope.product.mainPid -and $main.Current.ProcessId -ne $scope.product.mainPid){throw 'R15_DIFFERENT_PRODUCT_WINDOW'}
    $view=Get-R15Tree -Limit 1800
    $names=($view.elements|ForEach-Object {$_.name}) -join ' '
    if(!$names.Contains($scope.workspaceId) -or !$names.Contains($scope.caseLabel)){throw 'R15_ACTIVE_CASE_NOT_READ_BACK'}
    $scope
}

function Get-R15View {
    $scope=Assert-R15ActiveCase
    $view=Get-R15Tree -Limit 3500
    $texts=@($view.elements|Where-Object {$_.name}|ForEach-Object {$_.name})
    $receipt=[regex]::Match(($texts -join ''),'当前识别[：:]\s*(\d+)\s*份材料[，,]\s*(\d+)\s*处建议')
    [ordered]@{utc=$view.utc;workspaceId=$scope.workspaceId;hasScanReceipt=$receipt.Success;
        documents=$(if($receipt.Success){[int]$receipt.Groups[1].Value}else{$null});
        findings=$(if($receipt.Success){[int]$receipt.Groups[2].Value}else{$null});
        errors=@($texts|Where-Object {$_ -match '[（(][A-Z][A-Z0-9_]{2,}[）)]|识别回执已失效'});
        rows=$view.elements}
}

function Get-R15Area([string]$Name) {
    $main=Get-R15Main
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$Name)
    $matches=@($main.FindAll([Windows.Automation.TreeScope]::Descendants,$condition))
    $roots=@($matches|Where-Object {
        $_.FindAll([Windows.Automation.TreeScope]::Descendants,
            [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Button)).Count -gt 0
    })
    if($roots.Count -ne 1){throw "R15_AREA_COUNT=$($roots.Count) name=$Name"}
    $roots[0]
}

function Wait-R15Control([string]$Pattern,[string]$Type='Button',[int]$Seconds=20) {
    $timer=[Diagnostics.Stopwatch]::StartNew()
    do {
        try{return Find-R15Element (Get-R15Main) $Pattern $Type}
        catch{if($_.Exception.Message -notmatch 'R4_CONTROL_COUNT=0'){throw}}
        Start-Sleep -Milliseconds 250
    }while($timer.Elapsed.TotalSeconds -lt $Seconds)
    throw "R15_CONTROL_PENDING $Pattern"
}

function Save-R15Intent([string]$ActionId,[string]$Control) {
    if($ActionId -notmatch '^[a-z0-9-]+$'){throw 'R15_ACTION_ID_REQUIRED'}
    $scope=Assert-R15ActiveCase
    $record=[ordered]@{utc=[datetime]::UtcNow.ToString('o');actionId=$ActionId;control=$Control;workspaceId=$scope.workspaceId}
    $path=Join-Path $RunDir ($ActionId+'.intent.json')
    $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($record|ConvertTo-Json -Depth 5))
    $stream=[IO.File]::Open($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
    try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
    $record
}

function Invoke-R15Button([string]$Pattern,[string]$ActionId='',[string]$Area='',[switch]$EnsureVisible,[scriptblock]$BeforeInvoke) {
    if($EnsureVisible){
        if($Area){throw 'R15_VISIBLE_BUTTON_REQUIRES_MAIN_SCOPE'}
        $scope=Assert-R15ActiveCase;$expectedWorkspace=$scope.workspaceId
        $checkContext={
            $current=Assert-R15ActiveCase
            if($current.workspaceId -cne $expectedWorkspace){throw 'R15_VISIBILITY_WORKSPACE_CHANGED'}
            $main=Get-R15Main
            if($current.product.mainPid -and $main.Current.ProcessId -ne $current.product.mainPid){throw 'R15_VISIBILITY_PRODUCT_WINDOW_CHANGED'}
            $view=Get-R15View;Assert-R15ViewScope $view $current
            if(@($view.rows|Where-Object {$_.type -ceq 'Group' -and $_.name -ceq '选择类别并查看识别建议'}).Count -ne 1){throw 'R15_VISIBILITY_EXPECTED_PAGE02'}
            $current
        }
        $null=& $checkContext
        $position=Resolve-R15VisibleButton $Pattern
        $diagnosticPath=Save-R15GuardEvidence 'step03-visibility-position' @{workspaceId=$expectedWorkspace;target=$Pattern;position=$position.diagnostic;navigationPerformed=$false}
        if(!$position.canInvoke){return [pscustomobject]@{status='BLOCKED';canInvoke=$false;submitted=$false;policyValidationPassed=$false;workspaceId=$expectedWorkspace;target=$Pattern;reason=$position.diagnostic.reason;diagnosticPath=$diagnosticPath;diagnostic=$position.diagnostic}}
        $current=& $checkContext
        if($BeforeInvoke){$null=& $BeforeInvoke $current}
        # The final raw acquisition includes disabled/offscreen duplicates.
        # Its live handle stays local and is never put in READY/evidence data.
        $main=Get-R15Main
        $targets=@($main.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)|Where-Object {
            try {!$_.Current.IsPassword -and $_.Current.ControlType.ProgrammaticName -ceq 'ControlType.Button' -and $_.Current.Name -match $Pattern}catch{$false}
        })
        $control=if($targets.Count -eq 1){$targets[0]}else{$null}
        $snapshot=Get-R15VisibilitySnapshot $control $main
        $canInvoke=$targets.Count -eq 1 -and $snapshot.available
        $final=[ordered]@{status=$(if($canInvoke){'READY'}else{'BLOCKED'});canInvoke=[bool]$canInvoke;targetPattern=$Pattern;reason=$(if($targets.Count -ne 1){'TARGET_COUNT_'+$targets.Count}elseif(!$snapshot.available){'FINAL_POSITION_NOT_AVAILABLE'}else{'READY'});reacquireCount=1;snapshot=$snapshot;submitted=$false;policyValidationPassed=$false}
        $finalPath=Save-R15GuardEvidence 'step03-visibility-before-intent' @{workspaceId=$expectedWorkspace;target=$Pattern;position=$final;navigationPerformed=$false}
        if($current.product.mainPid -and $snapshot.main.processId -ne $current.product.mainPid){throw 'R15_VISIBILITY_PRODUCT_WINDOW_CHANGED'}
        if(!$canInvoke){return [pscustomobject]@{status='BLOCKED';canInvoke=$false;submitted=$false;policyValidationPassed=$false;workspaceId=$expectedWorkspace;target=$Pattern;reason=$final.reason;diagnosticPath=$finalPath;diagnostic=$final}}
        $event=if($ActionId){Save-R15Intent $ActionId $control.Current.Name}else{[ordered]@{utc=[datetime]::UtcNow.ToString('o');control=$control.Current.Name;workspaceId=$expectedWorkspace}}
        try {
            $control.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
        }catch{
            $unknown=Save-R15GuardEvidence 'step03-visibility-submission-unknown' @{workspaceId=$expectedWorkspace;target=$Pattern;intent=$event;position=$final;error=$_.Exception.Message;automaticRetryAllowed=$false}
            return [pscustomobject]@{status='SUBMISSION_UNKNOWN';canInvoke=$false;submitted=$null;policyValidationPassed=$false;workspaceId=$expectedWorkspace;intent=$event;diagnosticPath=$unknown;automaticRetryAllowed=$false}
        }
        return [pscustomobject]@{status='INVOKED';canInvoke=$true;submitted=$true;policyValidationPassed=$false;actionId=$event.actionId;control=$event.control;workspaceId=$expectedWorkspace;intent=$event;diagnosticPath=$finalPath}
    }
    $null=Assert-R15ActiveCase
    $root=if($Area){Get-R15Area $Area}else{Get-R15Main}
    $control=Find-R15Element $root $Pattern Button
    $event=if($ActionId){Save-R15Intent $ActionId $control.Current.Name}else{[ordered]@{utc=[datetime]::UtcNow.ToString('o');control=$control.Current.Name}}
    # HTML summary exposes ExpandCollapsePattern, and must use Expand-R15Summary.
    $invoke=$control.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
    $invoke.Invoke()
    [pscustomobject]$event
}

function Invoke-R15Page([ValidateSet('自动解析','复核结果','导出材料','添加材料')][string]$Label) {
    $null=Assert-R15ActiveCase
    $control=Find-R15Element (Get-R15Main) ('^'+[regex]::Escape($Label)) Hyperlink
    $control.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');page=$Label}
}

function Expand-R15Summary([string]$Pattern,[bool]$Expanded=$true) {
    $null=Assert-R15ActiveCase
    $control=Find-R15Element (Get-R15Main) $Pattern Button
    $expansionPattern=$control.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern)
    $before=$expansionPattern.Current.ExpandCollapseState.ToString()
    if($Expanded -and $before -ne 'Expanded'){$expansionPattern.Expand()}
    elseif(!$Expanded -and $before -ne 'Collapsed'){$expansionPattern.Collapse()}
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');summary=$control.Current.Name;state=$expansionPattern.Current.ExpandCollapseState.ToString()}
}

function Set-R15Edit([string]$Pattern,[string]$Value,[string]$Area='') {
    $null=Assert-R15ActiveCase
    $main=Get-R15Main
    $root=if($Area){Get-R15Area $Area}else{$main}
    $field=Find-R15Element $root $Pattern Edit
    if($field.Current.IsPassword){throw 'R15_SECRET_FIELD_UNSUPPORTED'}
    $handle=[intptr]$main.Current.NativeWindowHandle
    [void][R15Ui.Native]::SetForegroundWindow($handle)
    $field.SetFocus()
    if([R15Ui.Native]::GetForegroundWindow() -ne $handle -or ![Windows.Automation.Automation]::Compare([Windows.Automation.AutomationElement]::FocusedElement,$field)){throw 'R15_EDIT_NOT_FOCUSED'}
    $previous=[Windows.Forms.Clipboard]::GetDataObject()
    try{
        [Windows.Forms.Clipboard]::SetText($Value)
        [Windows.Forms.SendKeys]::SendWait('^a')
        [Windows.Forms.SendKeys]::SendWait('^v')
        [Windows.Forms.SendKeys]::SendWait('{TAB}')
    }finally{if($previous){[Windows.Forms.Clipboard]::SetDataObject($previous,$true)}else{[Windows.Forms.Clipboard]::Clear()}}
    $timer=[Diagnostics.Stopwatch]::StartNew()
    do{
        $field=Find-R15Element $root $Pattern Edit
        $actual=$field.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value
        if($actual -ceq $Value){break}
        Start-Sleep -Milliseconds 100
    }while($timer.Elapsed.TotalSeconds -lt 4)
    if($actual -cne $Value){throw 'R15_EDIT_READBACK_DIFFERS'}
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');field=$field.Current.Name;value=$actual}
}

function Set-R15Choice([string]$Field,[string]$Option,[string]$Area='') {
    $null=Assert-R15ActiveCase
    # Row/summary changes can replace a ComboBox asynchronously. Only observe
    # until one enabled control exists; ambiguous controls still fail at once.
    $lookupTimer=[Diagnostics.Stopwatch]::StartNew()
    $combo=$null
    while($lookupTimer.ElapsedMilliseconds -lt 5000){
        try{
            $root=if($Area){Get-R15Area $Area}else{Get-R15Main}
            $candidate=Find-R15Element $root ('^'+[regex]::Escape($Field)+'\s*$') ComboBox
            if($candidate.Current.IsEnabled){$combo=$candidate;break}
        }catch{if($_.Exception.Message -notmatch '^(R4_CONTROL_COUNT|R15_AREA_COUNT)=0(?:\s|$)'){throw}}
        $remaining=5000-$lookupTimer.ElapsedMilliseconds
        if($remaining -gt 0){Start-Sleep -Milliseconds ([Math]::Min(100,$remaining))}
    }
    if(!$combo){throw ('R15_COMBO_UNAVAILABLE_BEFORE_SELECT field='+$Field)}
    $expand=$combo.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern)
    if($expand.Current.ExpandCollapseState.ToString() -ne 'Expanded'){$expand.Expand()}
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$Option)
    $choices=@($combo.FindAll([Windows.Automation.TreeScope]::Descendants,$condition)|Where-Object {$_.Current.ControlType -eq [Windows.Automation.ControlType]::ListItem})
    if($choices.Count -eq 0){$choices=@(Find-R15Element (Get-R15Main) ('^'+[regex]::Escape($Option)+'$') ListItem)}
    if($choices.Count -ne 1){throw 'R15_OPTION_NOT_UNIQUE'}
    $choices[0].GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern).Select()
    # Chromium's select ComboBox exposes ValuePattern, not SelectionPattern.
    # confirm/keep changes the controlled details open state. Reopen that
    # specific view for readback only; never send SelectionItem.Select twice.
    if($Field -ceq '操作' -and $Area -ceq '逐项核对替换建议' -and $Option -cin @('确认建议','保留原文')){
        $null=Expand-R15Summary '^指定代称或撤销已有决定$' $true
    }
    # Reacquire both root and ComboBox for readback. Never resend Select while
    # waiting for the new child control or its controlled value to settle.
    $readbackTimer=[Diagnostics.Stopwatch]::StartNew()
    $actualOption=$null
    while($readbackTimer.ElapsedMilliseconds -lt 5000){
        try{
            $root=if($Area){Get-R15Area $Area}else{Get-R15Main}
            $freshCombo=Find-R15Element $root ('^'+[regex]::Escape($Field)+'\s*$') ComboBox
            if($freshCombo.Current.IsEnabled){
                $actualOption=$freshCombo.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value
                if($actualOption -ceq $Option){break}
            }
        }catch{if($_.Exception.Message -notmatch '^(R4_CONTROL_COUNT|R15_AREA_COUNT)=0(?:\s|$)'){throw}}
        $remaining=5000-$readbackTimer.ElapsedMilliseconds
        if($remaining -gt 0){Start-Sleep -Milliseconds ([Math]::Min(100,$remaining))}
    }
    if($actualOption -cne $Option){throw ('R15_OPTION_READBACK_DIFFERS field='+$Field)}
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');field=$Field;option=$Option}
}

function Get-R15PolicyChoices {
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::CheckBox)
    foreach($box in (Get-R15Main).FindAll([Windows.Automation.TreeScope]::Descendants,$condition)){
        $toggle=$null
        if($box.Current.IsPassword -or !$box.TryGetCurrentPattern([Windows.Automation.TogglePattern]::Pattern,[ref]$toggle)){continue}
        [ordered]@{label=$box.Current.Name;state=$toggle.Current.ToggleState.ToString();enabled=$box.Current.IsEnabled}
    }
}

function Set-R15Check([string]$Pattern,[bool]$Checked,[string]$Area='') {
    $null=Assert-R15ActiveCase
    $root=if($Area){Get-R15Area $Area}else{Get-R15Main}
    $box=Find-R15Element $root $Pattern CheckBox
    $toggle=$box.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern)
    $target=if($Checked){'On'}else{'Off'}
    $before=$toggle.Current.ToggleState.ToString()
    if($before -eq 'Indeterminate'){throw 'R15_CHECK_INDETERMINATE'}
    if($before -ne $target){$toggle.Toggle()}
    $timer=[Diagnostics.Stopwatch]::StartNew()
    do{
        $box=Find-R15Element $root $Pattern CheckBox
        $actual=$box.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern).Current.ToggleState.ToString()
        if($actual -eq $target){break}
        Start-Sleep -Milliseconds 100
    }while($timer.Elapsed.TotalSeconds -lt 4)
    if($actual -ne $target){throw 'R15_CHECK_READBACK_DIFFERS'}
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');field=$box.Current.Name;before=$before;after=$actual}
}

function Get-R15Table([string]$Name) {
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$Name)
    $matches=@((Get-R15Main).FindAll([Windows.Automation.TreeScope]::Descendants,$condition))
    if($matches.Count -ne 1){throw 'R15_TABLE_NOT_UNIQUE'}
    foreach($cell in $matches[0].FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)){
        $p=$cell.Current
        if($p.IsPassword -or !$p.ControlType -or !$p.Name){continue}
        [ordered]@{type=$p.ControlType.ProgrammaticName;name=$p.Name;id=$p.AutomationId}
    }
}

function Get-R15ViewUntil([scriptblock]$Predicate,[int]$Seconds=35) {
    $timer=[Diagnostics.Stopwatch]::StartNew()
    do{
        $view=Get-R15View
        if(& $Predicate $view){return $view}
        Start-Sleep -Milliseconds 500
    }while($timer.Elapsed.TotalSeconds -lt $Seconds)
    $view
}

function Get-R15GroupFields {
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Edit)
    foreach($field in (Get-R15Main).FindAll([Windows.Automation.TreeScope]::Descendants,$condition)){
        $p=$field.Current
        if($p.IsPassword -or $p.Name -notmatch '^([A-Za-z0-9_-]+:\d+) 分组$'){continue}
        [ordered]@{mentionId=$Matches[1];control=$p.Name;value=$field.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value}
    }
}

function Get-R15Options([string]$Field,[string]$Area='') {
    $root=if($Area){Get-R15Area $Area}else{Get-R15Main}
    $combo=Find-R15Element $root ('^'+[regex]::Escape($Field)+'\s*$') ComboBox
    $expand=$combo.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern)
    $opened=$expand.Current.ExpandCollapseState.ToString() -ne 'Expanded'
    if($opened){$expand.Expand()}
    try{
        $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::ListItem)
        $items=@($combo.FindAll([Windows.Automation.TreeScope]::Descendants,$condition))
        if(!$items.Count){
            # Native select popup items can be siblings of the ComboBox.
            # Navigation list items do not expose SelectionItemPattern.
            $items=@((Get-R15Main).FindAll([Windows.Automation.TreeScope]::Descendants,$condition)|Where-Object {
                if($_.Current.IsOffscreen){return $false}
                $selectionItem=$null
                $_.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$selectionItem)
            })
        }
        if(!$items.Count){throw 'R15_OPTIONS_ARE_IN_POPUP_READ_CURRENT_TREE'}
        foreach($item in $items){$item.Current.Name}
    }finally{if($opened){$expand.Collapse()}}
}

function Select-R15SingleText([string]$Text) {
    $null=Assert-R15ActiveCase
    $main=Get-R15Main
    $field=Find-R15Element (Get-R15Area '选择原文并先看影响范围') '^原文选区$' Edit
    $handle=[intptr]$main.Current.NativeWindowHandle
    [void][R15Ui.Native]::SetForegroundWindow($handle)
    $field.SetFocus()
    if([R15Ui.Native]::GetForegroundWindow() -ne $handle -or ![Windows.Automation.Automation]::Compare([Windows.Automation.AutomationElement]::FocusedElement,$field)){throw 'R15_SOURCE_NOT_FOCUSED'}
    $provider=$field.GetCurrentPattern([Windows.Automation.TextPattern]::Pattern)
    $source=$provider.DocumentRange.GetText(-1)
    if(([regex]::Matches($source,[regex]::Escape($Text))).Count -ne 1){throw 'R15_SOURCE_NEEDS_ONE_REAL_OCCURRENCE'}
    $range=$provider.DocumentRange.FindText($Text,$false,$false)
    if(!$range -or $range.GetText(-1) -cne $Text){throw 'R15_SOURCE_TEXT_RANGE_NOT_FOUND'}
    $range.Select()
    # Match the separately observed notification helper: let the UIA Select
    # settle before a real modifier key-up reports that range to Chromium.
    Start-Sleep -Milliseconds 150
    [R15Ui.Native]::keybd_event(0x10,0,0,[uintptr]::Zero)
    [R15Ui.Native]::keybd_event(0x10,0,2,[uintptr]::Zero)
    Start-Sleep -Milliseconds 300
    $selected=$provider.GetSelection()
    if($selected.Count -ne 1 -or $selected[0].GetText(-1) -cne $Text){throw 'R15_SELECTION_READBACK_DIFFERS'}
    $start=$source.IndexOf($Text,[StringComparison]::Ordinal)
    $expectedStatus='已选 '+$start+'–'+($start+$Text.Length)
    $selectionReadback=[Diagnostics.Stopwatch]::StartNew()
    $reactMatches=0
    do{
        $reactMatches=@((Get-R15View).rows|Where-Object {$_.type -eq 'Text' -and $_.name -ceq $expectedStatus}).Count
        if($reactMatches -eq 1){break}
        if($reactMatches -gt 1){throw 'R15_REACT_SELECTION_READBACK_AMBIGUOUS'}
        Start-Sleep -Milliseconds 100
    }while($selectionReadback.ElapsedMilliseconds -lt 3000)
    if($reactMatches -ne 1){throw 'R15_REACT_SELECTION_READBACK_DIFFERS'}
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');selected=$Text;characters=$Text.Length;selectionStatus=$expectedStatus}
}

function Revoke-R15ManualRule([string]$RuleId,[string]$ActionId) {
    $null=Assert-R15ActiveCase
    $root=Get-R15Area '选择原文并先看影响范围'
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$RuleId)
    $matches=@($root.FindAll([Windows.Automation.TreeScope]::Descendants,$condition))
    if($matches.Count -eq 0){
        # Chromium merges the rule-id span into its enclosing list item's name.
        $listType=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::ListItem)
        $matches=@($root.FindAll([Windows.Automation.TreeScope]::Descendants,$listType)|Where-Object {$_.Current.Name -match ('^'+[regex]::Escape($RuleId)+'(?:仅本处|当前位置|全部材料|\s)')})
    }
    if($matches.Count -ne 1){throw 'R15_MANUAL_RULE_NOT_UNIQUE'}
    $walker=[Windows.Automation.TreeWalker]::ControlViewWalker
    $row=if($matches[0].Current.ControlType -eq [Windows.Automation.ControlType]::ListItem){$matches[0]}else{$walker.GetParent($matches[0])}
    while($row -and $row.Current.ControlType -ne [Windows.Automation.ControlType]::ListItem){
        if([Windows.Automation.Automation]::Compare($row,$root)){throw 'R15_MANUAL_RULE_ROW_NOT_FOUND'}
        $row=$walker.GetParent($row)
    }
    if(!$row){throw 'R15_MANUAL_RULE_ROW_NOT_FOUND'}
    $button=Find-R15Element $row '^撤销这一条$' Button
    $intent=Save-R15Intent $ActionId ('撤销规则 '+$RuleId)
    $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
    $intent
}

. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'round-bindings.ps1'))))
