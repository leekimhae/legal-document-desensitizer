$ErrorActionPreference='Stop'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\full12-20261115-01'
$install='C:\PaddleCandidate-05\CaseRedactor-Paddle'
$output=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'WB08虚拟机输出-R4-20261113-第12次'
if(Test-Path -LiteralPath $output){throw 'NEW_OUTPUT_ROOT_REQUIRED'}
if(Test-Path -LiteralPath (Join-Path $mirror 'preflight-binding.json')){throw 'PREFLIGHT_ALREADY_CAPTURED'}
$pins=@(
 @{path='out/main/index.js';sha='00b4022e23954b75b903193712ae1a464df021fa91e83ff232c70b0355113e41'},
 @{path='out/native/MineruHost.exe';sha='9f6ffa03f1e4cdf4b82f0aba4bef3d6fd93ed37318c1c8fb830f572b627a122f'},
 @{path='out/native/SidecarHost.exe';sha='65edefb9ea8ba74405a407cc26e307e64bc394979960377d044f92adbad23b91'},
 @{path='out/preload/index.js';sha='288a9330e09efc254606b092f00240f8cc05a30de36f5b1855f3cdae5ae213a5'},
 @{path='package.json';sha='0dd1b0328d3fc8d7d8d31251484de77bf0ba8c9de0802a2ddccf9be9b4d04f75'}
)
$measured=@(foreach($pin in $pins){$path=Join-Path $install $pin.path;$hash=(Get-FileHash -LiteralPath $path).Hash.ToLowerInvariant();if($hash -cne $pin.sha){throw ('DEPLOYED_CANDIDATE_CHANGED '+$pin.path)};@{path=$pin.path;sha256=$hash;bytes=(Get-Item -LiteralPath $path).Length}})
$prior=Get-Content -LiteralPath 'C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-05\final-postcheck.json' -Raw -Encoding UTF8|ConvertFrom-Json
$paths=@($prior.directories.path)+@('C:\Users\Public\Documents\WB08-Acceptance\results\full11-20261115-01')
$desktop=[Environment]::GetFolderPath('DesktopDirectory')
foreach($parent in Get-ChildItem -LiteralPath $desktop -Directory|Where-Object {$_.Name -like 'WB08虚拟机输出-R4-20261113*'}){
 $paths+=$parent.FullName
 foreach($name in @('正例','负例')){$case=Join-Path $parent.FullName $name;if(Test-Path -LiteralPath $case){$paths+=$case;$publish=Join-Path $case '02_Agent脱敏材料';if(Test-Path -LiteralPath $publish){$paths+=$publish}}}
}
$workspaces=Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces'
if(Test-Path -LiteralPath $workspaces){$paths+=@(Get-ChildItem -LiteralPath $workspaces -Directory|Where-Object {$_.Name -match '^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'}|Select-Object -ExpandProperty FullName)}
$directories=@(foreach($path in $paths|Select-Object -Unique){@{path=$path;id=((& fsutil file queryfileid $path 2>&1)|Out-String).Trim();sddl=(Get-Acl -LiteralPath $path).Sddl}})
$network=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState)
if(@($network|Where-Object Status -eq 'Up').Count -ne 0){throw 'PHYSICAL_OFFLINE_REQUIRED'}
$windows=@(Get-Process -Name electron -ErrorAction SilentlyContinue|Where-Object {$_.MainWindowTitle}|Select-Object Id,Path,MainWindowTitle,SessionId)
$running=@(Get-CimInstance Win32_Process|Where-Object {$_.ExecutablePath -like 'C:\PaddleCandidate-05\*'}|Select-Object ProcessId,ParentProcessId,Name,ExecutablePath)
if($running.Count -ne 0){throw 'PADDLE_PROCESS_ALREADY_RUNNING'}
New-Item -ItemType Directory -Path $mirror -Force|Out-Null
@{utc=[DateTime]::UtcNow.ToString('o');run='full12-20261115-01';round=12;status='PREFLIGHT_PASS_NO_PRODUCT_START';packageSha256='05c716c9ce78286203c763a1576e9051943a933e33be238f71181ec74750c147';install=$install;output=$output;outputWasAbsent=$true;criticalPins=$measured;frozenDirectories=$directories;network=$network;windows=$windows;candidateProcesses=$running;productStarted=$false;businessCalls=0;prerequisites='formal-prerequisites.md and business-remaining.md; latest explicit user R4 attempt11 authorization'}|ConvertTo-Json -Depth 9|Set-Content -LiteralPath (Join-Path $mirror 'preflight-binding.json') -Encoding UTF8
