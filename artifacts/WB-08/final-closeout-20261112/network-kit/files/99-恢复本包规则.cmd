@echo off
setlocal DisableDelayedExpansion
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0set-target-app-network.ps1" -Action Restore
set "setupExit=%errorlevel%"
echo.
echo Setup exit code: %setupExit%
pause
exit /b %setupExit%
