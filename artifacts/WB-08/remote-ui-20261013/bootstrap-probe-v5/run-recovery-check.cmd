@echo off
setlocal
set "WB08_BOOTSTRAP_DIR=%~dp0"
echo WB-08 temporary resource recovery and startup check.
powershell.exe -NoLogo -NoProfile -Command "& ([scriptblock]::Create((Get-Content -LiteralPath (Join-Path $env:WB08_BOOTSTRAP_DIR 'cleanup-existing.ps1') -Raw -Encoding UTF8)))"
if errorlevel 1 goto finished
powershell.exe -NoLogo -NoProfile -Command "& ([scriptblock]::Create((Get-Content -LiteralPath (Join-Path $env:WB08_BOOTSTRAP_DIR 'runner.ps1') -Raw -Encoding UTF8)))"
:finished
pause
endlocal
