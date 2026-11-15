$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$root='C:\Users\Public\Documents\WB08-Acceptance\tool-checks\step03-dependencies-20261115-02'
$manifestFile=Join-Path $root 'manifest.json'
function Sha([byte[]]$b){$h=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($h.ComputeHash($b))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}}
$reports=@();$problem=$null
try{
 $bytes=[IO.File]::ReadAllBytes($manifestFile)
 if((Sha $bytes) -cne '71e8ce2af32f85bd5e88e2ffda93e99aceaccc45a5a034502416d3177f38d85d'){throw 'MANIFEST_SHA256_DIFFERS'}
 $manifest=[Text.Encoding]::UTF8.GetString($bytes)|ConvertFrom-Json
 $checker=Join-Path $root 'verify-dependencies.ps1'
 $pin=@($manifest.files|Where-Object name -ceq 'verify-dependencies.ps1')
 if($pin.Count -ne 1 -or (Sha ([IO.File]::ReadAllBytes($checker))) -cne $pin[0].sha256){throw 'CHECKER_SHA256_DIFFERS'}
 & ([scriptblock]::Create([IO.File]::ReadAllText($checker))) -ToolRoot $root -ManifestPath $manifestFile | ForEach-Object {$reports+=@($_)}
}catch{$problem=$_.Exception.Message}
$network=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState)
$products=@(Get-CimInstance Win32_Process|Where-Object {$_.ExecutablePath -like 'C:\PaddleCandidate-05\*'}|Select-Object ProcessId,ParentProcessId,Name,ExecutablePath)
$round13Runs=@(Get-ChildItem -LiteralPath 'C:\Users\Public\Documents\WB08-Acceptance\results' -Directory|Where-Object {$_.Name -like 'full13-*'}|ForEach-Object {$_.FullName})
$round13Outputs=@(Get-ChildItem -LiteralPath 'C:\Users\小李\Desktop' -Directory|Where-Object {$_.Name -like '*第13次*'}|ForEach-Object {$_.FullName})
$result=[ordered]@{utc=[datetime]::UtcNow.ToString('o');toolRoot=$root;manifestSha256='71e8ce2af32f85bd5e88e2ffda93e99aceaccc45a5a034502416d3177f38d85d';status=$(if(!$problem -and $reports.Count -eq 1 -and $reports[0].status -ceq 'DEPENDENCIES_PASS'){'DEPENDENCIES_PASS'}else{'DEPENDENCIES_FAIL'});checks=$reports;error=$problem;network=$network;candidateProcesses=$products;round13RunDirectories=$round13Runs;round13OutputDirectories=$round13Outputs;loadedBusinessScripts=0;businessStarted=$false;productStarted=$false;round13Started=$false}
$b=[Text.UTF8Encoding]::new($false).GetBytes(($result|ConvertTo-Json -Depth 15))
$stream=[IO.File]::Open((Join-Path $root 'remote-dependency-check.json'),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
try{$stream.Write($b,0,$b.Length);$stream.Flush($true)}finally{$stream.Dispose()}