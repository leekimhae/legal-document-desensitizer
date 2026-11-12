@echo off
setlocal DisableDelayedExpansion
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0collect-target-network.ps1"
set "networkExit=%errorlevel%"
echo.
echo Viewer exit code: %networkExit%
pause
exit /b %networkExit%
