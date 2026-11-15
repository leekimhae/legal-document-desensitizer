$ErrorActionPreference='Stop'
$mirror='C:\Users\Public\Documents\WB08-Acceptance\results\paddle-replacement-20261115'
[IO.Directory]::CreateDirectory($mirror)|Out-Null
$archive='C:\Users\Public\Documents\WB08-Acceptance\PaddleOCR-offline-20261115-02.zip'
$measured=Get-FileHash -LiteralPath $archive -Algorithm SHA256
$adapters=@(Get-NetAdapter | Select-Object Name,Status,MediaConnectionState,InterfaceDescription)
$report=[ordered]@{machine=$env:COMPUTERNAME;user=[Security.Principal.WindowsIdentity]::GetCurrent().Name;utc=[DateTime]::UtcNow.ToString('o');packageBytes=(Get-Item -LiteralPath $archive).Length;packageSha256=$measured.Hash.ToLowerInvariant();expectedSha256='42e1e6eced0c485c605e5bf68d11f099627da9ab5fb97478296bf848a5df7495';newInstallRootExists=(Test-Path -LiteralPath 'C:\PaddleCandidate-02');newTestRootExists=(Test-Path -LiteralPath 'C:\Users\Public\Documents\PaddleProductTest-20261115-42e1e6eced0c');adapters=$adapters}
$report|ConvertTo-Json -Depth 7|Set-Content -LiteralPath (Join-Path $mirror 'package-preflight.json') -Encoding UTF8