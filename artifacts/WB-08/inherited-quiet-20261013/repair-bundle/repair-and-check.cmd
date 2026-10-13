@echo off
setlocal
set "WB08_BOOTSTRAP_DIR=%~dp0"
set "WB08_REPAIR_DIR=%~dp0"
powershell.exe -NoLogo -NoProfile -Command "& ([scriptblock]::Create((Get-Content -LiteralPath (Join-Path $env:WB08_BOOTSTRAP_DIR 'cleanup-existing.ps1') -Raw -Encoding UTF8)))"
if errorlevel 1 goto failed
powershell.exe -NoLogo -NoProfile -Command "& ([scriptblock]::Create((Get-Content -LiteralPath (Join-Path $env:WB08_REPAIR_DIR 'apply-repair.ps1') -Raw -Encoding UTF8)))"
if errorlevel 1 goto failed
echo.
echo Repair completed. Keep the backup and both JSON reports.
echo Open start-portable.cmd in your original software folder.
pause
exit /b 0
:failed
echo.
echo Stopped. Send the JSON report from this folder. Do not retry repeatedly.
pause
exit /b 1
