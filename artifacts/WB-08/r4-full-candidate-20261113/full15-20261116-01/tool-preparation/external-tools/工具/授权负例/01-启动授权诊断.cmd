@echo off
chcp 65001 >nul
setlocal
set "SOFTWARE=C:\PaddleCandidate-05\CaseRedactor-Paddle"
set "ELECTRON_RUN_AS_NODE="
pushd "%SOFTWARE%"
"%SOFTWARE%\runtime\electron\electron.exe" "%~dp0." --wb08-software-root "%SOFTWARE%"
set "PROBE_EXIT=%ERRORLEVEL%"
popd
exit /b %PROBE_EXIT%
