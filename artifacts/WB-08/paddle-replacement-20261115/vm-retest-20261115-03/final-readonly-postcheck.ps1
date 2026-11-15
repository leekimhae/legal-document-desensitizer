$ErrorActionPreference='Stop'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-retest-20261115-03'
try {
$baseline=Get-Content -LiteralPath (Join-Path $mirror 'old-directories-before-03.json') -Raw -Encoding UTF8|ConvertFrom-Json
$rows=@(foreach($before in $baseline.directories){$id=((& fsutil file queryfileid $before.path 2>&1)|Out-String).Trim();$sddl=(Get-Acl -LiteralPath $before.path).Sddl;[ordered]@{path=$before.path;id=$id;sddl=$sddl;idMatch=($id -ceq $before.id);sddlMatch=($sddl -ceq $before.sddl)}})
[ordered]@{utc=[DateTime]::UtcNow.ToString('o');pass=(@($rows|Where-Object {$_.idMatch -ne $true -or $_.sddlMatch -ne $true}).Count -eq 0);directories=$rows;scope='exact directory IDs and SDDL only'}|ConvertTo-Json -Depth 6|Set-Content -LiteralPath (Join-Path $mirror 'old-directories-after-03.json') -Encoding UTF8
[ordered]@{utc=[DateTime]::UtcNow.ToString('o');remaining=@(Get-CimInstance Win32_Process|Where-Object {$_.ExecutablePath -like 'C:\PaddleCandidate-03\*'}|Select-Object ProcessId,ParentProcessId,Name,ExecutablePath);network=@(Get-NetAdapter|Select-Object Name,Status,MediaConnectionState);sixStarted=(Test-Path -LiteralPath 'C:\Users\Public\Documents\PaddleProductTest-20261115-cb497133abba\six');r4Attempt11Started=$false;scope='no R4 driver invoked by this task'}|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $mirror 'final-postcheck.json') -Encoding UTF8
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($mirror,'C:\Users\Public\Documents\WB08-Acceptance\paddle-retest-evidence-03-final.zip')
}catch{[ordered]@{error=$_.Exception.Message;detail=($_|Out-String)}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $mirror 'postcheck-error.json') -Encoding UTF8;exit 1}