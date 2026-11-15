$ErrorActionPreference='Stop'
$artifact=Join-Path (Get-Location) 'artifacts/WB-08/r4-full-candidate-20261113/full13-20261115-01/tool-preparation'
$script=[IO.File]::ReadAllText((Join-Path (Get-Location) '.task-work/r4-full13/extract-and-verify-step03.ps1'))
$archive=Join-Path $artifact 'R13-step03-tools-01.zip';$inventory=Join-Path $artifact 'existing-preparation-inventory.json'
function Hash([string]$p){(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()}
$manifest=Join-Path $artifact 'step03-transfer/manifest.json'
function New-Fixture {
 $p=Join-Path ([IO.Path]::GetTempPath()) ('r13-prepared-test-'+[guid]::NewGuid().ToString('N'));[void][IO.Directory]::CreateDirectory($p)
 foreach($f in (Get-ChildItem -LiteralPath (Join-Path $artifact 'existing-fixture-bytes') -File)){[IO.File]::Copy($f.FullName,(Join-Path $p $f.Name),$false)}
 [void][IO.Directory]::CreateDirectory((Join-Path $p 'dumps'));$p
}
function Run-Fixture([string]$p){
 # Only the fixed destination and process inventory are isolated. All production
 # preparation validation, SHA, CreateNew extraction and checker code is real.
 $isolated=$script.Replace("`$target='C:\Users\Public\Documents\WB08-Acceptance\results\full13-20261115-01'","`$target='"+$p.Replace("'","''")+"'")
 if($isolated -ceq $script){throw 'TEST_DESTINATION_NOT_ISOLATED'}
 function Get-CimInstance { @() }
 & ([scriptblock]::Create($isolated)) -ArchivePath $archive -ArchiveSha256 (Hash $archive) -ManifestSha256 (Hash $manifest) -ExistingInventoryPath $inventory -ExistingInventorySha256 (Hash $inventory)
}
$good=New-Fixture;$before=@{};foreach($f in (Get-ChildItem -LiteralPath $good -File)){$before[$f.Name]=Hash $f.FullName}
$result=Run-Fixture $good|ConvertFrom-Json
if($result.status -cne 'REMOTE_21_DEPENDENCIES_PASS' -or $result.existingPreparationFilesVerified -ne 35 -or @($result.alreadyIdentical21Members).Count -ne 4 -or $result.loadedBusinessScripts -ne 0){throw 'VALID_HELPER_PREPARATION_REJECTED'}
foreach($name in $before.Keys){if((Hash (Join-Path $good $name)) -cne $before[$name]){throw 'EXISTING_PREPARATION_WAS_OVERWRITTEN'}}
$checks=@('35 actual prepared bytes accepted; 4 shared21 helpers skipped identically; no overwrite')
foreach($leaf in @('product-launch.intent.json','step01-materials.json','create-intent.json','step03-recognition.intent.json','arbitrary.ps1')){
 $bad=New-Fixture;[IO.File]::WriteAllText((Join-Path $bad $leaf),'{}');$message=$null
 try{Run-Fixture $bad|Out-Null}catch{$message=$_.Exception.Message}
 if(!$message -or $message -notlike '*R13_RUN_NOT_VERIFIED_PREPARATION_ONLY*' -or [IO.File]::Exists((Join-Path $bad 'manifest.json'))){throw ('UNTRUSTED_OR_BUSINESS_FILE_NOT_BLOCKED '+$leaf)}
 $checks+=@('reject-before-extraction '+$leaf)
}
$bad=New-Fixture;[IO.File]::AppendAllText((Join-Path $bad 'controls.ps1'),'#changed');$message=$null
try{Run-Fixture $bad|Out-Null}catch{$message=$_.Exception.Message}
if(!$message -or $message -notlike '*R13_EXISTING_PREPARATION_BYTES_DIFFERS controls.ps1*' -or [IO.File]::Exists((Join-Path $bad 'manifest.json'))){throw 'MUTATED_HELPER_NOT_BLOCKED'}
$checks+=@('reject-before-extraction mutated controls.ps1')
$report=@{status='PASS';checks=$checks;tests=$checks.Count;loadedBusinessScripts=0;productStarted=$false;businessStarted=$false;goodFixture=$good}
[IO.File]::WriteAllText((Join-Path $artifact 'existing-preparation-tests.json'),($report|ConvertTo-Json -Depth 8),[Text.UTF8Encoding]::new($false));$report|ConvertTo-Json -Depth 8
