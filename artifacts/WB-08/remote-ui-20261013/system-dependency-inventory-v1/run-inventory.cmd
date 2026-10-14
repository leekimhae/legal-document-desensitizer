@echo off
setlocal
echo Phase: starting static inventory
set "WB08_SYSTEM_INVENTORY_DIR=%~dp0"
set "WB08_INVENTORY_PS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if defined PROCESSOR_ARCHITEW6432 set "WB08_INVENTORY_PS=%SystemRoot%\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
"%WB08_INVENTORY_PS%" -NoLogo -NoProfile -Command "& ([scriptblock]::Create((Get-Content -LiteralPath (Join-Path $env:WB08_SYSTEM_INVENTORY_DIR 'collect.ps1') -Raw -Encoding UTF8)))"
set "WB08_INVENTORY_EXIT=%ERRORLEVEL%"
pause
exit /b %WB08_INVENTORY_EXIT%
