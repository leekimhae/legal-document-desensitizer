$ErrorActionPreference='Stop'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-replacement-20261115'
$root='C:\Users\Public\Documents\PaddleProductTest-20261115-42e1e6eced0c'
$install='C:\PaddleCandidate-02\CaseRedactor-Paddle'
$logRoot=Join-Path $root 'single\workspaces\.mineru-runtime.logs'
foreach($suffix in @('stdout.log','stderr.log')){$file=Join-Path $logRoot ('9dea4908-022a-42cc-b839-d43a612bf03f.'+$suffix);if(Test-Path -LiteralPath $file){Copy-Item -LiteralPath $file -Destination (Join-Path $mirror ('single-native.'+$suffix))}}
$before=Get-Content -LiteralPath (Join-Path $mirror 'old-directories-before.json') -Raw -Encoding UTF8|ConvertFrom-Json
$rows=@(foreach($old in $before.directories){$id=((& fsutil file queryfileid $old.path 2>&1)|Out-String).Trim();$sddl=(Get-Acl -LiteralPath $old.path).Sddl;[ordered]@{path=$old.path;id=$id;sddl=$sddl;idMatch=($id -ceq $old.id);sddlMatch=($sddl -ceq $old.sddl)}})
[ordered]@{utc=[DateTime]::UtcNow.ToString('o');scope='same exact old directory IDs/SDDL; descendant bytes not asserted';pass=(@($rows|Where-Object {$_.idMatch -ne $true -or $_.sddlMatch -ne $true}).Count -eq 0);directories=$rows}|ConvertTo-Json -Depth 7|Set-Content -LiteralPath (Join-Path $mirror 'old-directories-after.json') -Encoding UTF8
[ordered]@{utc=[DateTime]::UtcNow.ToString('o');scope='read-only; no process termination performed';remaining=@(Get-CimInstance Win32_Process|Where-Object {$_.ExecutablePath -like ($install+'\*')}|Select-Object Name,ProcessId,ParentProcessId,ExecutablePath,CommandLine);sixStarted=(Test-Path -LiteralPath (Join-Path $root 'six'));network=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState);task=(@(Get-ScheduledTask -TaskName 'WB08-Paddle-Single-42e1e6eced0c'|ForEach-Object {[ordered]@{state=[string]$_.State;result=($_|Get-ScheduledTaskInfo).LastTaskResult}}))}|ConvertTo-Json -Depth 6|Set-Content -LiteralPath (Join-Path $mirror 'final-postcheck.json') -Encoding UTF8
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($mirror,'C:\Users\Public\Documents\WB08-Acceptance\paddle-vm-evidence-final-20261115.zip')