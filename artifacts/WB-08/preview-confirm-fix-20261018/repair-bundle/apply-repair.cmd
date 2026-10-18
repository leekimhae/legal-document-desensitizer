@echo off
setlocal
set "WB08_REPAIR_DIR=%~dp0"
powershell.exe -NoLogo -NoProfile -Command "& ([scriptblock]::Create((Get-Content -LiteralPath (Join-Path $env:WB08_REPAIR_DIR 'apply-repair.ps1') -Raw -Encoding UTF8)))"
set "WB08_REPAIR_EXIT=%errorlevel%"
echo.
echo Repair exit code: %WB08_REPAIR_EXIT%
pause
exit /b %WB08_REPAIR_EXIT%
