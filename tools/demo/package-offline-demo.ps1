param()
$ErrorActionPreference = 'Stop'
$demoRepoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$demoDeliveryRoot = Join-Path $demoRepoRoot 'releases/offline-demo'
$demoFolderName = '法律文书脱敏助手-离线演示'
$demoContentRoot = Join-Path $demoDeliveryRoot $demoFolderName
$demoFiles = @('双击打开演示.html', '使用说明.txt', '第三方许可.txt', 'manifest.json')
$demoActualFiles = @(Get-ChildItem -LiteralPath $demoContentRoot -Force)
if ($demoActualFiles.Count -ne $demoFiles.Count) { throw 'Unexpected delivery file count.' }
foreach ($demoFile in $demoActualFiles) {
    if ($demoFile.PSIsContainer -or $demoFile.Name -notin $demoFiles -or
        ($demoFile.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Unexpected delivery entry.'
    }
}
$demoManifest = Get-Content -LiteralPath (Join-Path $demoContentRoot 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ($demoManifest.files.Count -ne 3) { throw 'Invalid delivery manifest.' }
foreach ($demoRecord in $demoManifest.files) {
    if ($demoRecord.name -notin $demoFiles -or $demoRecord.name -eq 'manifest.json') { throw 'Invalid manifest path.' }
    $demoFilePath = Join-Path $demoContentRoot $demoRecord.name
    if ((Get-FileHash -LiteralPath $demoFilePath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $demoRecord.sha256 -or
        (Get-Item -LiteralPath $demoFilePath).Length -ne $demoRecord.bytes) { throw 'Delivery hash mismatch.' }
}
$demoRandomBytes = New-Object byte[] 18
$demoRandom = [Security.Cryptography.RandomNumberGenerator]::Create()
try { $demoRandom.GetBytes($demoRandomBytes) } finally { $demoRandom.Dispose() }
$demoPassword = [Convert]::ToBase64String($demoRandomBytes).Replace('+', '-').Replace('/', '_')
$demoZip = Join-Path $demoDeliveryRoot '法律文书脱敏助手-Windows离线演示.zip'
& tar.exe -c --format zip --options zip:encryption=aes256 --passphrase $demoPassword -f $demoZip -C $demoDeliveryRoot $demoFolderName
if ($LASTEXITCODE -ne 0) { throw 'Encrypted archive creation failed.' }
$demoEncoding = New-Object Text.UTF8Encoding($false)
[IO.File]::WriteAllText((Join-Path $demoDeliveryRoot '解压密码.txt'), $demoPassword + "`r`n", $demoEncoding)
$demoZipHash = (Get-FileHash -LiteralPath $demoZip -Algorithm SHA256).Hash.ToLowerInvariant()
[IO.File]::WriteAllText((Join-Path $demoDeliveryRoot 'SHA256SUMS.txt'), $demoZipHash + '  ' + [IO.Path]::GetFileName($demoZip) + "`r`n", $demoEncoding)
Write-Output ('Created encrypted offline demo: ' + $demoZip)
