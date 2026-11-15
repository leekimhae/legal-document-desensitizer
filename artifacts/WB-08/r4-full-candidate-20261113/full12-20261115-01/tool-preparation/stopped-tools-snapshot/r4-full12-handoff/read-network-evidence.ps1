# Read original files only. Does not dot-load or invoke any network tool.
$root=Join-Path $RunDir 'external-tools\工具\应用禁网'
$sources=@();$errors=@();$missing=@()
$paths=@((Join-Path $RunDir 'network-inspect.json'),(Join-Path $RunDir 'network-inspect.ps1'),(Join-Path $root 'set-target-app-network.ps1'),(Join-Path $root 'seven-programs.json'),(Join-Path $root 'kit-manifest.json'))
foreach($action in @('apply','restore')){foreach($extension in @('json','ps1')){$candidate=Join-Path $RunDir ('network-'+$action+'.'+$extension);if([IO.File]::Exists($candidate)){$paths+=@($candidate)}}}
$results=Join-Path $root 'results'
if(Test-Path -LiteralPath $results){foreach($dir in (Get-ChildItem -LiteralPath $results -Directory|Where-Object {$_.Name -match '^run-(Inspect|Apply|Restore)-'})){
 $path=Join-Path $dir.FullName 'report.json';if(Test-Path -LiteralPath $path){$paths+=@($path)}else{$missing+=@($path)}
}}
foreach($path in $paths){
 if(![IO.File]::Exists($path)){$missing+=@($path);continue}
 try{
  $bytes=[IO.File]::ReadAllBytes($path)
  $sources+=@([ordered]@{path=$path;bytes=$bytes.Length;sha256=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant();base64=[Convert]::ToBase64String($bytes)})
 }catch{$errors+=@([ordered]@{path=$path;error=$_.Exception.Message})}
}
$legacy='C:\WB08独立验收-R4-20261113\WB08终测-20261112\软件\法律文书脱敏助手-便携版'
$report=[ordered]@{utc=[datetime]::UtcNow.ToString('o');status='READ_ONLY_ORIGINAL_NETWORK_EVIDENCE';run='full12-20261115-01';networkAcceptance='NOT_EVALUATED_BY_READ';sourceFiles=$sources;missing=$missing;errors=$errors;toolRootExists=[IO.Directory]::Exists($root);resultsRootExists=[IO.Directory]::Exists($results);legacyInspectRoot=$legacy;legacyInspectRootExists=[IO.Directory]::Exists($legacy);networkToolInvoked=$false;firewallQueried=$false;firewallChanged=$false;limits=@('Inspect, Apply and Restore originals are read separately without rerunning any action. Configured rules do not prove actual traffic denial.','If tool rejected before assigning an output run directory, it creates no report.json. Preserve the original failed bridge result; this read does not infer a missing original error.')}
$target=Join-Path $RunDir ('network-originals-'+[datetime]::UtcNow.ToString('yyyyMMddTHHmmssfffffffZ')+'.json')
$raw=[Text.UTF8Encoding]::new($false).GetBytes(($report|ConvertTo-Json -Depth 20))
$stream=[IO.File]::Open($target,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
try{$stream.Write($raw,0,$raw.Length);$stream.Flush($true)}finally{$stream.Dispose()}
[ordered]@{path=$target;sources=$sources.Count;missing=$missing;errors=$errors;legacyInspectRootExists=$report.legacyInspectRootExists;resultsRootExists=$report.resultsRootExists;networkToolInvoked=$false}
