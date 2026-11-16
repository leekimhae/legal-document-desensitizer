# Definitions only. The builder replaces the three static placeholders in a new
# SPECIAL package. Runtime identity is read from actual, once-sealed facts.
function Get-Step03SpecialSha([byte[]]$Bytes){
 $hasher=[Security.Cryptography.SHA256]::Create()
 try{([BitConverter]::ToString($hasher.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant()}finally{$hasher.Dispose()}
}
function Read-Step03SpecialFile([ValidateSet('special-config.json','product-bound.json','product-launch.intent.json','step01-materials.json','parse-proof.json','runtime-facts-seal.json')][string]$Name,[string]$ExpectedSha='',[string]$Root=$RunDir){
 if($Root-cne'__TOOL_ROOT__'-and$Root-cne'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\step03-chain-20261116-01'){throw 'STEP03_SPECIAL_FACT_ROOT_DIFFERS'}
 $path=Join-Path $Root $Name
 $info=Get-Item -LiteralPath $path -Force -ErrorAction Stop
 if($info.PSIsContainer-or($info.Attributes-band[IO.FileAttributes]::ReparsePoint)){throw 'STEP03_SPECIAL_FACT_NOT_PLAIN_FILE'}
 $bytes=[IO.File]::ReadAllBytes($path);$digest=Get-Step03SpecialSha $bytes
 if($ExpectedSha-and$digest-cne$ExpectedSha){throw ('STEP03_SPECIAL_FACT_SHA_DIFFERS '+$Name)}
 [pscustomobject]@{name=$Name;bytes=$bytes.Length;sha256=$digest;value=([Text.Encoding]::UTF8.GetString($bytes).TrimStart([char]0xfeff)|ConvertFrom-Json)}
}
function Assert-Step03SpecialFacts($Config,$Proof,$Parse,$Product,$Launch,$Seal,$Live,$RawFacts){
 if($Config.kind-cne'WB08_STEP03_CHAIN_SPECIAL'-or$Config.run-cne'step03-chain-20261116-01'-or$Config.expectedMaterialCount-ne1-or$Config.fullR4Allowed-ne$false-or$Config.ocrAllowed-ne$false-or$Config.enter03Allowed-ne$true-or$Config.resolveAllowed-ne$true){throw 'STEP03_SPECIAL_CONFIG_DIFFERS'}
 if($Config.guestRunDir-cne'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\step03-chain-20261116-01'-or$Config.mainRunDir-cne$Config.guestRunDir-or$Config.guestToolRoot-cne'__TOOL_ROOT__'-or$Config.install-cne'C:\PaddleCandidate-05\CaseRedactor-Paddle'-or$Config.expectedIdentity-cne'DESKTOP-NTBK127\小李'-or$Config.expectedSession-ne1){throw 'STEP03_SPECIAL_ROOTS_DIFFERS'}
 if($Config.caseLabel-cne'WB08-Step03Chain-20261116-01'-or$Config.outputRoot-cne'C:\Users\小李\Desktop\WB08-Step03Chain-20261116-01'-or$Config.publishRoot-cne($Config.outputRoot+'\positive\02_Agent脱敏材料')){throw 'STEP03_SPECIAL_NEW_OUTPUT_REQUIRED'}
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
 [pscustomobject]@{pid=$proc.Id;uiPid=(Get-R16Main).Current.ProcessId;exe=$proc.Path;session=$proc.SessionId;startedUtc=$proc.StartTime.ToUniversalTime().ToString('o');desktop=[Environment]::GetFolderPath('DesktopDirectory');localAppData=$env:LOCALAPPDATA;identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;elevated=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)}
}
function Assert-Step03SpecialDocument($Parse){
 $info=Get-Item -LiteralPath $Parse.documentPath -Force -ErrorAction Stop
 if($info.PSIsContainer-or($info.Attributes-band[IO.FileAttributes]::ReparsePoint)){throw 'STEP03_SPECIAL_PARSED_DOCUMENT_NOT_PLAIN'}
 $bytes=[IO.File]::ReadAllBytes($Parse.documentPath)
 if($bytes.Length-ne$Parse.documentBytes-or(Get-Step03SpecialSha $bytes)-cne$Parse.documentSha256){throw 'STEP03_SPECIAL_PARSED_DOCUMENT_CHANGED'}
}
function Read-Step03SpecialRuntime {
 if([IO.Path]::GetFullPath($RunDir).TrimEnd('\')-cne'__TOOL_ROOT__'){throw 'STEP03_SPECIAL_TOOL_ROOT_DIFFERS'}
 $config=Read-Step03SpecialFile 'special-config.json' '__CONFIG_SHA__'
 $sourceRoot=$config.value.mainRunDir
 $raws=[pscustomobject]@{productBound=(Read-Step03SpecialFile 'product-bound.json' '' $sourceRoot);launchIntent=(Read-Step03SpecialFile 'product-launch.intent.json' '' $sourceRoot);step01=(Read-Step03SpecialFile 'step01-materials.json' '' $sourceRoot);parse=(Read-Step03SpecialFile 'parse-proof.json' '' $sourceRoot)}
 [pscustomobject]@{config=$config.value;raws=$raws}
}
function Get-R16Scope {
 $runtime=Read-Step03SpecialRuntime;$raws=$runtime.raws;$seal=Read-Step03SpecialFile 'runtime-facts-seal.json' '__SEAL_SHA__';$live=Get-Step03SpecialLive $raws.productBound.value
 Assert-Step03SpecialFacts $runtime.config $raws.step01.value $raws.parse.value $raws.productBound.value $raws.launchIntent.value $seal.value $live $raws
 Assert-Step03SpecialDocument $raws.parse.value
 [pscustomobject]@{workspaceId=$raws.step01.value.workspace.workspaceId;caseLabel=$raws.step01.value.workspace.caseLabel;publishRoot=$raws.step01.value.workspace.publishRoot;materials=$raws.step01.value.materials;product=$raws.productBound.value}
}
