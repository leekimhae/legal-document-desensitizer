@echo off
setlocal
if "%~1"=="" goto interactive
if not "%~1"=="--smoke" exit /b 2
if not "%~2"=="" exit /b 2
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0tools\wb08\b07-probe\run-b07-v2.ps1" -Root "%~dp0." -V4 -Smoke
exit /b %ERRORLEVEL%
:interactive
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\wb08\b07-probe\run-b07-v2.ps1" -Root "%~dp0." -V4
exit /b %ERRORLEVEL%
