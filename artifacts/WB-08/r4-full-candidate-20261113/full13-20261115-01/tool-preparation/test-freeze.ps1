$ErrorActionPreference='Stop'
$artifact=Join-Path (Get-Location) 'artifacts/WB-08/r4-full-candidate-20261113/full13-20261115-01/tool-preparation'
$RunDir=Join-Path ([IO.Path]::GetTempPath()) ('r13-freeze-'+[guid]::NewGuid().ToString('N'));[void][IO.Directory]::CreateDirectory($RunDir)
$Install='C:\PaddleCandidate-05\CaseRedactor-Paddle'
$paths=@(1..57|ForEach-Object {$p=Join-Path $RunDir ('old-'+$_);[void][IO.Directory]::CreateDirectory($p);@{path=$p;id='fsutil-format-must-not-be-reused'}})
[IO.File]::WriteAllText((Join-Path $RunDir 'preflight-binding.json'),(@{run='full13-20261115-01';round=13;status='PREFLIGHT_PASS_NO_PRODUCT_START';install=$Install;frozenDirectories=$paths}|ConvertTo-Json -Depth 6),[Text.UTF8Encoding]::new($false))
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path (Get-Location) '.task-work/r4-full13/directory-identity.ps1'))))
# Only isolate enumeration from the host desktop; exercise the real merge/native-ID/ACL code.
function Get-R13EnumeratedDirectories { @() }
$rows=@(Get-R13FrozenDirectories)
if($rows.Count -ne 57){throw 'PREFLIGHT_57_PATHS_NOT_INHERITED'}
foreach($row in $rows){if(!$row.inheritedFromPreflight -or $row.id -cnotmatch '^[a-f0-9]{8}:[a-f0-9]{16}$' -or $row.id -cne [R13DirectoryId]::Read($row.path) -or !$row.sddl){throw 'NATIVE_DIRECTORY_ID_OR_ACL_NOT_REREAD'}}
$report=@{status='PASS';preflightDirectories=57;inherited=57;actualNativeIdReads=$true;actualAclReads=$true;productStarted=$false;businessCalls=0;temporaryEvidence=$RunDir}
[IO.File]::WriteAllText((Join-Path $artifact 'preflight-freeze-test.json'),($report|ConvertTo-Json -Depth 6),[Text.UTF8Encoding]::new($false));$report|ConvertTo-Json
