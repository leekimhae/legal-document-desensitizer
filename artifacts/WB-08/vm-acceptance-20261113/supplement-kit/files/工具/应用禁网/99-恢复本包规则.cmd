@echo off
setlocal DisableDelayedExpansion
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0set-target-app-network.ps1" -Action Restore
set "toolExit=%errorlevel%"
echo Exit code: %toolExit%
pause
exit /b %toolExit%
