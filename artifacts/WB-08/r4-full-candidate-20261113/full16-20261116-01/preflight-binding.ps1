param([switch]$LibraryOnly)
$ErrorActionPreference='Stop'

function Get-R16PreflightConfig {
 [ordered]@{
  run='full16-20261116-01';round=16
  mirror='C:\Users\Public\Documents\WB08-Acceptance\results\full16-20261116-01'
  install='C:\PaddleCandidate-05\CaseRedactor-Paddle'
  output='C:\Users\小李\Desktop\WB08虚拟机输出-R4-20261113-第16次'
  previous='C:\Users\Public\Documents\WB08-Acceptance\results\full15-20261116-01\preflight-binding.json'
  previousRun='full15-20261116-01';previousRound=15
  previousSha256='b241069e2e8d81a7a7ea19e04d67ea9b597498242707c4de1867532c8741da8b'
  previousAnnex='C:\Users\Public\Documents\WB08-Acceptance\tool-checks\r15-preflight-context-20261116\frozen-directories-annex.json'
  previousAnnexSha256='eaca71eac088ff3e27bf38a1efd25712b9a2339872b7bb76a0e4453258cc9296'
  previousOutputIdentity=@(
   @{path='C:\Users\小李\Desktop\WB08虚拟机输出-R4-20261113-第15次';id='文件 ID 为 0x0000000000000000000300000008b262';sddl='O:S-1-5-21-2495684262-3924623351-999977332-1001G:S-1-5-21-2495684262-3924623351-999977332-513D:(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;FA;;;S-1-5-21-2495684262-3924623351-999977332-1001)'},
   @{path='C:\Users\小李\Desktop\WB08虚拟机输出-R4-20261113-第15次\正例';id='文件 ID 为 0x0000000000000000000300000008b263';sddl='O:S-1-5-21-2495684262-3924623351-999977332-1001G:S-1-5-21-2495684262-3924623351-999977332-513D:(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;FA;;;S-1-5-21-2495684262-3924623351-999977332-1001)'},
   @{path='C:\Users\小李\Desktop\WB08虚拟机输出-R4-20261113-第15次\负例';id='文件 ID 为 0x0000000000000000000300000008b264';sddl='O:S-1-5-21-2495684262-3924623351-999977332-1001G:S-1-5-21-2495684262-3924623351-999977332-513D:(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;FA;;;S-1-5-21-2495684262-3924623351-999977332-1001)'}
  )
  packageSha256='05c716c9ce78286203c763a1576e9051943a933e33be238f71181ec74750c147'
  requiredAdditionalDirectories=@(
   'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\r15-preflight-context-20261116',
   'C:\Users\小李\Desktop\WB08虚拟机输出-R4-20261113-第15次\正例',
   'C:\Users\小李\Desktop\WB08虚拟机输出-R4-20261113-第15次\负例',
   'C:\Users\Public\Documents\WB08-Acceptance\results\full15-20261116-01',
   'C:\Users\小李\Desktop\WB08虚拟机输出-R4-20261113-第15次',
   'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\button-visibility-20261116-01',
   'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\button-visibility-20261116-01\closeout-20261116-01',
   'C:\Users\小李\Desktop\WB08-ButtonVisibility-20261116-01',
   'C:\Users\小李\Desktop\WB08-ButtonVisibility-20261116-01\positive',
   'C:\Users\小李\Desktop\WB08-ButtonVisibility-20261116-01\positive\02_Agent脱敏材料',
   'C:\Users\Public\Documents\WB08-Acceptance\results\full13-20261115-01',
   'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\step03-execution-20261116',
   'C:\Users\小李\Desktop\WB08虚拟机输出-R4-20261113-第13次',
   'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\step03-dependencies-20261115-01',
   'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\step03-dependencies-20261115-02'
  )
  pins=@(
   @{path='out/main/index.js';bytes=602329;sha256='00b4022e23954b75b903193712ae1a464df021fa91e83ff232c70b0355113e41'},
   @{path='out/native/MineruHost.exe';bytes=71680;sha256='9f6ffa03f1e4cdf4b82f0aba4bef3d6fd93ed37318c1c8fb830f572b627a122f'},
   @{path='out/native/SidecarHost.exe';bytes=83968;sha256='65edefb9ea8ba74405a407cc26e307e64bc394979960377d044f92adbad23b91'},
   @{path='out/preload/index.js';bytes=550506;sha256='288a9330e09efc254606b092f00240f8cc05a30de36f5b1855f3cdae5ae213a5'},
   @{path='package.json';bytes=183;sha256='0dd1b0328d3fc8d7d8d31251484de77bf0ba8c9de0802a2ddccf9be9b4d04f75'}
  )
 }
}

function Select-R16FrozenPaths([string[]]$Paths,[string]$Output) {
 $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
 $outputRoot=[IO.Path]::GetFullPath($Output).TrimEnd('\')
 foreach($path in (@($Paths)+@((Get-R16PreflightConfig).requiredAdditionalDirectories))){
  if([string]::IsNullOrWhiteSpace($path) -or $path -notmatch '^[a-zA-Z]:\\'){throw 'ABSOLUTE_FREEZE_PATH_REQUIRED'}
  $absolute=[IO.Path]::GetFullPath($path).TrimEnd('\')
  if($absolute -ieq $outputRoot -or $absolute.StartsWith($outputRoot+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'NEW_OUTPUT_IN_FREEZE_SET'}
  if($seen.Add($absolute)){$absolute}
 }
}

function Write-R16JsonNew([string]$Path,$Data) {
 $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($Data|ConvertTo-Json -Depth 18))
 $stream=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
}

function Read-R16FrozenDirectory([string]$Path) {
 if(-not (Test-Path -LiteralPath $Path -PathType Container)){throw ('FROZEN_DIRECTORY_MISSING '+$Path)}
 $item=Get-Item -LiteralPath $Path -Force
 $cursor=$item.FullName
 while($cursor){if([IO.File]::GetAttributes($cursor) -band [IO.FileAttributes]::ReparsePoint){throw ('PLAIN_FROZEN_DIRECTORY_REQUIRED '+$Path)};$cursor=[IO.Path]::GetDirectoryName($cursor)}
 $id=((& fsutil file queryfileid $item.FullName 2>&1)|Out-String).Trim()
 if($LASTEXITCODE -ne 0){throw ('DIRECTORY_ID_READ_FAILED '+$Path)}
 [ordered]@{path=$item.FullName;id=$id;sddl=(Get-Acl -LiteralPath $item.FullName).Sddl}
}

function New-R16PreflightReport($Facts) {
 $config=Get-R16PreflightConfig
 if($Facts.output -ine $config.output){throw 'R16_OUTPUT_BINDING_REQUIRED'}
 if($Facts.outputExists){throw 'NEW_OUTPUT_ROOT_REQUIRED'}
 if($Facts.receiptExists){throw 'PREFLIGHT_ALREADY_CAPTURED'}
 if($Facts.previous.run -cne $config.previousRun -or $Facts.previous.round -ne $config.previousRound -or $Facts.previous.status -cne 'PREFLIGHT_PASS_NO_PRODUCT_START' -or @($Facts.previous.frozenDirectories).Count -eq 0){throw 'R15_BASELINE_REQUIRED'}
 if(@($Facts.criticalPins).Count -ne $config.pins.Count){throw 'DEPLOYED_CANDIDATE_CHANGED PIN_COUNT'}
 foreach($pin in $config.pins){
  $actual=@($Facts.criticalPins|Where-Object path -CEQ $pin.path)
  if($actual.Count -ne 1 -or $actual[0].sha256 -cne $pin.sha256 -or $actual[0].bytes -ne $pin.bytes){throw ('DEPLOYED_CANDIDATE_CHANGED '+$pin.path)}
 }
 if(@($Facts.network).Count -eq 0){throw 'NETWORK_EVIDENCE_REQUIRED'}
 if(@($Facts.network|Where-Object Status -ne 'Disconnected').Count -ne 0){throw 'PHYSICAL_OFFLINE_REQUIRED'}
 if(@($Facts.candidateProcesses).Count -ne 0){throw 'PADDLE_PROCESS_ALREADY_RUNNING'}
 if(@($Facts.windows).Count -ne 0){throw 'PRODUCT_WINDOW_ALREADY_RUNNING'}
 if($Facts.previousSha256-cne$config.previousSha256){throw 'R15_BASELINE_SHA256_DIFFERS'}
 if($Facts.previousAnnexSha256-cne$config.previousAnnexSha256-or$Facts.previousAnnex.run-cne$config.previousRun-or$Facts.previousAnnex.kind-cne'EXTRA_FROZEN_DIRECTORIES_ANNEX'-or$Facts.previousAnnex.phase-cne'BEFORE_PRODUCT_START'-or$Facts.previousAnnex.productStarted-or$Facts.previousAnnex.businessCalls-ne0-or@($Facts.previousAnnex.frozenDirectories).Count-ne5){throw 'R15_ANNEX_BINDING_REQUIRED'}
 $priorBound=@($Facts.previous.frozenDirectories)+@($Facts.previousAnnex.frozenDirectories)+@($config.previousOutputIdentity)
 $expected=@(Select-R16FrozenPaths -Paths (@($priorBound.path)+@($Facts.expectedPaths)) -Output $Facts.output)
 $actualPaths=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
 foreach($directory in @($Facts.frozenDirectories)){
  if([string]::IsNullOrWhiteSpace($directory.path) -or !$actualPaths.Add($directory.path)){throw 'FROZEN_DIRECTORY_COVERAGE_DIFFERS'}
  if($directory.id -notmatch '0x[a-f0-9]{16,}'){throw ('DIRECTORY_ID_REQUIRED '+$directory.path)}
  if([string]::IsNullOrWhiteSpace($directory.sddl)){throw ('DIRECTORY_SDDL_REQUIRED '+$directory.path)}
 }
 if($actualPaths.Count -ne $expected.Count){throw 'FROZEN_DIRECTORY_COVERAGE_DIFFERS'}
 foreach($path in $expected){if(!$actualPaths.Contains($path)){throw ('FROZEN_DIRECTORY_COVERAGE_DIFFERS '+$path)}}
 foreach($prior in $priorBound){
  $current=@($Facts.frozenDirectories|Where-Object path -IEQ $prior.path)
  if($current.Count-ne1 -or $current[0].id-cne$prior.id){throw ('PRIOR_DIRECTORY_ID_CHANGED '+$prior.path)}
  if($current[0].sddl-cne$prior.sddl){throw ('PRIOR_DIRECTORY_SDDL_CHANGED '+$prior.path)}
 }
 [ordered]@{
  utc=[DateTime]::UtcNow.ToString('o');run=$config.run;round=$config.round;status='PREFLIGHT_PASS_NO_PRODUCT_START'
  packageSha256=$config.packageSha256;install=$config.install;output=$Facts.output;outputWasAbsent=$true
  criticalPins=@($Facts.criticalPins);frozenDirectories=@($Facts.frozenDirectories);frozenDirectoryCount=$actualPaths.Count
  freezeBaseline=[ordered]@{run=$Facts.previous.run;path=$config.previous;sha256=$Facts.previousSha256;priorCount=@($Facts.previous.frozenDirectories).Count;annexPath=$config.previousAnnex;annexSha256=$Facts.previousAnnexSha256;annexCount=@($Facts.previousAnnex.frozenDirectories).Count;previousOutputCount=$config.previousOutputIdentity.Count}
  requiredAdditionalDirectories=@($config.requiredAdditionalDirectories);discoveryCounts=$Facts.discoveryCounts;guestContext=$Facts.guestContext;priorDirectoryIdentityPreserved=$true
  network=@($Facts.network);networkDisconnected=$true;windows=@($Facts.windows);candidateProcesses=@($Facts.candidateProcesses)
  productStarted=$false;businessCalls=0;mutationsPerformed=@('CreateNew preflight-binding.json in this new run only')
  prerequisites='formal-prerequisites.md and business-remaining.md; latest explicit user R4 attempt16 authorization; stop at first error, no attempt17'
  limits=@('Directory IDs and SDDL cover the enumerated roots, not all descendant file data or complete ACL/job cleanup.','Host old evidence hashes are preserved and audited separately. No product or business action is performed.')
 }
}

if($LibraryOnly){return}
$config=Get-R16PreflightConfig
$receipt=Join-Path $config.mirror 'preflight-binding.json'
$desktop=[Environment]::GetFolderPath('DesktopDirectory')
$output=Join-Path $desktop 'WB08虚拟机输出-R4-20261113-第16次'
if($output -ine $config.output){throw 'R16_OUTPUT_BINDING_REQUIRED'}
if(Test-Path -LiteralPath $output){throw 'NEW_OUTPUT_ROOT_REQUIRED'}
if(Test-Path -LiteralPath $receipt){throw 'PREFLIGHT_ALREADY_CAPTURED'}
$previousBytes=[IO.File]::ReadAllBytes($config.previous)
$previousHasher=[Security.Cryptography.SHA256]::Create()
try{$previousSha256=([BitConverter]::ToString($previousHasher.ComputeHash($previousBytes))).Replace('-','').ToLowerInvariant()}finally{$previousHasher.Dispose()}
if($previousSha256-cne$config.previousSha256){throw 'R15_BASELINE_SHA256_DIFFERS'}
$previous=[Text.Encoding]::UTF8.GetString($previousBytes).TrimStart([char]0xfeff)|ConvertFrom-Json
$annexBytes=[IO.File]::ReadAllBytes($config.previousAnnex)
$annexHasher=[Security.Cryptography.SHA256]::Create()
try{$previousAnnexSha256=([BitConverter]::ToString($annexHasher.ComputeHash($annexBytes))).Replace('-','').ToLowerInvariant()}finally{$annexHasher.Dispose()}
if($previousAnnexSha256-cne$config.previousAnnexSha256){throw 'R15_ANNEX_SHA256_DIFFERS'}
$previousAnnex=[Text.Encoding]::UTF8.GetString($annexBytes).TrimStart([char]0xfeff)|ConvertFrom-Json
$desktopPaths=@(foreach($parent in Get-ChildItem -LiteralPath $desktop -Directory|Where-Object {$_.Name -like 'WB08虚拟机输出-R4-20261113*'}){
 $parent.FullName
 foreach($name in @('正例','负例')){
  $case=Join-Path $parent.FullName $name
  if(Test-Path -LiteralPath $case -PathType Container){$case;$publish=Join-Path $case '02_Agent脱敏材料';if(Test-Path -LiteralPath $publish -PathType Container){$publish}}
 }
})
$workspaces='C:\Users\小李\AppData\Local\CaseRedactor\workspaces'
$workspacePaths=@(if(Test-Path -LiteralPath $workspaces -PathType Container){Get-ChildItem -LiteralPath $workspaces -Directory|Where-Object {$_.Name -match '^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'}|Select-Object -ExpandProperty FullName})
$paths=@(Select-R16FrozenPaths -Paths (@($previous.frozenDirectories.path)+@($previousAnnex.frozenDirectories.path)+@($config.previousOutputIdentity.path)+$desktopPaths+$workspacePaths) -Output $output)
$directories=@(foreach($path in $paths){Read-R16FrozenDirectory $path})
$pins=@(foreach($pin in $config.pins){
 $path=Join-Path $config.install $pin.path
 [ordered]@{path=$pin.path;sha256=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant();bytes=(Get-Item -LiteralPath $path).Length}
})
$facts=[pscustomobject]@{
 output=$output;outputExists=(Test-Path -LiteralPath $output);receiptExists=(Test-Path -LiteralPath $receipt);previous=$previous;previousSha256=$previousSha256;previousAnnex=$previousAnnex;previousAnnexSha256=$previousAnnexSha256
 criticalPins=$pins;expectedPaths=$paths;frozenDirectories=$directories
 guestContext=[ordered]@{identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;session=(Get-Process -Id $PID).SessionId;desktop=$desktop;effectivePolicy=(Get-ExecutionPolicy).ToString();processPolicy=$env:PSExecutionPolicyPreference}
 discoveryCounts=[ordered]@{prior=@($previous.frozenDirectories).Count;priorAnnex=@($previousAnnex.frozenDirectories).Count;priorOutput=$config.previousOutputIdentity.Count;desktop=$desktopPaths.Count;workspaces=$workspacePaths.Count;mandatoryAdditional=$config.requiredAdditionalDirectories.Count;union=$paths.Count}
 network=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState)
 windows=@(Get-Process -Name electron -ErrorAction SilentlyContinue|Where-Object {$_.MainWindowTitle}|Select-Object Id,Path,MainWindowTitle,SessionId)
 candidateProcesses=@(Get-CimInstance Win32_Process|Where-Object {$_.ExecutablePath -like 'C:\PaddleCandidate-05\*' -or $_.Name -in @('electron.exe','法律文书脱敏助手.exe','CaseRedactor.exe','MineruHost.exe','SidecarHost.exe','PathBroker.exe')}|Select-Object ProcessId,ParentProcessId,Name,ExecutablePath)
}
$report=New-R16PreflightReport $facts
[void][IO.Directory]::CreateDirectory($config.mirror)
if(Test-Path -LiteralPath $output){throw 'NEW_OUTPUT_ROOT_REQUIRED'}
Write-R16JsonNew -Path $receipt -Data $report
[ordered]@{status=$report.status;run=$report.run;frozenDirectoryCount=$report.frozenDirectoryCount;discoveryCounts=$report.discoveryCounts;networkDisconnected=$report.networkDisconnected;productStarted=$false;businessCalls=0}|ConvertTo-Json -Depth 5
