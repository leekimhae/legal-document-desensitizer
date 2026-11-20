$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$SpecialConfig=[IO.File]::ReadAllText((Join-Path $RunDir 'special-config.json'),[Text.Encoding]::UTF8)|ConvertFrom-Json
if($SpecialConfig.kind-cne'WB08_STEP03_CHAIN_SPECIAL'-or$SpecialConfig.run-cne'r18-step03-single-20261120-06'-or$SpecialConfig.expectedMaterialCount-ne1-or$SpecialConfig.fullR4Allowed-ne$false-or$SpecialConfig.ocrAllowed-ne$false){throw 'SPECIAL_SCOPE_CONFIGURATION_DIFFERS'}
$Bundle=$SpecialConfig.bundle
if([IO.Path]::GetFullPath($RunDir).TrimEnd('\')-cne$SpecialConfig.guestRunDir-or$Install-cne$SpecialConfig.install-or$Bundle-cne$SpecialConfig.bundle){throw 'SPECIAL_ROOTS_DIFFER'}
if([Security.Principal.WindowsIdentity]::GetCurrent().Name-cne$SpecialConfig.expectedIdentity-or(Get-Process -Id $PID).SessionId-ne1-or([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'SPECIAL_ORDINARY_SESSION_REQUIRED'}
if($SpecialConfig.outputRoot-cne(Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'WB08-R18-Step03Single-20261120-06')-or$SpecialConfig.publishRoot-cne(Join-Path $SpecialConfig.outputRoot 'positive\02_Agent脱敏材料')-or$SpecialConfig.caseLabel-cne'WB08-R18-Step03Single-20261120-06'){throw 'SPECIAL_NEW_ENGLISH_OUTPUT_REQUIRED'}
$digests=[ordered]@{};foreach($pin in $SpecialConfig.installPins){$digests[$pin.path]=$pin.sha256};$R12Config=[pscustomobject]@{digests=[pscustomobject]$digests}
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'basic-controls.ps1'),[Text.Encoding]::UTF8)))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'basic-native-path.ps1'),[Text.Encoding]::UTF8)))
function Assert-SpecialBoundProduct($Facts,$Binding){
 if($Facts.mainPid-ne$Binding.mainPid-or$Facts.exe-ine$Binding.exe-or$Facts.session-ne1-or[Math]::Abs(([DateTime]::Parse($Facts.startedUtc).ToUniversalTime()-[DateTime]::Parse($Binding.startedUtc).ToUniversalTime()).TotalMilliseconds)-gt1){throw 'SPECIAL_PRODUCT_PID_START_BINDING_DIFFERS'}
}
function Get-SpecialCandidateProcesses{@(Get-CimInstance Win32_Process|Where-Object{$_.ExecutablePath-like'C:\PaddleCandidate-07\*'-or$_.Name-in@('electron.exe','法律文书脱敏助手.exe','MineruHost.exe','SidecarHost.exe','PathBroker.exe')}|Select-Object ProcessId,ParentProcessId,Name,ExecutablePath)}
