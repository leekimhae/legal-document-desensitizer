@echo off
chcp 65001 >nul
setlocal DisableDelayedExpansion
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "& ([scriptblock]::Create([IO.File]::ReadAllText('%~dp0collect-final-results.ps1')))"
exit /b %errorlevel%
