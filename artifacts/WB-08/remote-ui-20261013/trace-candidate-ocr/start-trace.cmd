@echo off
setlocal
set "WB08_TRACE_DIR=%~dp0"
powershell.exe -NoLogo -NoProfile -Command "& ([scriptblock]::Create((Get-Content -LiteralPath (Join-Path $env:WB08_TRACE_DIR 'start-trace.ps1') -Raw -Encoding UTF8)))"
if errorlevel 1 pause
endlocal
