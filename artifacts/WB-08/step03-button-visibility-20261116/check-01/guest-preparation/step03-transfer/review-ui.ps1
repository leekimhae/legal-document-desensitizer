# Loading this file defines UI helpers. It does not start recognition or a write.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'controls.ps1'))))
Add-Type -AssemblyName System.Windows.Forms

function Get-R12Scope {
    function Assert-ButtonSpecialScopeFacts($Config,$Proof,$Parse,$Live) {
        if($Config.kind-cne'WB08_BUTTON_VISIBILITY_SPECIAL'-or$Config.run-cne'button-visibility-20261116-01'-or$Config.expectedMaterialCount-ne1-or$Config.guestToolRoot-cne'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\button-visibility-20261116-01\step03-tools'){throw 'BUTTON_SPECIAL_CONFIG_SCOPE_DIFFERS'}
        if($Proof.status-cne'PASS'-or$Proof.receiptCount-ne1-or@($Proof.errors).Count-ne0-or@($Proof.materials).Count-ne1-or$Proof.workspace.workspaceId-cne'a6c58330-7a8d-4ee1-be72-cef26ec76f4d'){throw 'BUTTON_SPECIAL_CURRENT_SINGLE_IMPORT_REQUIRED'}
        $m=$Proof.materials[0]
        if($m.status-cne'PASS'-or$m.materialId-cnotmatch'^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'-or$m.name-cne$Config.input.name-or$m.sourceSha256-cne$Config.input.sha256-or$m.storedSha256-cne$Config.input.sha256-or$m.sourceBytes-ne$Config.input.bytes-or$m.storedBytes-ne$Config.input.bytes){throw 'BUTTON_SPECIAL_MATERIAL_BYTES_DIFFERS'}
        $expectedOutput=Join-Path $Live.desktop 'WB08-ButtonVisibility-20261116-01\positive\02_Agent脱敏材料'
        $expectedCase=Join-Path (Join-Path $Live.localAppData 'CaseRedactor\workspaces') $Proof.workspace.workspaceId
        if($Proof.workspace.caseLabel-cne'WB08-ButtonVisibility-20261116-01'-or$Proof.workspace.publishRoot-ine$expectedOutput-or$Proof.workspace.caseRoot-ine$expectedCase-or$Config.publishRoot-ine$expectedOutput){throw 'BUTTON_SPECIAL_NEW_CASE_OUTPUT_REQUIRED'}
        if($Proof.product.mainPid-ne[int]'5180'-or$Proof.product.startedUtc-cne'2026-11-16T06:32:37.0257437Z'-or$Proof.product.exe-ine(Join-Path $Config.install 'runtime\electron\electron.exe')-or$Proof.product.identity-cne'DESKTOP-NTBK127\小李'-or$Proof.product.session-ne1){throw 'BUTTON_SPECIAL_PRODUCT_PROOF_DIFFERS'}
        if($Live.identity-cne$Config.expectedIdentity-or$Live.elevated-ne$false-or$Live.pid-ne$Proof.product.mainPid-or$Live.uiPid-ne$Proof.product.mainPid-or$Live.exe-ine$Proof.product.exe-or$Live.session-ne1-or[Math]::Abs(([DateTime]::Parse($Live.startedUtc).ToUniversalTime()-[DateTime]::Parse($Proof.product.startedUtc).ToUniversalTime()).TotalMilliseconds)-gt1){throw 'BUTTON_SPECIAL_LIVE_PID_START_DIFFERS'}
        if($Parse.status-cne'PASS'-or$Parse.kind-cne'BUTTON_VISIBILITY_SINGLE_TXT_PARSE_ONLY'-or$Parse.workspaceId-cne$Proof.workspace.workspaceId-or$Parse.materialId-cne$m.materialId-or$Parse.sourceSha256-cne$m.sourceSha256-or$Parse.finalEngine-cne'markitdown'-or$Parse.noOCR-ne$true-or$Parse.page02-ne$true-or$Parse.documentSha256-cnotmatch'^[a-f0-9]{64}$'){throw 'BUTTON_SPECIAL_PARSED_TXT_REQUIRED'}
        if(-not$Parse.documentPath.StartsWith($expectedCase+'\02_解析中间产物\',[StringComparison]::OrdinalIgnoreCase)-or[IO.Path]::GetFileName($Parse.documentPath)-cne'document.md'-or$Parse.documentBytes-lt1){throw 'BUTTON_SPECIAL_PARSE_PATH_DIFFERS'}
    }
    function Read-ButtonSpecialCheckedJson([string]$Name,[string]$Expected) {
        $bytes=[IO.File]::ReadAllBytes((Join-Path $RunDir $Name));$h=[Security.Cryptography.SHA256]::Create()
        try{$hash=([BitConverter]::ToString($h.ComputeHash($bytes))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}
        if($hash-cne$Expected){throw 'BUTTON_SPECIAL_RUNTIME_PROOF_SHA_DIFFERS'}
        [Text.Encoding]::UTF8.GetString($bytes).TrimStart([char]0xfeff)|ConvertFrom-Json
    }
    if([IO.Path]::GetFullPath($RunDir).TrimEnd('\')-cne'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\button-visibility-20261116-01\step03-tools'){throw 'BUTTON_SPECIAL_TOOL_ROOT_DIFFERS'}
    $config=Read-ButtonSpecialCheckedJson 'special-config.json' 'db55d9df55447dd13196f3c8420c044bfca3b3784bf98d82a38e2b39da7c1bd0'
    $proof=Read-ButtonSpecialCheckedJson 'step01-materials.json' '796390549b2dbc69a8b49fad5721d6d8768c95fab8cc019c7e9c02d5c47f4111'
    $parse=Read-ButtonSpecialCheckedJson 'parse-proof.json' 'dd82f081f2b202d394914f45aa40fe9a9dcdadae55a7173ab10a4b4b363631db'
    $p=Get-Process -Id $proof.product.mainPid -ErrorAction Stop
    $live=[pscustomobject]@{pid=$p.Id;uiPid=(Get-R4Main).Current.ProcessId;exe=$p.Path;session=$p.SessionId;startedUtc=$p.StartTime.ToUniversalTime().ToString('o');desktop=[Environment]::GetFolderPath('DesktopDirectory');localAppData=$env:LOCALAPPDATA;identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;elevated=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)}
    Assert-ButtonSpecialScopeFacts $config $proof $parse $live
    $document=[IO.File]::ReadAllBytes($parse.documentPath);$h=[Security.Cryptography.SHA256]::Create()
    try{$digest=([BitConverter]::ToString($h.ComputeHash($document))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}
    if($digest-cne$parse.documentSha256-or$document.Length-ne$parse.documentBytes){throw 'BUTTON_SPECIAL_PARSE_ARTIFACT_CHANGED'}
    [pscustomobject]@{workspaceId=$proof.workspace.workspaceId;caseLabel=$proof.workspace.caseLabel;publishRoot=$proof.workspace.publishRoot;materials=$proof.materials;product=$proof.product}
}


function Assert-R12ActiveCase {
    $scope=Get-R12Scope
    $main=Get-R4Main
    if($scope.product.mainPid -and $main.Current.ProcessId -ne $scope.product.mainPid){throw 'R12_DIFFERENT_PRODUCT_WINDOW'}
    $view=Get-R4Tree -Limit 1800
    $names=($view.elements|ForEach-Object {$_.name}) -join ' '
    if(!$names.Contains($scope.workspaceId) -or !$names.Contains($scope.caseLabel)){throw 'R12_ACTIVE_CASE_NOT_READ_BACK'}
    $scope
}

function Get-R12View {
    $scope=Assert-R12ActiveCase
    $view=Get-R4Tree -Limit 3500
    $texts=@($view.elements|Where-Object {$_.name}|ForEach-Object {$_.name})
    $receipt=[regex]::Match(($texts -join ''),'当前识别[：:]\s*(\d+)\s*份材料[，,]\s*(\d+)\s*处建议')
    [ordered]@{utc=$view.utc;workspaceId=$scope.workspaceId;hasScanReceipt=$receipt.Success;
        documents=$(if($receipt.Success){[int]$receipt.Groups[1].Value}else{$null});
        findings=$(if($receipt.Success){[int]$receipt.Groups[2].Value}else{$null});
        errors=@($texts|Where-Object {$_ -match '[（(][A-Z][A-Z0-9_]{2,}[）)]|识别回执已失效'});
        rows=$view.elements}
}

function Get-R12Area([string]$Name) {
    $main=Get-R4Main
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$Name)
    $matches=@($main.FindAll([Windows.Automation.TreeScope]::Descendants,$condition))
    $roots=@($matches|Where-Object {
        $_.FindAll([Windows.Automation.TreeScope]::Descendants,
            [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Button)).Count -gt 0
    })
    if($roots.Count -ne 1){throw "R12_AREA_COUNT=$($roots.Count) name=$Name"}
    $roots[0]
}

function Wait-R12Control([string]$Pattern,[string]$Type='Button',[int]$Seconds=20) {
    $timer=[Diagnostics.Stopwatch]::StartNew()
    do {
        try{return Find-R4Element (Get-R4Main) $Pattern $Type}
        catch{if($_.Exception.Message -notmatch 'R4_CONTROL_COUNT=0'){throw}}
        Start-Sleep -Milliseconds 250
    }while($timer.Elapsed.TotalSeconds -lt $Seconds)
    throw "R12_CONTROL_PENDING $Pattern"
}

function Save-R12Intent([string]$ActionId,[string]$Control) {
    if($ActionId -notmatch '^[a-z0-9-]+$'){throw 'R12_ACTION_ID_REQUIRED'}
    $scope=Assert-R12ActiveCase
    $record=[ordered]@{utc=[datetime]::UtcNow.ToString('o');actionId=$ActionId;control=$Control;workspaceId=$scope.workspaceId}
    $path=Join-Path $RunDir ($ActionId+'.intent.json')
    $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($record|ConvertTo-Json -Depth 5))
    $stream=[IO.File]::Open($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
    try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
    $record
}

function Invoke-R12Button([string]$Pattern,[string]$ActionId='',[string]$Area='',[switch]$EnsureVisible,[scriptblock]$BeforeInvoke) {
    if($EnsureVisible){
        if($Area){throw 'R12_VISIBLE_BUTTON_REQUIRES_MAIN_SCOPE'}
        $scope=Assert-R12ActiveCase;$expectedWorkspace=$scope.workspaceId
        $checkContext={
            $current=Assert-R12ActiveCase
            if($current.workspaceId -cne $expectedWorkspace){throw 'R12_VISIBILITY_WORKSPACE_CHANGED'}
            $main=Get-R4Main
            if($current.product.mainPid -and $main.Current.ProcessId -ne $current.product.mainPid){throw 'R12_VISIBILITY_PRODUCT_WINDOW_CHANGED'}
            $view=Get-R12View;Assert-R12ViewScope $view $current
            if(@($view.rows|Where-Object {$_.type -ceq 'Group' -and $_.name -ceq '选择类别并查看识别建议'}).Count -ne 1){throw 'R12_VISIBILITY_EXPECTED_PAGE02'}
            $current
        }
        $null=& $checkContext
        $position=Resolve-R4VisibleButton $Pattern
        $diagnosticPath=Save-R12GuardEvidence 'step03-visibility-position' @{workspaceId=$expectedWorkspace;target=$Pattern;position=$position.diagnostic;navigationPerformed=$false}
        if(!$position.canInvoke){return [pscustomobject]@{status='BLOCKED';canInvoke=$false;submitted=$false;policyValidationPassed=$false;workspaceId=$expectedWorkspace;target=$Pattern;reason=$position.diagnostic.reason;diagnosticPath=$diagnosticPath;diagnostic=$position.diagnostic}}
        $current=& $checkContext
        if($BeforeInvoke){$null=& $BeforeInvoke $current}
        # The final raw acquisition includes disabled/offscreen duplicates.
        # Its live handle stays local and is never put in READY/evidence data.
        $main=Get-R4Main
        $targets=@($main.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)|Where-Object {
            try {!$_.Current.IsPassword -and $_.Current.ControlType.ProgrammaticName -ceq 'ControlType.Button' -and $_.Current.Name -match $Pattern}catch{$false}
        })
        $control=if($targets.Count -eq 1){$targets[0]}else{$null}
        $snapshot=Get-R4VisibilitySnapshot $control $main
        $canInvoke=$targets.Count -eq 1 -and $snapshot.available
        $final=[ordered]@{status=$(if($canInvoke){'READY'}else{'BLOCKED'});canInvoke=[bool]$canInvoke;targetPattern=$Pattern;reason=$(if($targets.Count -ne 1){'TARGET_COUNT_'+$targets.Count}elseif(!$snapshot.available){'FINAL_POSITION_NOT_AVAILABLE'}else{'READY'});reacquireCount=1;snapshot=$snapshot;submitted=$false;policyValidationPassed=$false}
        $finalPath=Save-R12GuardEvidence 'step03-visibility-before-intent' @{workspaceId=$expectedWorkspace;target=$Pattern;position=$final;navigationPerformed=$false}
        if($current.product.mainPid -and $snapshot.main.processId -ne $current.product.mainPid){throw 'R12_VISIBILITY_PRODUCT_WINDOW_CHANGED'}
        if(!$canInvoke){return [pscustomobject]@{status='BLOCKED';canInvoke=$false;submitted=$false;policyValidationPassed=$false;workspaceId=$expectedWorkspace;target=$Pattern;reason=$final.reason;diagnosticPath=$finalPath;diagnostic=$final}}
        $event=if($ActionId){Save-R12Intent $ActionId $control.Current.Name}else{[ordered]@{utc=[datetime]::UtcNow.ToString('o');control=$control.Current.Name;workspaceId=$expectedWorkspace}}
        try {
            $control.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
        }catch{
            $unknown=Save-R12GuardEvidence 'step03-visibility-submission-unknown' @{workspaceId=$expectedWorkspace;target=$Pattern;intent=$event;position=$final;error=$_.Exception.Message;automaticRetryAllowed=$false}
            return [pscustomobject]@{status='SUBMISSION_UNKNOWN';canInvoke=$false;submitted=$null;policyValidationPassed=$false;workspaceId=$expectedWorkspace;intent=$event;diagnosticPath=$unknown;automaticRetryAllowed=$false}
        }
        return [pscustomobject]@{status='INVOKED';canInvoke=$true;submitted=$true;policyValidationPassed=$false;actionId=$event.actionId;control=$event.control;workspaceId=$expectedWorkspace;intent=$event;diagnosticPath=$finalPath}
    }
    $null=Assert-R12ActiveCase
    $root=if($Area){Get-R12Area $Area}else{Get-R4Main}
    $control=Find-R4Element $root $Pattern Button
    $event=if($ActionId){Save-R12Intent $ActionId $control.Current.Name}else{[ordered]@{utc=[datetime]::UtcNow.ToString('o');control=$control.Current.Name}}
    # HTML summary exposes ExpandCollapsePattern, and must use Expand-R12Summary.
    $invoke=$control.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
    $invoke.Invoke()
    [pscustomobject]$event
}

function Invoke-R12Page([ValidateSet('自动解析','复核结果','导出材料','添加材料')][string]$Label) {
    $null=Assert-R12ActiveCase
    $control=Find-R4Element (Get-R4Main) ('^'+[regex]::Escape($Label)) Hyperlink
    $control.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');page=$Label}
}

function Expand-R12Summary([string]$Pattern,[bool]$Expanded=$true) {
    $null=Assert-R12ActiveCase
    $control=Find-R4Element (Get-R4Main) $Pattern Button
    $expansionPattern=$control.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern)
    $before=$expansionPattern.Current.ExpandCollapseState.ToString()
    if($Expanded -and $before -ne 'Expanded'){$expansionPattern.Expand()}
    elseif(!$Expanded -and $before -ne 'Collapsed'){$expansionPattern.Collapse()}
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');summary=$control.Current.Name;state=$expansionPattern.Current.ExpandCollapseState.ToString()}
}

function Set-R12Edit([string]$Pattern,[string]$Value,[string]$Area='') {
    $null=Assert-R12ActiveCase
    $main=Get-R4Main
    $root=if($Area){Get-R12Area $Area}else{$main}
    $field=Find-R4Element $root $Pattern Edit
    if($field.Current.IsPassword){throw 'R12_SECRET_FIELD_UNSUPPORTED'}
    $handle=[intptr]$main.Current.NativeWindowHandle
    [void][R4Ui.Native]::SetForegroundWindow($handle)
    $field.SetFocus()
    if([R4Ui.Native]::GetForegroundWindow() -ne $handle -or ![Windows.Automation.Automation]::Compare([Windows.Automation.AutomationElement]::FocusedElement,$field)){throw 'R12_EDIT_NOT_FOCUSED'}
    $previous=[Windows.Forms.Clipboard]::GetDataObject()
    try{
        [Windows.Forms.Clipboard]::SetText($Value)
        [Windows.Forms.SendKeys]::SendWait('^a')
        [Windows.Forms.SendKeys]::SendWait('^v')
        [Windows.Forms.SendKeys]::SendWait('{TAB}')
    }finally{if($previous){[Windows.Forms.Clipboard]::SetDataObject($previous,$true)}else{[Windows.Forms.Clipboard]::Clear()}}
    $timer=[Diagnostics.Stopwatch]::StartNew()
    do{
        $field=Find-R4Element $root $Pattern Edit
        $actual=$field.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value
        if($actual -ceq $Value){break}
        Start-Sleep -Milliseconds 100
    }while($timer.Elapsed.TotalSeconds -lt 4)
    if($actual -cne $Value){throw 'R12_EDIT_READBACK_DIFFERS'}
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');field=$field.Current.Name;value=$actual}
}

function Set-R12Choice([string]$Field,[string]$Option,[string]$Area='') {
    $null=Assert-R12ActiveCase
    # Row/summary changes can replace a ComboBox asynchronously. Only observe
    # until one enabled control exists; ambiguous controls still fail at once.
    $lookupTimer=[Diagnostics.Stopwatch]::StartNew()
    $combo=$null
    while($lookupTimer.ElapsedMilliseconds -lt 5000){
        try{
            $root=if($Area){Get-R12Area $Area}else{Get-R4Main}
            $candidate=Find-R4Element $root ('^'+[regex]::Escape($Field)+'\s*$') ComboBox
            if($candidate.Current.IsEnabled){$combo=$candidate;break}
        }catch{if($_.Exception.Message -notmatch '^(R4_CONTROL_COUNT|R12_AREA_COUNT)=0(?:\s|$)'){throw}}
        $remaining=5000-$lookupTimer.ElapsedMilliseconds
        if($remaining -gt 0){Start-Sleep -Milliseconds ([Math]::Min(100,$remaining))}
    }
    if(!$combo){throw ('R12_COMBO_UNAVAILABLE_BEFORE_SELECT field='+$Field)}
    $expand=$combo.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern)
    if($expand.Current.ExpandCollapseState.ToString() -ne 'Expanded'){$expand.Expand()}
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$Option)
    $choices=@($combo.FindAll([Windows.Automation.TreeScope]::Descendants,$condition)|Where-Object {$_.Current.ControlType -eq [Windows.Automation.ControlType]::ListItem})
    if($choices.Count -eq 0){$choices=@(Find-R4Element (Get-R4Main) ('^'+[regex]::Escape($Option)+'$') ListItem)}
    if($choices.Count -ne 1){throw 'R12_OPTION_NOT_UNIQUE'}
    $choices[0].GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern).Select()
    # Chromium's select ComboBox exposes ValuePattern, not SelectionPattern.
    # confirm/keep changes the controlled details open state. Reopen that
    # specific view for readback only; never send SelectionItem.Select twice.
    if($Field -ceq '操作' -and $Area -ceq '逐项核对替换建议' -and $Option -cin @('确认建议','保留原文')){
        $null=Expand-R12Summary '^指定代称或撤销已有决定$' $true
    }
    # Reacquire both root and ComboBox for readback. Never resend Select while
    # waiting for the new child control or its controlled value to settle.
    $readbackTimer=[Diagnostics.Stopwatch]::StartNew()
    $actualOption=$null
    while($readbackTimer.ElapsedMilliseconds -lt 5000){
        try{
            $root=if($Area){Get-R12Area $Area}else{Get-R4Main}
            $freshCombo=Find-R4Element $root ('^'+[regex]::Escape($Field)+'\s*$') ComboBox
            if($freshCombo.Current.IsEnabled){
                $actualOption=$freshCombo.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value
                if($actualOption -ceq $Option){break}
            }
        }catch{if($_.Exception.Message -notmatch '^(R4_CONTROL_COUNT|R12_AREA_COUNT)=0(?:\s|$)'){throw}}
        $remaining=5000-$readbackTimer.ElapsedMilliseconds
        if($remaining -gt 0){Start-Sleep -Milliseconds ([Math]::Min(100,$remaining))}
    }
    if($actualOption -cne $Option){throw ('R12_OPTION_READBACK_DIFFERS field='+$Field)}
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');field=$Field;option=$Option}
}

function Get-R12PolicyChoices {
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::CheckBox)
    foreach($box in (Get-R4Main).FindAll([Windows.Automation.TreeScope]::Descendants,$condition)){
        $toggle=$null
        if($box.Current.IsPassword -or !$box.TryGetCurrentPattern([Windows.Automation.TogglePattern]::Pattern,[ref]$toggle)){continue}
        [ordered]@{label=$box.Current.Name;state=$toggle.Current.ToggleState.ToString();enabled=$box.Current.IsEnabled}
    }
}

function Set-R12Check([string]$Pattern,[bool]$Checked,[string]$Area='') {
    $null=Assert-R12ActiveCase
    $root=if($Area){Get-R12Area $Area}else{Get-R4Main}
    $box=Find-R4Element $root $Pattern CheckBox
    $toggle=$box.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern)
    $target=if($Checked){'On'}else{'Off'}
    $before=$toggle.Current.ToggleState.ToString()
    if($before -eq 'Indeterminate'){throw 'R12_CHECK_INDETERMINATE'}
    if($before -ne $target){$toggle.Toggle()}
    $timer=[Diagnostics.Stopwatch]::StartNew()
    do{
        $box=Find-R4Element $root $Pattern CheckBox
        $actual=$box.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern).Current.ToggleState.ToString()
        if($actual -eq $target){break}
        Start-Sleep -Milliseconds 100
    }while($timer.Elapsed.TotalSeconds -lt 4)
    if($actual -ne $target){throw 'R12_CHECK_READBACK_DIFFERS'}
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');field=$box.Current.Name;before=$before;after=$actual}
}

function Get-R12Table([string]$Name) {
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$Name)
    $matches=@((Get-R4Main).FindAll([Windows.Automation.TreeScope]::Descendants,$condition))
    if($matches.Count -ne 1){throw 'R12_TABLE_NOT_UNIQUE'}
    foreach($cell in $matches[0].FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)){
        $p=$cell.Current
        if($p.IsPassword -or !$p.ControlType -or !$p.Name){continue}
        [ordered]@{type=$p.ControlType.ProgrammaticName;name=$p.Name;id=$p.AutomationId}
    }
}

function Get-R12ViewUntil([scriptblock]$Predicate,[int]$Seconds=35) {
    $timer=[Diagnostics.Stopwatch]::StartNew()
    do{
        $view=Get-R12View
        if(& $Predicate $view){return $view}
        Start-Sleep -Milliseconds 500
    }while($timer.Elapsed.TotalSeconds -lt $Seconds)
    $view
}

function Get-R12GroupFields {
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Edit)
    foreach($field in (Get-R4Main).FindAll([Windows.Automation.TreeScope]::Descendants,$condition)){
        $p=$field.Current
        if($p.IsPassword -or $p.Name -notmatch '^([A-Za-z0-9_-]+:\d+) 分组$'){continue}
        [ordered]@{mentionId=$Matches[1];control=$p.Name;value=$field.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value}
    }
}

function Get-R12Options([string]$Field,[string]$Area='') {
    $root=if($Area){Get-R12Area $Area}else{Get-R4Main}
    $combo=Find-R4Element $root ('^'+[regex]::Escape($Field)+'\s*$') ComboBox
    $expand=$combo.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern)
    $opened=$expand.Current.ExpandCollapseState.ToString() -ne 'Expanded'
    if($opened){$expand.Expand()}
    try{
        $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::ListItem)
        $items=@($combo.FindAll([Windows.Automation.TreeScope]::Descendants,$condition))
        if(!$items.Count){
            # Native select popup items can be siblings of the ComboBox.
            # Navigation list items do not expose SelectionItemPattern.
            $items=@((Get-R4Main).FindAll([Windows.Automation.TreeScope]::Descendants,$condition)|Where-Object {
                if($_.Current.IsOffscreen){return $false}
                $selectionItem=$null
                $_.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$selectionItem)
            })
        }
        if(!$items.Count){throw 'R12_OPTIONS_ARE_IN_POPUP_READ_CURRENT_TREE'}
        foreach($item in $items){$item.Current.Name}
    }finally{if($opened){$expand.Collapse()}}
}

function Select-R12SingleText([string]$Text) {
    $null=Assert-R12ActiveCase
    $main=Get-R4Main
    $field=Find-R4Element (Get-R12Area '选择原文并先看影响范围') '^原文选区$' Edit
    $handle=[intptr]$main.Current.NativeWindowHandle
    [void][R4Ui.Native]::SetForegroundWindow($handle)
    $field.SetFocus()
    if([R4Ui.Native]::GetForegroundWindow() -ne $handle -or ![Windows.Automation.Automation]::Compare([Windows.Automation.AutomationElement]::FocusedElement,$field)){throw 'R12_SOURCE_NOT_FOCUSED'}
    $provider=$field.GetCurrentPattern([Windows.Automation.TextPattern]::Pattern)
    $source=$provider.DocumentRange.GetText(-1)
    if(([regex]::Matches($source,[regex]::Escape($Text))).Count -ne 1){throw 'R12_SOURCE_NEEDS_ONE_REAL_OCCURRENCE'}
    $range=$provider.DocumentRange.FindText($Text,$false,$false)
    if(!$range -or $range.GetText(-1) -cne $Text){throw 'R12_SOURCE_TEXT_RANGE_NOT_FOUND'}
    $range.Select()
    # Match the separately observed notification helper: let the UIA Select
    # settle before a real modifier key-up reports that range to Chromium.
    Start-Sleep -Milliseconds 150
    [R4Ui.Native]::keybd_event(0x10,0,0,[uintptr]::Zero)
    [R4Ui.Native]::keybd_event(0x10,0,2,[uintptr]::Zero)
    Start-Sleep -Milliseconds 300
    $selected=$provider.GetSelection()
    if($selected.Count -ne 1 -or $selected[0].GetText(-1) -cne $Text){throw 'R12_SELECTION_READBACK_DIFFERS'}
    $start=$source.IndexOf($Text,[StringComparison]::Ordinal)
    $expectedStatus='已选 '+$start+'–'+($start+$Text.Length)
    $selectionReadback=[Diagnostics.Stopwatch]::StartNew()
    $reactMatches=0
    do{
        $reactMatches=@((Get-R12View).rows|Where-Object {$_.type -eq 'Text' -and $_.name -ceq $expectedStatus}).Count
        if($reactMatches -eq 1){break}
        if($reactMatches -gt 1){throw 'R12_REACT_SELECTION_READBACK_AMBIGUOUS'}
        Start-Sleep -Milliseconds 100
    }while($selectionReadback.ElapsedMilliseconds -lt 3000)
    if($reactMatches -ne 1){throw 'R12_REACT_SELECTION_READBACK_DIFFERS'}
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');selected=$Text;characters=$Text.Length;selectionStatus=$expectedStatus}
}

function Revoke-R12ManualRule([string]$RuleId,[string]$ActionId) {
    $null=Assert-R12ActiveCase
    $root=Get-R12Area '选择原文并先看影响范围'
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$RuleId)
    $matches=@($root.FindAll([Windows.Automation.TreeScope]::Descendants,$condition))
    if($matches.Count -eq 0){
        # Chromium merges the rule-id span into its enclosing list item's name.
        $listType=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::ListItem)
        $matches=@($root.FindAll([Windows.Automation.TreeScope]::Descendants,$listType)|Where-Object {$_.Current.Name -match ('^'+[regex]::Escape($RuleId)+'(?:仅本处|当前位置|全部材料|\s)')})
    }
    if($matches.Count -ne 1){throw 'R12_MANUAL_RULE_NOT_UNIQUE'}
    $walker=[Windows.Automation.TreeWalker]::ControlViewWalker
    $row=if($matches[0].Current.ControlType -eq [Windows.Automation.ControlType]::ListItem){$matches[0]}else{$walker.GetParent($matches[0])}
    while($row -and $row.Current.ControlType -ne [Windows.Automation.ControlType]::ListItem){
        if([Windows.Automation.Automation]::Compare($row,$root)){throw 'R12_MANUAL_RULE_ROW_NOT_FOUND'}
        $row=$walker.GetParent($row)
    }
    if(!$row){throw 'R12_MANUAL_RULE_ROW_NOT_FOUND'}
    $button=Find-R4Element $row '^撤销这一条$' Button
    $intent=Save-R12Intent $ActionId ('撤销规则 '+$RuleId)
    $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
    $intent
}

. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'round-bindings.ps1'))))
