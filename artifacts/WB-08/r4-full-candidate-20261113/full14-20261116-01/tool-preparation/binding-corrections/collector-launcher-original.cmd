@echo off
chcp 65001 >nul
setlocal DisableDelayedExpansion
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0collect-final-results.ps1"
exit /b %errorlevel%
