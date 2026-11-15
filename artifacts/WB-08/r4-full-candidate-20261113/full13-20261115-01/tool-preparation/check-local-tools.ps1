$ErrorActionPreference='Stop'
$root=Get-Location
$artifact=Join-Path $root 'artifacts/WB-08/r4-full-candidate-20261113/full13-20261115-01/tool-preparation'
$roots=@('r4-full13','r4-full13-review','r4-full13-preview','r4-full13-handoff','r13-control')
$rows=@();$errors=@()
foreach($name in $roots){foreach($file in (Get-ChildItem -LiteralPath (Join-Path (Join-Path $root '.task-work') $name) -File -Filter '*.ps1')){
 $tokens=$null;$problems=$null;$null=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($file.FullName),[ref]$tokens,[ref]$problems)
 $rows+=@{path=$file.FullName;sha256=(Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant();errors=@($problems|ForEach-Object {$_.Message})}
 $errors+=@($problems|ForEach-Object {$file.Name+':'+$_.Message})
}}
$report=@{files=$rows.Count;parseErrors=$errors;rows=$rows;loadedBusinessScripts=0;businessStarted=$false;productStarted=$false}
[IO.File]::WriteAllText((Join-Path $artifact 'ps-parse-r13.json'),($report|ConvertTo-Json -Depth 8),[Text.UTF8Encoding]::new($false))
if($errors.Count){throw ($errors -join ';')}
# The checker parses bytes as data. It never loads the checked UI/business files.
$temp=Join-Path ([IO.Path]::GetTempPath()) ('r13-tools-check-'+[guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($temp)
$transfer=Join-Path $artifact 'step03-transfer'
foreach($file in (Get-ChildItem -LiteralPath $transfer -File)){[IO.File]::Copy($file.FullName,(Join-Path $temp $file.Name),$false)}
$checker=Join-Path $temp 'verify-dependencies.ps1'
$pass=@(& ([scriptblock]::Create([IO.File]::ReadAllText($checker))) -ToolRoot $temp -ManifestPath (Join-Path $temp 'manifest.json'))
if($pass.Count -ne 1 -or $pass[0].status -cne 'DEPENDENCIES_PASS' -or $pass[0].filesChecked -ne 21 -or $pass[0].loadedToolScripts -ne 0){throw 'LOCAL_21_CHECK_FAILED'}
# Make a separate incomplete fixture; preserve every byte in the complete one.
$incomplete=Join-Path ([IO.Path]::GetTempPath()) ('r13-tools-incomplete-'+[guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($incomplete)
foreach($file in (Get-ChildItem -LiteralPath $transfer -File)){if($file.Name -cne 'round-bindings.ps1'){[IO.File]::Copy($file.FullName,(Join-Path $incomplete $file.Name),$false)}}
$RunDir=$incomplete
$failure=$null
try{& ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $incomplete 'read-view.ps1'))))}catch{$failure=$_.Exception.Message}
if(!$failure -or $failure -notmatch 'round-bindings.ps1'){throw 'MISSING_HELPER_NOT_BLOCKED_BEFORE_ENTRY'}
$report=@{status='LOCAL_DEPENDENCY_GATE_PASS';passed=$pass;missingHelperBlocked=$true;failure=$failure;temporaryEvidence=$temp;loadedBusinessScripts=0;productStarted=$false;businessStarted=$false}
[IO.File]::WriteAllText((Join-Path $artifact 'local-dependency-check.json'),($report|ConvertTo-Json -Depth 12),[Text.UTF8Encoding]::new($false))
@{syntaxFiles=$rows.Count;syntaxErrors=0;dependencyFiles=21;missingHelperBlocked=$true;loadedBusinessScripts=0}|ConvertTo-Json
