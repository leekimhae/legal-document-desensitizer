try {
$ErrorActionPreference='Stop'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-03'
$root='C:\Users\Public\Documents\PaddleProductTest-20261115-cb497133abba'
$phase=Join-Path $root 'single';$out=Join-Path $mirror 'single-originals';[IO.Directory]::CreateDirectory($out)|Out-Null
foreach($name in @('report.json','started.json')){Copy-Item -LiteralPath (Join-Path $phase $name) -Destination (Join-Path $out $name)}
$r=Get-Content -LiteralPath (Join-Path $phase 'report.json') -Raw -Encoding UTF8|ConvertFrom-Json
foreach($name in @('single.stdout.log','single.stderr.log','deployment.json','self-check.stdout.log','self-check.stderr.log')){Copy-Item -LiteralPath (Join-Path $root $name) -Destination (Join-Path $out $name)}
$routeId=$r.batch.items[0].route.routeJobId
$route=Join-Path $phase ('workspaces\'+$r.workspace.workspaceId+'\02_解析中间产物\'+$routeId+'\route.json');Copy-Item -LiteralPath $route -Destination (Join-Path $out 'route.json')
$routeData=Get-Content -LiteralPath $route -Raw -Encoding UTF8|ConvertFrom-Json;$job=(@($routeData.attempts|Where-Object engineVersion -eq 'paddleocr-3.7.0')|Select-Object -First 1).jobId;if(-not $job){throw 'PADDLE_JOB_ID_MISSING'}
Copy-Item -LiteralPath (Join-Path $phase ('workspaces\.mineru-diagnostics\'+$r.workspace.workspaceId+'\'+$job+'.jsonl')) -Destination (Join-Path $out 'native.jsonl')
foreach($suffix in @('stdout.log','stderr.log')){Copy-Item -LiteralPath (Join-Path $phase ('workspaces\.mineru-runtime.logs\'+$job+'.'+$suffix)) -Destination (Join-Path $out ('native.'+$suffix))}
$task=Get-ScheduledTask -TaskName 'WB08-Paddle-Single-cb497133abba';$info=$task|Get-ScheduledTaskInfo
[ordered]@{utc=[DateTime]::UtcNow.ToString('o');status=$r.status;completed=$r.completed;taskState=[string]$task.State;taskResult=$info.LastTaskResult;remaining=@(Get-CimInstance Win32_Process|Where-Object {$_.ExecutablePath -like 'C:\PaddleCandidate-03\*'}|Select-Object ProcessId,ParentProcessId,Name,ExecutablePath);sixStarted=(Test-Path -LiteralPath (Join-Path $root 'six'));network=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState)}|ConvertTo-Json -Depth 6|Set-Content -LiteralPath (Join-Path $mirror 'single-terminal-observation.json') -Encoding UTF8
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($out,(Join-Path $mirror 'single-originals.zip'))
} catch { [ordered]@{error=$_.Exception.Message;detail=($_|Out-String);stack=$_.ScriptStackTrace}|ConvertTo-Json -Depth 3|Set-Content -LiteralPath 'C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-03\collection-error.json' -Encoding UTF8; exit 1 }