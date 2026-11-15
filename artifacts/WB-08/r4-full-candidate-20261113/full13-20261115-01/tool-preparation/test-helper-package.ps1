$ErrorActionPreference='Stop'
$artifact=Join-Path (Get-Location) 'artifacts/WB-08/r4-full-candidate-20261113/full13-20261115-01/tool-preparation'
$RunDir=Join-Path ([IO.Path]::GetTempPath()) ('r13-helpers-'+[guid]::NewGuid().ToString('N'));[void][IO.Directory]::CreateDirectory($RunDir)
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $artifact 'R13-step03-tools-01.zip'),$RunDir)
foreach($name in @('helper-libs.zip','helper-libs-expected.json')){[IO.File]::Copy((Join-Path (Join-Path $artifact 'helper-package-02') $name),(Join-Path $RunDir $name),$false)}
$result=& ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path (Get-Location) '.task-work/r4-full13/stage-helper-libs.ps1'))))
if($result.status -cne 'STAGED' -or $result.businessCalls -ne 0 -or $result.members.Count -ne 27){throw 'HELPER_EXTRACTION_FAILED'}
$overlap=@($result.members|Where-Object alreadyIdentical)
if($overlap.Count -ne 4){throw 'EXPECTED_EXACT_FOUR_PINNED_HELPER_OVERLAPS'}
$checker=Join-Path $RunDir 'verify-dependencies.ps1';$checks=@(& ([scriptblock]::Create([IO.File]::ReadAllText($checker))) -ToolRoot $RunDir -ManifestPath (Join-Path $RunDir 'manifest.json'))
if($checks.Count -ne 1 -or $checks[0].status -cne 'DEPENDENCIES_PASS' -or $checks[0].filesChecked -ne 21 -or $checks[0].loadedToolScripts -ne 0){throw 'HELPER_PACKAGE_DAMAGED_21_GATE'}
$report=@{status='PASS';helperMembers=27;existingExact21Helpers=$overlap.Count;afterExtraction21Gate='DEPENDENCIES_PASS';loadedBusinessScripts=0;businessStarted=$false;productStarted=$false;temporaryEvidence=$RunDir}
[IO.File]::WriteAllText((Join-Path $artifact 'helper-package-test.json'),($report|ConvertTo-Json -Depth 6),[Text.UTF8Encoding]::new($false));$report|ConvertTo-Json
