@echo off
setlocal
set "WB08_CANCEL_DIR=%~dp0"
powershell.exe -NoLogo -NoProfile -Command "& ([scriptblock]::Create((Get-Content -LiteralPath (Join-Path $env:WB08_CANCEL_DIR 'cancel-pending-prompt.ps1') -Raw -Encoding UTF8)))"
set "WB08_CANCEL_EXIT=%errorlevel%"
echo.
echo Cancel exit code: %WB08_CANCEL_EXIT%
pause
exit /b %WB08_CANCEL_EXIT%
