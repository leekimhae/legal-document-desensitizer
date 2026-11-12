@echo off
setlocal DisableDelayedExpansion
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0collect-final-results.ps1"
set "collectorExit=%errorlevel%"
echo.
echo Collection exit code: %collectorExit%
pause
exit /b %collectorExit%
