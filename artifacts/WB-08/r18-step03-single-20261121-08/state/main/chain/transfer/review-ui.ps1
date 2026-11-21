# Loading this file defines UI helpers. It does not start recognition or a write.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'controls.ps1'))))
Add-Type -AssemblyName System.Windows.Forms

# Definitions only. The builder replaces the three static placeholders in a new
# SPECIAL package. Runtime identity is read from actual, once-sealed facts.
function Get-Step03SpecialSha([byte[]]$Bytes){
 $hasher=[Security.Cryptography.SHA256]::Create()
 try{([BitConverter]::ToString($hasher.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant()}finally{$hasher.Dispose()}
}
function Read-Step03SpecialFile([ValidateSet('special-config.json','product-bound.json','product-launch.intent.json','step01-materials.json','parse-proof.json','runtime-facts-seal.json')][string]$Name,[string]$ExpectedSha='',[string]$Root=$RunDir){
 if($Root-cne'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\r18-step03-single-20261121-08\step03-tools'-and$Root-cne'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\r18-step03-single-20261121-08'){throw 'STEP03_SPECIAL_FACT_ROOT_DIFFERS'}
 $path=Join-Path $Root $Name
 $info=Get-Item -LiteralPath $path -Force -ErrorAction Stop
 if($info.PSIsContainer-or($info.Attributes-band[IO.FileAttributes]::ReparsePoint)){throw 'STEP03_SPECIAL_FACT_NOT_PLAIN_FILE'}
 $bytes=[IO.File]::ReadAllBytes($path);$digest=Get-Step03SpecialSha $bytes
 if($ExpectedSha-and$digest-cne$ExpectedSha){throw ('STEP03_SPECIAL_FACT_SHA_DIFFERS '+$Name)}
 [pscustomobject]@{name=$Name;bytes=$bytes.Length;sha256=$digest;value=([Text.Encoding]::UTF8.GetString($bytes).TrimStart([char]0xfeff)|ConvertFrom-Json)}
}
function Assert-Step03SpecialFacts($Config,$Proof,$Parse,$Product,$Launch,$Seal,$Live,$RawFacts){
 if($Config.kind-cne'WB08_STEP03_CHAIN_SPECIAL'-or$Config.run-cne'r18-step03-single-20261121-08'-or$Config.expectedMaterialCount-ne1-or$Config.fullR4Allowed-ne$false-or$Config.ocrAllowed-ne$false-or$Config.enter03Allowed-ne$true-or$Config.resolveAllowed-ne$true){throw 'STEP03_SPECIAL_CONFIG_DIFFERS'}
 if($Config.guestRunDir-cne'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\r18-step03-single-20261121-08'-or$Config.mainRunDir-cne$Config.guestRunDir-or$Config.guestToolRoot-cne'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\r18-step03-single-20261121-08\step03-tools'-or$Config.install-cne'C:\PaddleCandidate-08\CaseRedactor-Paddle'-or$Config.expectedIdentity-cne'DESKTOP-NTBK127\小李'-or$Config.expectedSession-ne1){throw 'STEP03_SPECIAL_ROOTS_DIFFERS'}
 if($Config.caseLabel-cne'WB08-R18-Step03Single-20261121-08'-or$Config.outputRoot-cne'C:\Users\小李\Desktop\WB08-R18-Step03Single-20261121-08'-or$Config.publishRoot-cne($Config.outputRoot+'\positive\02_Agent脱敏材料')){throw 'STEP03_SPECIAL_NEW_OUTPUT_REQUIRED'}
 $sha='2add9ce65f44b66be2245d8a9685d22379b7b0f45f87b1d41af138e24537a1a2'
 if($Config.input.name-cne'01-同名甲-合成.txt'-or$Config.input.bytes-ne212-or$Config.input.sha256-cne$sha){throw 'STEP03_SPECIAL_APPROVED_SINGLE_TXT_REQUIRED'}
 if($Seal.schemaVersion-ne1-or$Seal.kind-cne'STEP03_CHAIN_RUNTIME_FACTS'-or$Seal.run-cne$Config.run-or$Seal.expectedMaterialCount-ne1-or@($Seal.refs.PSObject.Properties).Count-ne4){throw 'STEP03_SPECIAL_SEAL_DIFFERS'}
 foreach($pair in @(@('productBound','product-bound.json'),@('launchIntent','product-launch.intent.json'),@('step01','step01-materials.json'),@('parse','parse-proof.json'))){
  $actual=$RawFacts.($pair[0]);$expected=$Seal.refs.($pair[0])
  if(!$actual-or!$expected-or$actual.name-cne$pair[1]-or$expected.name-cne$pair[1]-or$actual.bytes-ne$expected.bytes-or$actual.sha256-cne$expected.sha256){throw ('STEP03_SPECIAL_SEAL_RAW_DIFFERS '+$pair[0])}
 }
 if($Product.mainPid-isnot[int]-and$Product.mainPid-isnot[long]){throw 'STEP03_SPECIAL_PRODUCT_PID_INVALID'}
 if($Product.mainPid-lt1-or$Product.exe-ine(Join-Path $Config.install 'runtime\electron\electron.exe')-or$Product.entry-ine(Join-Path $Config.install 'start-portable.cmd')-or$Product.identity-cne$Config.expectedIdentity-or$Product.session-ne1){throw 'STEP03_SPECIAL_PRODUCT_BINDING_DIFFERS'}
 foreach($field in @('mainPid','startedUtc','exe','entry','identity','session')){if($Product.$field-cne$Proof.product.$field-or$Product.$field-cne$Seal.product.$field){throw ('STEP03_SPECIAL_PRODUCT_PROOF_DIFFERS '+$field)}}
 if($Launch.entry-ine$Product.entry-or$Launch.launcher-cne'cmd.exe'-or$Launch.arguments-cne'/d /c start-portable.cmd'-or$Launch.expectedApplicationName-cne'法律文书脱敏助手'-or$Launch.outputRoot-cne$Config.outputRoot-or$Launch.fullR4-ne$false){throw 'STEP03_SPECIAL_REAL_START_COMMAND_REQUIRED'}
 if($Live.identity-cne$Config.expectedIdentity-or$Live.elevated-ne$false-or$Live.session-ne1-or$Live.pid-ne$Product.mainPid-or$Live.uiPid-ne$Product.mainPid-or$Live.exe-ine$Product.exe-or[Math]::Abs(([DateTimeOffset]::Parse($Live.startedUtc)-[DateTimeOffset]::Parse($Product.startedUtc)).TotalMilliseconds)-gt1){throw 'STEP03_SPECIAL_LIVE_PID_START_DIFFERS'}
 $case=$Proof.workspace;$material=@($Proof.materials)[0];$uuid='^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'
 if($Proof.status-cne'PASS'-or$Proof.receiptCount-ne1-or@($Proof.errors).Count-ne0-or@($Proof.materials).Count-ne1-or$case.workspaceId-cnotmatch$uuid-or$case.workspaceId-cne$Seal.workspaceId){throw 'STEP03_SPECIAL_CURRENT_SINGLE_IMPORT_REQUIRED'}
 $expectedCase=Join-Path (Join-Path $Live.localAppData 'CaseRedactor\workspaces') $case.workspaceId
 if($case.caseLabel-cne$Config.caseLabel-or$case.publishRoot-cne$Config.publishRoot-or$case.caseRoot-ine$expectedCase-or$Live.desktop-cne'C:\Users\小李\Desktop'-or$Live.localAppData-cne'C:\Users\小李\AppData\Local'-or[DateTimeOffset]::Parse($case.createdAt)-le[DateTimeOffset]::Parse($Product.startedUtc)){throw 'STEP03_SPECIAL_NEW_CASE_REQUIRED'}
 if($material.status-cne'PASS'-or$material.materialId-cnotmatch$uuid-or$material.name-cne$Config.input.name-or$material.sourceSha256-cne$sha-or$material.storedSha256-cne$sha-or$material.sourceBytes-ne212-or$material.storedBytes-ne212){throw 'STEP03_SPECIAL_MATERIAL_BYTES_DIFFERS'}
 $parseRoot=Join-Path $expectedCase '02_解析中间产物'
 if($Parse.status-cne'PASS'-or$Parse.kind-cne'BUTTON_VISIBILITY_SINGLE_TXT_PARSE_ONLY'-or$Parse.workspaceId-cne$case.workspaceId-or$Parse.materialId-cne$material.materialId-or$Parse.sourceSha256-cne$sha-or$Parse.finalEngine-cne'markitdown'-or$Parse.noOCR-ne$true-or$Parse.page02-ne$true-or$Parse.routeJobId-cnotmatch$uuid-or$Parse.routePath-ine(Join-Path (Join-Path $parseRoot $Parse.routeJobId) 'route.json')-or$Parse.routeSha256-cnotmatch'^[a-f0-9]{64}$'){throw 'STEP03_SPECIAL_PARSE_ROUTE_REQUIRED'}
 if(!$Parse.documentPath.StartsWith($parseRoot+'\',[StringComparison]::OrdinalIgnoreCase)-or[IO.Path]::GetFileName($Parse.documentPath)-cne'document.md'-or$Parse.documentBytes-lt1-or$Parse.documentSha256-cnotmatch'^[a-f0-9]{64}$'){throw 'STEP03_SPECIAL_PARSE_DOCUMENT_REQUIRED'}
}
function Get-Step03SpecialLive($Product){
 $proc=Get-Process -Id $Product.mainPid -ErrorAction Stop
 [pscustomobject]@{pid=$proc.Id;uiPid=(Get-R18Main).Current.ProcessId;exe=$proc.Path;session=$proc.SessionId;startedUtc=$proc.StartTime.ToUniversalTime().ToString('o');desktop=[Environment]::GetFolderPath('DesktopDirectory');localAppData=$env:LOCALAPPDATA;identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;elevated=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)}
}
function Assert-Step03SpecialDocument($Parse){
 $info=Get-Item -LiteralPath $Parse.documentPath -Force -ErrorAction Stop
 if($info.PSIsContainer-or($info.Attributes-band[IO.FileAttributes]::ReparsePoint)){throw 'STEP03_SPECIAL_PARSED_DOCUMENT_NOT_PLAIN'}
 $bytes=[IO.File]::ReadAllBytes($Parse.documentPath)
 if($bytes.Length-ne$Parse.documentBytes-or(Get-Step03SpecialSha $bytes)-cne$Parse.documentSha256){throw 'STEP03_SPECIAL_PARSED_DOCUMENT_CHANGED'}
}
function Read-Step03SpecialRuntime {
 if([IO.Path]::GetFullPath($RunDir).TrimEnd('\')-cne'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\r18-step03-single-20261121-08\step03-tools'){throw 'STEP03_SPECIAL_TOOL_ROOT_DIFFERS'}
 $config=Read-Step03SpecialFile 'special-config.json' 'da45392bf2c4f236dff582b514423ae47c2cb9403ec9c4d6b2023e507b1d727f'
 $sourceRoot=$config.value.mainRunDir
 $raws=[pscustomobject]@{productBound=(Read-Step03SpecialFile 'product-bound.json' '' $sourceRoot);launchIntent=(Read-Step03SpecialFile 'product-launch.intent.json' '' $sourceRoot);step01=(Read-Step03SpecialFile 'step01-materials.json' '' $sourceRoot);parse=(Read-Step03SpecialFile 'parse-proof.json' '' $sourceRoot)}
 [pscustomobject]@{config=$config.value;raws=$raws}
}
function Get-R18Scope {
 $runtime=Read-Step03SpecialRuntime;$raws=$runtime.raws;$seal=Read-Step03SpecialFile 'runtime-facts-seal.json' '668ebb54079fb06e4322732848949164122075877dde543dd19bdaadf39b00fa';$live=Get-Step03SpecialLive $raws.productBound.value
 Assert-Step03SpecialFacts $runtime.config $raws.step01.value $raws.parse.value $raws.productBound.value $raws.launchIntent.value $seal.value $live $raws
 Assert-Step03SpecialDocument $raws.parse.value
 [pscustomobject]@{workspaceId=$raws.step01.value.workspace.workspaceId;caseLabel=$raws.step01.value.workspace.caseLabel;publishRoot=$raws.step01.value.workspace.publishRoot;materials=$raws.step01.value.materials;product=$raws.productBound.value}
}


function Assert-R18ActiveCase {
    $scope=Get-R18Scope
    $main=Get-R18Main
    if($scope.product.mainPid -and $main.Current.ProcessId -ne $scope.product.mainPid){throw 'R18_DIFFERENT_PRODUCT_WINDOW'}
    $view=Get-R18Tree -Limit 1800
    $names=($view.elements|ForEach-Object {$_.name}) -join ' '
    if(!$names.Contains($scope.workspaceId) -or !$names.Contains($scope.caseLabel)){throw 'R18_ACTIVE_CASE_NOT_READ_BACK'}
    $scope
}

function Get-R18View {
    $scope=Assert-R18ActiveCase
    $view=Get-R18Tree -Limit 3500
    $texts=@($view.elements|Where-Object {$_.name}|ForEach-Object {$_.name})
    $receipt=[regex]::Match(($texts -join ''),'当前识别[：:]\s*(\d+)\s*份材料[，,]\s*(\d+)\s*处建议')
    [ordered]@{utc=$view.utc;workspaceId=$scope.workspaceId;hasScanReceipt=$receipt.Success;
        documents=$(if($receipt.Success){[int]$receipt.Groups[1].Value}else{$null});
        findings=$(if($receipt.Success){[int]$receipt.Groups[2].Value}else{$null});
        errors=@($texts|Where-Object {$_ -match '[（(][A-Z][A-Z0-9_]{2,}[）)]|识别回执已失效'});
        rows=$view.elements}
}

function Get-R18Area([string]$Name,$Main=$null) {
    $main=if($null -ne $Main){$Main}else{Get-R18Main}
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$Name)
    $matches=@($main.FindAll([Windows.Automation.TreeScope]::Descendants,$condition))
    $roots=@($matches|Where-Object {
        $_.FindAll([Windows.Automation.TreeScope]::Descendants,
            [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Button)).Count -gt 0
    })
    if($roots.Count -ne 1){throw "R18_AREA_COUNT=$($roots.Count) name=$Name"}
    $roots[0]
}

function Wait-R18Control([string]$Pattern,[string]$Type='Button',[int]$Seconds=20) {
    $timer=[Diagnostics.Stopwatch]::StartNew()
    do {
        try{return Find-R18Element (Get-R18Main) $Pattern $Type}
        catch{if($_.Exception.Message -notmatch 'R4_CONTROL_COUNT=0'){throw}}
        Start-Sleep -Milliseconds 250
    }while($timer.Elapsed.TotalSeconds -lt $Seconds)
    throw "R18_CONTROL_PENDING $Pattern"
}

function Save-R18Intent([string]$ActionId,[string]$Control) {
    if($ActionId -notmatch '^[a-z0-9-]+$'){throw 'R18_ACTION_ID_REQUIRED'}
    $scope=Assert-R18ActiveCase
    $record=[ordered]@{utc=[datetime]::UtcNow.ToString('o');actionId=$ActionId;control=$Control;workspaceId=$scope.workspaceId}
    $path=Join-Path $RunDir ($ActionId+'.intent.json')
    $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($record|ConvertTo-Json -Depth 5))
    $stream=[IO.File]::Open($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
    try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
    $record
}

function Invoke-R18Button(
    [string]$Pattern,[string]$ActionId='',[string]$Area='',[switch]$EnsureVisible,[scriptblock]$BeforeInvoke,
    [ValidateSet('Button','Hyperlink')][string]$ControlType='Button',
    [scriptblock]$Perform={param($Control) $Control.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()},
    [scriptblock]$FindTargets,[scriptblock]$ShouldInvoke,[string]$IntentControl='',
    [ValidateSet('','02','03')][string]$ExpectedPage=''
) {
    # EnsureVisible is retained for old callers. There is no unguarded path.
    $expectedWorkspace=$null
    $positioningError={param($Record)
        $problem=$Record.Exception
        while($null-ne$problem){
            if($problem -is [Windows.Automation.ElementNotAvailableException] -or $problem.Message -match 'R[0-9]+_(?:AREA_COUNT=|MAIN_WINDOW_COUNT=|PRODUCT_WINDOW_PROCESS_NOT_FOUND|VISIBILITY_PRODUCT_WINDOW_CHANGED|VISIBILITY_EXPECTED_PAGE(?:02|03)|DIFFERENT_PRODUCT_WINDOW|MANUAL_RULE_(?:NOT_UNIQUE|ROW_NOT_FOUND))'){return $true}
            $problem=$problem.InnerException
        }
        $false
    }
    $blocked={param([string]$Reason)
        $diagnostic=@{status='BLOCKED';canInvoke=$false;submitted=$false;reason=$Reason;snapshot=@{status='unavailable';available=$false;reason=$Reason}}
        $evidence=Save-R18GuardEvidence 'step03-visibility-context-blocked' @{workspaceId=$expectedWorkspace;target=$Pattern;diagnostic=$diagnostic}
        [pscustomobject]@{status='BLOCKED';canInvoke=$false;submitted=$false;policyValidationPassed=$false;workspaceId=$expectedWorkspace;reason=$Reason;diagnostic=$diagnostic;diagnosticPath=$evidence;automaticRetryAllowed=$false}
    }
    try {$scope=Assert-R18ActiveCase}catch{if(& $positioningError $_){return (& $blocked $_.Exception.Message)};throw}
    $expectedWorkspace=$scope.workspaceId;$expectedPid=$scope.product.mainPid
    $bindingError=if(($expectedPid -isnot [int] -and $expectedPid -isnot [long]) -or $expectedPid -le 0){'POSITIVE_PRODUCT_PID_BINDING_REQUIRED'}elseif($ActionId -cnotmatch '^[a-z0-9-]+$'){'ACTION_ID_REQUIRED'}else{''}
    if($bindingError){
        $evidence=Save-R18GuardEvidence 'step03-visibility-context-blocked' @{workspaceId=$expectedWorkspace;target=$Pattern;reason=$bindingError}
        return [pscustomobject]@{status='BLOCKED';canInvoke=$false;submitted=$false;policyValidationPassed=$false;workspaceId=$expectedWorkspace;reason=$bindingError;diagnosticPath=$evidence;automaticRetryAllowed=$false}
    }
    if(!$ExpectedPage){if($Pattern -cin @('^读取类别与本案识别状态$','^运行本案识别$')){$ExpectedPage='02'}elseif($Area -ceq '逐项核对替换建议'){$ExpectedPage='03'}}
    $find={param($Main,$NamePattern)
        $root=if($Area){Get-R18Area $Area $Main}else{$Main}
        if($FindTargets){@(& $FindTargets $root $NamePattern)}else{
            @($root.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)|Where-Object {
                try {!$_.Current.IsPassword -and $_.Current.ControlType.ProgrammaticName -ceq ('ControlType.'+$ControlType) -and $_.Current.Name -match $NamePattern}catch{$false}
            })
        }
    }
    $checkContext={
        $current=Assert-R18ActiveCase
        if($current.workspaceId -cne $expectedWorkspace){throw 'R18_VISIBILITY_WORKSPACE_CHANGED'}
        $main=Get-R18Main
        if($main.Current.ProcessId -ne $expectedPid){throw 'R18_VISIBILITY_PRODUCT_WINDOW_CHANGED'}
        $view=Get-R18View;Assert-R18ViewScope $view $current
        if ($ExpectedPage -ceq '03') {
            $phaseGuard=if ($ActionId -ceq 'step03-review-refresh-after-resolve') {'AfterGroup'} else {'BeforeGroup'}
            $null=Get-R18ReviewDiagnosticState $view $current $phaseGuard
        }
        if($ExpectedPage){
            $group=if($ExpectedPage -ceq '02'){'选择类别并查看识别建议'}else{'逐项核对替换建议'}
            if(@($view.rows|Where-Object {$_.type -ceq 'Group' -and $_.name -ceq $group}).Count -ne 1){throw ('R18_VISIBILITY_EXPECTED_PAGE'+$ExpectedPage)}
        }
        $current
    }
    try {$null=& $checkContext}catch{if(& $positioningError $_){return (& $blocked $_.Exception.Message)};throw}
    $position=Resolve-R18VisibleButton $Pattern -FindTarget $find -RequireScrollIntoView ($ControlType -ceq 'Button')
    $diagnosticPath=Save-R18GuardEvidence 'step03-visibility-position' @{workspaceId=$expectedWorkspace;target=$Pattern;area=$Area;position=$position.diagnostic;navigationPerformed=$false}
    if(!$position.canInvoke){return [pscustomobject]@{status='BLOCKED';canInvoke=$false;submitted=$false;policyValidationPassed=$false;workspaceId=$expectedWorkspace;target=$Pattern;reason=$position.diagnostic.reason;diagnosticPath=$diagnosticPath;diagnostic=$position.diagnostic}}
    try {$current=& $checkContext}catch{if(& $positioningError $_){return (& $blocked $_.Exception.Message)};throw}
    if($BeforeInvoke){$null=& $BeforeInvoke $current}
    try {$current=& $checkContext}catch{if(& $positioningError $_){return (& $blocked $_.Exception.Message)};throw}
    # Reacquire the main first, then the Area beneath that exact fresh main.
    # Never filter disabled/offscreen candidates before the uniqueness check.
    try {
        $main=Get-R18Main;$targets=@(& $find $main $Pattern)
        $control=if($targets.Count -eq 1){$targets[0]}else{$null}
        $snapshot=Get-R18VisibilitySnapshot $control $main
    }catch{if(& $positioningError $_){return (& $blocked $_.Exception.Message)};throw}
    $pidMatches=$snapshot.main.processId -eq $expectedPid -and $main.Current.ProcessId -eq $expectedPid
    $canInvoke=$targets.Count -eq 1 -and $snapshot.available -and $pidMatches
    $final=[ordered]@{status=$(if($canInvoke){'READY'}else{'BLOCKED'});canInvoke=[bool]$canInvoke;targetPattern=$Pattern;area=$Area;reason=$(if(!$pidMatches){'PRODUCT_WINDOW_CHANGED'}elseif($targets.Count -ne 1){'TARGET_COUNT_'+$targets.Count}elseif(!$snapshot.available){'FINAL_POSITION_NOT_AVAILABLE'}else{'READY'});reacquireCount=1;snapshot=$snapshot;submitted=$false;policyValidationPassed=$false}
    $finalPath=Save-R18GuardEvidence 'step03-visibility-before-intent' @{workspaceId=$expectedWorkspace;target=$Pattern;position=$final;navigationPerformed=$false}
    if(!$canInvoke){return [pscustomobject]@{status='BLOCKED';canInvoke=$false;submitted=$false;policyValidationPassed=$false;workspaceId=$expectedWorkspace;target=$Pattern;reason=$final.reason;diagnosticPath=$finalPath;diagnostic=$final}}
    try {$needed=if($ShouldInvoke){& $ShouldInvoke $control}else{$true}}catch{if(& $positioningError $_){return (& $blocked $_.Exception.Message)};throw}
    if(!$needed){return [pscustomobject]@{status='ALREADY_SET';canInvoke=$false;submitted=$false;workspaceId=$expectedWorkspace;diagnosticPath=$finalPath}}
    try {
        $nameProperty=$control.Current.PSObject.Properties['Name']
        if($null-eq$nameProperty){return (& $blocked 'TARGET_NAME_UNAVAILABLE')}
        $liveName=$nameProperty.GetType().GetProperty('Value').GetValue($nameProperty,$null)
        if($liveName -isnot [string] -or [string]::IsNullOrWhiteSpace($liveName) -or $liveName -notmatch $Pattern){return (& $blocked 'TARGET_NAME_UNAVAILABLE_OR_CHANGED')}
        $intentName=if($IntentControl){$IntentControl}else{$liveName}
    }catch{if(& $positioningError $_){return (& $blocked $_.Exception.Message)};throw}
    try {$event=Save-R18Intent $ActionId $intentName}catch{
        if((& $positioningError $_) -and ![IO.File]::Exists((Join-Path $RunDir ($ActionId+'.intent.json')))){return (& $blocked $_.Exception.Message)}
        throw
    }
    try {
        $value=& $Perform $control
        if($null-ne$value -and $value -isnot [string] -and $value -isnot [bool] -and $value -isnot [int] -and $value -isnot [long] -and $value -isnot [double]){throw 'UI_ACTION_RESULT_NOT_SCALAR'}
    }catch{
        $unknown=Save-R18GuardEvidence 'step03-visibility-submission-unknown' @{workspaceId=$expectedWorkspace;target=$Pattern;intent=$event;position=$final;error=$_.Exception.Message;automaticRetryAllowed=$false}
        return [pscustomobject]@{status='SUBMISSION_UNKNOWN';canInvoke=$false;submitted=$null;policyValidationPassed=$false;workspaceId=$expectedWorkspace;intent=$event;diagnosticPath=$unknown;automaticRetryAllowed=$false}
    }
    [pscustomobject]@{status='INVOKED';canInvoke=$true;submitted=$true;policyValidationPassed=$false;actionId=$event.actionId;control=$event.control;workspaceId=$expectedWorkspace;intent=$event;diagnosticPath=$finalPath;value=$value}
}

function Invoke-R18Page([ValidateSet('自动解析','复核结果','导出材料','添加材料')][string]$Label,[string]$ActionId='') {
    if(!$ActionId){$ids=@{'自动解析'='parse';'复核结果'='review';'导出材料'='export';'添加材料'='import'};$ActionId='step03-page-'+$ids[$Label]}
    $result=Invoke-R18Button ('^'+[regex]::Escape($Label)) $ActionId -ControlType Hyperlink
    if($result.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){return $result}
    $result|Add-Member -NotePropertyName page -NotePropertyValue $Label
    $result
}

function Expand-R18Summary([string]$Pattern,[bool]$Expanded=$true,[string]$ActionId='') {
    if(!$ActionId){$hash=[Security.Cryptography.SHA256]::Create();try{$key=([BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($Pattern+'|'+$Expanded)))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()};$ActionId='step03-summary-'+$key.Substring(0,16)}
    $wanted=if($Expanded){'Expanded'}else{'Collapsed'}
    $needed={param($Control) $Control.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern).Current.ExpandCollapseState.ToString() -cne $wanted}
    $perform={param($Control)
        $pattern=$Control.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern)
        if($Expanded){$pattern.Expand()}else{$pattern.Collapse()}
        $pattern.Current.ExpandCollapseState.ToString()
    }
    $result=Invoke-R18Button $Pattern $ActionId -ExpectedPage '03' -Perform $perform -ShouldInvoke $needed
    if($result.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){return $result}
    $result|Add-Member -NotePropertyName summary -NotePropertyValue $Pattern
    $result|Add-Member -NotePropertyName state -NotePropertyValue $(if($result.status -ceq 'ALREADY_SET'){$wanted}else{$result.value})
    $result
}

function Set-R18Edit([string]$Pattern,[string]$Value,[string]$Area='') {
    $null=Assert-R18ActiveCase
    $main=Get-R18Main
    $root=if($Area){Get-R18Area $Area}else{$main}
    $field=Find-R18Element $root $Pattern Edit
    if($field.Current.IsPassword){throw 'R18_SECRET_FIELD_UNSUPPORTED'}
    $handle=[intptr]$main.Current.NativeWindowHandle
    [void][R18Ui.Native]::SetForegroundWindow($handle)
    $field.SetFocus()
    if([R18Ui.Native]::GetForegroundWindow() -ne $handle -or ![Windows.Automation.Automation]::Compare([Windows.Automation.AutomationElement]::FocusedElement,$field)){throw 'R18_EDIT_NOT_FOCUSED'}
    $previous=[Windows.Forms.Clipboard]::GetDataObject()
    try{
        [Windows.Forms.Clipboard]::SetText($Value)
        [Windows.Forms.SendKeys]::SendWait('^a')
        [Windows.Forms.SendKeys]::SendWait('^v')
        [Windows.Forms.SendKeys]::SendWait('{TAB}')
    }finally{if($previous){[Windows.Forms.Clipboard]::SetDataObject($previous,$true)}else{[Windows.Forms.Clipboard]::Clear()}}
    $timer=[Diagnostics.Stopwatch]::StartNew()
    do{
        $field=Find-R18Element $root $Pattern Edit
        $actual=$field.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value
        if($actual -ceq $Value){break}
        Start-Sleep -Milliseconds 100
    }while($timer.Elapsed.TotalSeconds -lt 4)
    if($actual -cne $Value){throw 'R18_EDIT_READBACK_DIFFERS'}
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');field=$field.Current.Name;value=$actual}
}

function Set-R18Choice([string]$Field,[string]$Option,[string]$Area='') {
    $null=Assert-R18ActiveCase
    # Row/summary changes can replace a ComboBox asynchronously. Only observe
    # until one enabled control exists; ambiguous controls still fail at once.
    $lookupTimer=[Diagnostics.Stopwatch]::StartNew()
    $combo=$null
    while($lookupTimer.ElapsedMilliseconds -lt 5000){
        try{
            $root=if($Area){Get-R18Area $Area}else{Get-R18Main}
            $candidate=Find-R18Element $root ('^'+[regex]::Escape($Field)+'\s*$') ComboBox
            if($candidate.Current.IsEnabled){$combo=$candidate;break}
        }catch{if($_.Exception.Message -notmatch '^(R4_CONTROL_COUNT|R18_AREA_COUNT)=0(?:\s|$)'){throw}}
        $remaining=5000-$lookupTimer.ElapsedMilliseconds
        if($remaining -gt 0){Start-Sleep -Milliseconds ([Math]::Min(100,$remaining))}
    }
    if(!$combo){throw ('R18_COMBO_UNAVAILABLE_BEFORE_SELECT field='+$Field)}
    $expand=$combo.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern)
    if($expand.Current.ExpandCollapseState.ToString() -ne 'Expanded'){$expand.Expand()}
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$Option)
    $choices=@($combo.FindAll([Windows.Automation.TreeScope]::Descendants,$condition)|Where-Object {$_.Current.ControlType -eq [Windows.Automation.ControlType]::ListItem})
    if($choices.Count -eq 0){$choices=@(Find-R18Element (Get-R18Main) ('^'+[regex]::Escape($Option)+'$') ListItem)}
    if($choices.Count -ne 1){throw 'R18_OPTION_NOT_UNIQUE'}
    $choices[0].GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern).Select()
    # Chromium's select ComboBox exposes ValuePattern, not SelectionPattern.
    # confirm/keep changes the controlled details open state. Reopen that
    # specific view for readback only; never send SelectionItem.Select twice.
    if($Field -ceq '操作' -and $Area -ceq '逐项核对替换建议' -and $Option -cin @('确认建议','保留原文')){
        $expansion=Expand-R18Summary '^指定代称或撤销已有决定$' $true
        if($expansion.status -cin @('BLOCKED','SUBMISSION_UNKNOWN')){return $expansion}
    }
    # Reacquire both root and ComboBox for readback. Never resend Select while
    # waiting for the new child control or its controlled value to settle.
    $readbackTimer=[Diagnostics.Stopwatch]::StartNew()
    $actualOption=$null
    while($readbackTimer.ElapsedMilliseconds -lt 5000){
        try{
            $root=if($Area){Get-R18Area $Area}else{Get-R18Main}
            $freshCombo=Find-R18Element $root ('^'+[regex]::Escape($Field)+'\s*$') ComboBox
            if($freshCombo.Current.IsEnabled){
                $actualOption=$freshCombo.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value
                if($actualOption -ceq $Option){break}
            }
        }catch{if($_.Exception.Message -notmatch '^(R4_CONTROL_COUNT|R18_AREA_COUNT)=0(?:\s|$)'){throw}}
        $remaining=5000-$readbackTimer.ElapsedMilliseconds
        if($remaining -gt 0){Start-Sleep -Milliseconds ([Math]::Min(100,$remaining))}
    }
    if($actualOption -cne $Option){throw ('R18_OPTION_READBACK_DIFFERS field='+$Field)}
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');field=$Field;option=$Option}
}

function Get-R18PolicyChoices {
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::CheckBox)
    foreach($box in (Get-R18Main).FindAll([Windows.Automation.TreeScope]::Descendants,$condition)){
        $toggle=$null
        if($box.Current.IsPassword -or !$box.TryGetCurrentPattern([Windows.Automation.TogglePattern]::Pattern,[ref]$toggle)){continue}
        [ordered]@{label=$box.Current.Name;state=$toggle.Current.ToggleState.ToString();enabled=$box.Current.IsEnabled}
    }
}

function Set-R18Check([string]$Pattern,[bool]$Checked,[string]$Area='') {
    $null=Assert-R18ActiveCase
    $root=if($Area){Get-R18Area $Area}else{Get-R18Main}
    $box=Find-R18Element $root $Pattern CheckBox
    $toggle=$box.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern)
    $target=if($Checked){'On'}else{'Off'}
    $before=$toggle.Current.ToggleState.ToString()
    if($before -eq 'Indeterminate'){throw 'R18_CHECK_INDETERMINATE'}
    if($before -ne $target){$toggle.Toggle()}
    $timer=[Diagnostics.Stopwatch]::StartNew()
    do{
        $box=Find-R18Element $root $Pattern CheckBox
        $actual=$box.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern).Current.ToggleState.ToString()
        if($actual -eq $target){break}
        Start-Sleep -Milliseconds 100
    }while($timer.Elapsed.TotalSeconds -lt 4)
    if($actual -ne $target){throw 'R18_CHECK_READBACK_DIFFERS'}
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');field=$box.Current.Name;before=$before;after=$actual}
}

function Get-R18Table([string]$Name) {
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$Name)
    $matches=@((Get-R18Main).FindAll([Windows.Automation.TreeScope]::Descendants,$condition))
    if($matches.Count -ne 1){throw 'R18_TABLE_NOT_UNIQUE'}
    foreach($cell in $matches[0].FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)){
        $p=$cell.Current
        if($p.IsPassword -or !$p.ControlType -or !$p.Name){continue}
        [ordered]@{type=$p.ControlType.ProgrammaticName;name=$p.Name;id=$p.AutomationId}
    }
}

function Get-R18ViewUntil([scriptblock]$Predicate,[int]$Seconds=35) {
    $timer=[Diagnostics.Stopwatch]::StartNew()
    do{
        $view=Get-R18View
        if(& $Predicate $view){return $view}
        Start-Sleep -Milliseconds 500
    }while($timer.Elapsed.TotalSeconds -lt $Seconds)
    $view
}

function Get-R18GroupFields {
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Edit)
    foreach($field in (Get-R18Main).FindAll([Windows.Automation.TreeScope]::Descendants,$condition)){
        $p=$field.Current
        if($p.IsPassword -or $p.Name -notmatch '^([A-Za-z0-9_-]+:\d+) 分组$'){continue}
        [ordered]@{mentionId=$Matches[1];control=$p.Name;value=$field.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value}
    }
}

function Get-R18Options([string]$Field,[string]$Area='') {
    $root=if($Area){Get-R18Area $Area}else{Get-R18Main}
    $combo=Find-R18Element $root ('^'+[regex]::Escape($Field)+'\s*$') ComboBox
    $expand=$combo.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern)
    $opened=$expand.Current.ExpandCollapseState.ToString() -ne 'Expanded'
    if($opened){$expand.Expand()}
    try{
        $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::ListItem)
        $items=@($combo.FindAll([Windows.Automation.TreeScope]::Descendants,$condition))
        if(!$items.Count){
            # Native select popup items can be siblings of the ComboBox.
            # Navigation list items do not expose SelectionItemPattern.
            $items=@((Get-R18Main).FindAll([Windows.Automation.TreeScope]::Descendants,$condition)|Where-Object {
                if($_.Current.IsOffscreen){return $false}
                $selectionItem=$null
                $_.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$selectionItem)
            })
        }
        if(!$items.Count){throw 'R18_OPTIONS_ARE_IN_POPUP_READ_CURRENT_TREE'}
        foreach($item in $items){$item.Current.Name}
    }finally{if($opened){$expand.Collapse()}}
}

function Select-R18SingleText([string]$Text) {
    $null=Assert-R18ActiveCase
    $main=Get-R18Main
    $field=Find-R18Element (Get-R18Area '选择原文并先看影响范围') '^原文选区$' Edit
    $handle=[intptr]$main.Current.NativeWindowHandle
    [void][R18Ui.Native]::SetForegroundWindow($handle)
    $field.SetFocus()
    if([R18Ui.Native]::GetForegroundWindow() -ne $handle -or ![Windows.Automation.Automation]::Compare([Windows.Automation.AutomationElement]::FocusedElement,$field)){throw 'R18_SOURCE_NOT_FOCUSED'}
    $provider=$field.GetCurrentPattern([Windows.Automation.TextPattern]::Pattern)
    $source=$provider.DocumentRange.GetText(-1)
    if(([regex]::Matches($source,[regex]::Escape($Text))).Count -ne 1){throw 'R18_SOURCE_NEEDS_ONE_REAL_OCCURRENCE'}
    $range=$provider.DocumentRange.FindText($Text,$false,$false)
    if(!$range -or $range.GetText(-1) -cne $Text){throw 'R18_SOURCE_TEXT_RANGE_NOT_FOUND'}
    $range.Select()
    # Match the separately observed notification helper: let the UIA Select
    # settle before a real modifier key-up reports that range to Chromium.
    Start-Sleep -Milliseconds 150
    [R18Ui.Native]::keybd_event(0x10,0,0,[uintptr]::Zero)
    [R18Ui.Native]::keybd_event(0x10,0,2,[uintptr]::Zero)
    Start-Sleep -Milliseconds 300
    $selected=$provider.GetSelection()
    if($selected.Count -ne 1 -or $selected[0].GetText(-1) -cne $Text){throw 'R18_SELECTION_READBACK_DIFFERS'}
    $start=$source.IndexOf($Text,[StringComparison]::Ordinal)
    $expectedStatus='已选 '+$start+'–'+($start+$Text.Length)
    $selectionReadback=[Diagnostics.Stopwatch]::StartNew()
    $reactMatches=0
    do{
        $reactMatches=@((Get-R18View).rows|Where-Object {$_.type -eq 'Text' -and $_.name -ceq $expectedStatus}).Count
        if($reactMatches -eq 1){break}
        if($reactMatches -gt 1){throw 'R18_REACT_SELECTION_READBACK_AMBIGUOUS'}
        Start-Sleep -Milliseconds 100
    }while($selectionReadback.ElapsedMilliseconds -lt 3000)
    if($reactMatches -ne 1){throw 'R18_REACT_SELECTION_READBACK_DIFFERS'}
    [ordered]@{utc=[datetime]::UtcNow.ToString('o');selected=$Text;characters=$Text.Length;selectionStatus=$expectedStatus}
}

function Revoke-R18ManualRule([string]$RuleId,[string]$ActionId) {
    $findRule={param($Root,$NamePattern)
        $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$RuleId)
        $matches=@($Root.FindAll([Windows.Automation.TreeScope]::Descendants,$condition))
        if($matches.Count -eq 0){
            $listType=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::ListItem)
            $matches=@($Root.FindAll([Windows.Automation.TreeScope]::Descendants,$listType)|Where-Object {$_.Current.Name -match ('^'+[regex]::Escape($RuleId)+'(?:仅本处|当前位置|全部材料|\s)')})
        }
        if($matches.Count -ne 1){throw 'R18_MANUAL_RULE_NOT_UNIQUE'}
        $walker=[Windows.Automation.TreeWalker]::ControlViewWalker
        $row=if($matches[0].Current.ControlType -eq [Windows.Automation.ControlType]::ListItem){$matches[0]}else{$walker.GetParent($matches[0])}
        while($row -and $row.Current.ControlType -ne [Windows.Automation.ControlType]::ListItem){
            if([Windows.Automation.Automation]::Compare($row,$Root)){throw 'R18_MANUAL_RULE_ROW_NOT_FOUND'}
            $row=$walker.GetParent($row)
        }
        if(!$row){throw 'R18_MANUAL_RULE_ROW_NOT_FOUND'}
        @($row.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)|Where-Object {try{!$_.Current.IsPassword -and $_.Current.ControlType.ProgrammaticName -ceq 'ControlType.Button' -and $_.Current.Name -match $NamePattern}catch{$false}})
    }
    Invoke-R18Button '^撤销这一条$' $ActionId '选择原文并先看影响范围' -ExpectedPage '03' -FindTargets $findRule -IntentControl ('撤销规则 '+$RuleId)
}

. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'round-bindings.ps1'))))


function Wait-R18Step03Button($Scope,[string]$Name,[ValidateSet('Strict','BeforeGroup','AfterGroup','Final')][string]$ReviewPhase='Strict') {
    $timer=[Diagnostics.Stopwatch]::StartNew()
    while ($timer.ElapsedMilliseconds -lt 35000) {
        $view=Get-R18View
        Assert-R18ViewScope $view $Scope
        $diagnostic=Get-R18ReviewDiagnosticState $view $Scope $ReviewPhase
        $buttons=@($view.rows | Where-Object { $_.type -ceq 'Button' -and $_.name -ceq $Name })
        if ($buttons.Count -gt 1) { throw 'R18_STEP03_BUTTON_NOT_UNIQUE' }
        $pageReady=$true
        if ($ReviewPhase -cne 'Strict') {
            $panels=@($view.rows | Where-Object { $_.type -ceq 'Group' -and $_.name -ceq '逐项核对替换建议' })
            if ($panels.Count -gt 1) { throw 'R18_REVIEW_PANEL_NOT_UNIQUE' }
            $pageReady=$panels.Count -eq 1
        }
        $busy=@($view.rows | Where-Object {
            $_.type -ceq 'Text' -and $_.name -match '^正在处理复核操作|^正在读取本案(?:件)?|^其他步骤正在运行'
        })
        $remaining=35000-$timer.ElapsedMilliseconds
        if ($remaining -le 0) { break }
        $finalReady=$ReviewPhase -cne 'Final' -or ($diagnostic -ceq 'CLEAR' -and @($view.rows | Where-Object {
            $_.type -ceq 'Text' -and $_.id -ceq 'review-title' -and $_.name -ceq '复核进度'
        }).Count -eq 1)
        if ($pageReady -and $finalReady -and $buttons.Count -eq 1 -and $buttons[0].enabled -is [bool] -and $buttons[0].enabled -and !$busy.Count) {
            return $view
        }
        Start-Sleep -Milliseconds ([int][Math]::Min(200,$remaining))
    }
    throw 'R18_STEP03_BUTTON_WAIT_TIMEOUT'
}
