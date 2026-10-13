$ErrorActionPreference = 'Stop'
$wb08Directory = $env:WB08_TRACE_DIR
$wb08Config = Get-Content -LiteralPath (Join-Path $wb08Directory 'target.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$wb08Executable = Join-Path $wb08Config.installRoot 'runtime\electron\electron.exe'
if (-not (Test-Path -LiteralPath $wb08Executable -PathType Leaf)) { throw 'Packaged Electron not found at the configured target.' }
if ($env:ELECTRON_RUN_AS_NODE) { throw 'Open this diagnostic from a normal Explorer window.' }
Start-Process -FilePath $wb08Executable -ArgumentList ('"' + $wb08Directory.TrimEnd('\') + '"') -WorkingDirectory $wb08Config.installRoot -WindowStyle Hidden
