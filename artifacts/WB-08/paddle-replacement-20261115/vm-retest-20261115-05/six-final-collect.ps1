$ErrorActionPreference='Stop'
$phase='six'
$root='C:\Users\Public\Documents\PaddleProductTest-20261115-05c716c9ce78'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-05'
$report=Join-Path $root ($phase+'\report.json')
if(Test-Path -LiteralPath $report){
 $out=Join-Path $mirror ($phase+'-final-originals')
 if(-not(Test-Path -LiteralPath $out)){
  New-Item -ItemType Directory -Path $out|Out-Null
  Copy-Item -LiteralPath (Join-Path $root $phase) -Destination (Join-Path $out 'phase') -Recurse
  foreach($name in @('deployment.json','self-check.stdout.log','self-check.stderr.log',($phase+'.stdout.log'),($phase+'.stderr.log'))){Copy-Item -LiteralPath (Join-Path $root $name) -Destination (Join-Path $out $name)}
  Copy-Item -LiteralPath $report -Destination (Join-Path $mirror ($phase+'-final-report.json'))
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::CreateFromDirectory($out,(Join-Path $mirror ($phase+'-final-originals.zip')))
 }
}
$processes=@(Get-CimInstance Win32_Process|Where-Object {$_.ExecutablePath -like 'C:\PaddleCandidate-05\*'}|Select-Object ProcessId,ParentProcessId,Name,ExecutablePath,KernelModeTime,UserModeTime)
$stdout=Join-Path $root ($phase+'.stdout.log')
$stderr=Join-Path $root ($phase+'.stderr.log')
$tails=@(foreach($path in @($stdout,$stderr)){if(Test-Path -LiteralPath $path){@{path=$path;lastLines=@(Get-Content -LiteralPath $path -Tail 12|ForEach-Object {[string]$_})}}})
$diag=Join-Path $root ($phase+'\workspaces\.mineru-runtime.logs')
if(Test-Path -LiteralPath $diag){$tails+=@(Get-ChildItem -LiteralPath $diag -File -Filter '*.stderr.log'|ForEach-Object {@{path=$_.FullName;lastLines=@(Get-Content -LiteralPath $_.FullName -Tail 12|ForEach-Object {[string]$_})}})}
@{utc=[DateTime]::UtcNow.ToString('o');phase=$phase;reportPresent=(Test-Path -LiteralPath $report);processes=$processes;tails=$tails}|ConvertTo-Json -Depth 9|Set-Content -LiteralPath (Join-Path $mirror ($phase+'-final-observation.json')) -Encoding UTF8