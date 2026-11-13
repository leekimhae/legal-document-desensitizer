@echo off
setlocal DisableDelayedExpansion
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0collect-final-results.ps1"
set "toolExit=%errorlevel%"
echo Exit code: %toolExit%
pause
exit /b %toolExit%
