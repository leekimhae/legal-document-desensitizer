@echo off
setlocal
set "WB08_TOKEN_CONTROL_DIR=%~dp0"
powershell.exe -NoLogo -NoProfile -Command "& ([scriptblock]::Create((Get-Content -LiteralPath (Join-Path $env:WB08_TOKEN_CONTROL_DIR 'runner.ps1') -Raw -Encoding UTF8)))"
pause
endlocal
