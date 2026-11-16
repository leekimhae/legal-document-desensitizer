function Get-R12Scope {
    function Assert-ButtonSpecialScopeFacts($Config,$Proof,$Parse,$Live) {
        if($Config.kind-cne'WB08_BUTTON_VISIBILITY_SPECIAL'-or$Config.run-cne'button-visibility-20261116-01'-or$Config.expectedMaterialCount-ne1-or$Config.guestToolRoot-cne'__TOOL_ROOT__'){throw 'BUTTON_SPECIAL_CONFIG_SCOPE_DIFFERS'}
        if($Proof.status-cne'PASS'-or$Proof.receiptCount-ne1-or@($Proof.errors).Count-ne0-or@($Proof.materials).Count-ne1-or$Proof.workspace.workspaceId-cne'__WORKSPACE_ID__'){throw 'BUTTON_SPECIAL_CURRENT_SINGLE_IMPORT_REQUIRED'}
        $m=$Proof.materials[0]
        if($m.status-cne'PASS'-or$m.materialId-cnotmatch'^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'-or$m.name-cne$Config.input.name-or$m.sourceSha256-cne$Config.input.sha256-or$m.storedSha256-cne$Config.input.sha256-or$m.sourceBytes-ne$Config.input.bytes-or$m.storedBytes-ne$Config.input.bytes){throw 'BUTTON_SPECIAL_MATERIAL_BYTES_DIFFERS'}
        $expectedOutput=Join-Path $Live.desktop 'WB08-ButtonVisibility-20261116-01\positive\02_Agent脱敏材料'
        $expectedCase=Join-Path (Join-Path $Live.localAppData 'CaseRedactor\workspaces') $Proof.workspace.workspaceId
        if($Proof.workspace.caseLabel-cne'WB08-ButtonVisibility-20261116-01'-or$Proof.workspace.publishRoot-ine$expectedOutput-or$Proof.workspace.caseRoot-ine$expectedCase-or$Config.publishRoot-ine$expectedOutput){throw 'BUTTON_SPECIAL_NEW_CASE_OUTPUT_REQUIRED'}
        if($Proof.product.mainPid-ne[int]'__MAIN_PID__'-or$Proof.product.startedUtc-cne'__STARTED_UTC__'-or$Proof.product.exe-ine(Join-Path $Config.install 'runtime\electron\electron.exe')-or$Proof.product.identity-cne'DESKTOP-NTBK127\小李'-or$Proof.product.session-ne1){throw 'BUTTON_SPECIAL_PRODUCT_PROOF_DIFFERS'}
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
    if([IO.Path]::GetFullPath($RunDir).TrimEnd('\')-cne'__TOOL_ROOT__'){throw 'BUTTON_SPECIAL_TOOL_ROOT_DIFFERS'}
    $config=Read-ButtonSpecialCheckedJson 'special-config.json' '__CONFIG_SHA__'
    $proof=Read-ButtonSpecialCheckedJson 'step01-materials.json' '__PROOF_SHA__'
    $parse=Read-ButtonSpecialCheckedJson 'parse-proof.json' '__PARSE_SHA__'
    $p=Get-Process -Id $proof.product.mainPid -ErrorAction Stop
    $live=[pscustomobject]@{pid=$p.Id;uiPid=(Get-R4Main).Current.ProcessId;exe=$p.Path;session=$p.SessionId;startedUtc=$p.StartTime.ToUniversalTime().ToString('o');desktop=[Environment]::GetFolderPath('DesktopDirectory');localAppData=$env:LOCALAPPDATA;identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;elevated=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)}
    Assert-ButtonSpecialScopeFacts $config $proof $parse $live
    $document=[IO.File]::ReadAllBytes($parse.documentPath);$h=[Security.Cryptography.SHA256]::Create()
    try{$digest=([BitConverter]::ToString($h.ComputeHash($document))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}
    if($digest-cne$parse.documentSha256-or$document.Length-ne$parse.documentBytes){throw 'BUTTON_SPECIAL_PARSE_ARTIFACT_CHANGED'}
    [pscustomobject]@{workspaceId=$proof.workspace.workspaceId;caseLabel=$proof.workspace.caseLabel;publishRoot=$proof.workspace.publishRoot;materials=$proof.materials;product=$proof.product}
}
