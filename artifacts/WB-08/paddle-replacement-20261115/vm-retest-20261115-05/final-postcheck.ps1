$ErrorActionPreference='Stop'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-05'
$root='C:\Users\Public\Documents\PaddleProductTest-20261115-05c716c9ce78'
$before=Get-Content -LiteralPath (Join-Path $mirror 'preflight.json') -Raw -Encoding UTF8|ConvertFrom-Json
$rows=@(foreach($item in $before.directories){
 $id=((& fsutil file queryfileid $item.path 2>&1)|Out-String).Trim()
 $sddl=(Get-Acl -LiteralPath $item.path).Sddl
 [ordered]@{path=$item.path;id=$id;sddl=$sddl;idMatch=($id -ceq $item.id);sddlMatch=($sddl -ceq $item.sddl)}
})
$proof=@(
 @{path='C:\Users\Public\Documents\WB08-Acceptance\paddle-vm-evidence-final-20261115.zip';sha='9b9b81ef38cce4abe88fe6958ae9cc4182e2d1e0a77f859259319ca5924ff3e8'},
 @{path='C:\Users\Public\Documents\PaddleProductTest-20261115-42e1e6eced0c\single\report.json';sha='4eff1eb15ae16b617c2b97b73299e7c1f7c684b5b1cad0fde5afc00849bc58e3'},
 @{path='C:\Users\Public\Documents\PaddleProductTest-20261115-42e1e6eced0c\single\workspaces\.mineru-diagnostics\03fbbc79-62f9-416f-8738-cf87a6697b9a\9dea4908-022a-42cc-b839-d43a612bf03f.jsonl';sha='b17f8cc3ce4157e12e996371dbdfab70ddb7c56aa81b505f89b7999c7a3f9800'},
 @{path='C:\PaddleManual-20261115\PaddleOCR-offline-probe-fix-20261115-cb497133abba.zip';sha='cb497133abbaaaf4b657c590fc43d8e0bcc7000e6e5f7fa5b53bdd2db165be23'}
)
$hashRows=@(foreach($entry in $proof){$actual=(Get-FileHash -LiteralPath $entry.path).Hash.ToLowerInvariant();@{path=$entry.path;expectedSha256=$entry.sha;actualSha256=$actual;match=($actual -ceq $entry.sha)}})
$single=Get-Content -LiteralPath (Join-Path $root 'single\report.json') -Raw -Encoding UTF8|ConvertFrom-Json
$six=Get-Content -LiteralPath (Join-Path $root 'six\report.json') -Raw -Encoding UTF8|ConvertFrom-Json
$sixProcess=Get-Content -LiteralPath (Join-Path $mirror 'six-process.json') -Raw -Encoding UTF8|ConvertFrom-Json
$remaining=@(Get-CimInstance Win32_Process|Where-Object {$_.ExecutablePath -like 'C:\PaddleCandidate-05\*'}|Select-Object ProcessId,ParentProcessId,Name,ExecutablePath)
$network=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState)
$oldPidRemaining=@(Get-CimInstance Win32_Process -Filter 'ProcessId=3984 OR ProcessId=7792'|Select-Object ProcessId,ParentProcessId,Name,ExecutablePath)
$pass=@($rows|Where-Object {-not $_.idMatch -or -not $_.sddlMatch}).Count -eq 0 -and @($hashRows|Where-Object {-not $_.match}).Count -eq 0 -and $single.status -ceq 'PASS' -and $six.status -ceq 'PASS' -and $sixProcess.exitCode -eq 0 -and $remaining.Count -eq 0 -and @($network|Where-Object Status -eq 'Up').Count -eq 0
@{utc=[DateTime]::UtcNow.ToString('o');pass=$pass;directories=$rows;preservedEvidence=$hashRows;singleStatus=$single.status;sixStatus=$six.status;singleReportSha256=(Get-FileHash -LiteralPath (Join-Path $root 'single\report.json')).Hash.ToLowerInvariant();sixReportSha256=(Get-FileHash -LiteralPath (Join-Path $root 'six\report.json')).Hash.ToLowerInvariant();sixExitCode=$sixProcess.exitCode;remaining=$remaining;oldPidRemaining=$oldPidRemaining;network=$network;singleElectronExactExitCode=$null;singleExitObservationLimitation='Original empty exit code preserved; worker exit0 and natural disappearance verified. No OCR repeat.';r4Attempt11StartedByTask=$false;scope='Exact frozen directory IDs/SDDL and four pinned files; no full old-case child-file audit'}|ConvertTo-Json -Depth 10|Set-Content -LiteralPath (Join-Path $mirror 'final-postcheck.json') -Encoding UTF8
if(-not $pass){throw 'POSTCHECK_FAILED'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($mirror,'C:\Users\Public\Documents\WB08-Acceptance\paddle-retest-evidence-05-final.zip')
