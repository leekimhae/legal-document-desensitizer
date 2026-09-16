[CmdletBinding()]
param()
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
# Native children can inherit PowerShell 7 module paths from their launcher.
# Load only this Windows PowerShell installation's built-in modules by path.
foreach ($moduleName in @('Microsoft.PowerShell.Utility', 'Microsoft.PowerShell.Management', 'Microsoft.PowerShell.Archive')) {
    Import-Module ($PSHOME + '\Modules\' + $moduleName + '\' + $moduleName + '.psd1') -ErrorAction Stop
}
$root = [System.IO.Path]::GetFullPath($PSScriptRoot)
$lockPath = Join-Path $root 'references/mineru/runtime-lock.json'
if ((Get-FileHash -LiteralPath $lockPath -Algorithm SHA256).Hash.ToLowerInvariant() -ne '__LOCK_SHA256__') {
    throw 'Reviewed lock checksum mismatch.'
}
$lock = Get-Content -LiteralPath $lockPath -Raw -Encoding UTF8 | ConvertFrom-Json
$pythonZip = Join-Path $root '.runtime/mineru-artifacts/python.zip'
if ((Get-FileHash -LiteralPath $pythonZip -Algorithm SHA256).Hash.ToLowerInvariant() -ne '4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3') {
    throw 'Official Python archive checksum mismatch.'
}
$bootstrap = Join-Path $root '.runtime/bootstrap-python-3.12.10'
# Reject links in every existing ancestor before Expand-Archive follows a path.
$ancestor = [System.IO.DirectoryInfo]$bootstrap
while ($null -ne $ancestor) {
    if ($ancestor.Exists -and (($ancestor.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)) {
        throw 'Installation ancestors cannot be links.'
    }
    $ancestor = $ancestor.Parent
}
if (-not (Test-Path -LiteralPath $bootstrap)) {
    Expand-Archive -LiteralPath $pythonZip -DestinationPath $bootstrap
}
$expected = @($lock.files | Where-Object { $_.path.StartsWith('python/') })
$actual = @(Get-ChildItem -LiteralPath $bootstrap -Force -Recurse)
if (@($actual | Where-Object { ($_.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0 }).Count -gt 0) {
    throw 'Bootstrap runtime contains links.'
}
if (@($actual | Where-Object { -not $_.PSIsContainer }).Count -ne $expected.Count) { throw 'Bootstrap file inventory mismatch.' }
foreach ($entry in $expected) {
    $path = Join-Path $bootstrap $entry.path.Substring(7)
    if ((Get-Item -LiteralPath $path).Length -ne $entry.bytes -or
        (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant() -ne $entry.sha256) {
        throw 'Bootstrap runtime checksum mismatch.'
    }
}
& (Join-Path $bootstrap 'python.exe') (Join-Path $root 'tools/mineru/prepare.py')
if ($LASTEXITCODE -ne 0) { throw 'Offline installation failed; no incomplete runtime was enabled.' }
Write-Host 'MinerU 3.4.5 CPU runtime and models verified. Product OCR integration belongs to T04.2.'
