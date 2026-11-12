@echo off
chcp 65001 >nul
setlocal
set "SOFTWARE=%~dp0..\..\软件\法律文书脱敏助手-便携版"
if not exist "%SOFTWARE%\runtime\electron\electron.exe" set "SOFTWARE=%~dp0..\软件\法律文书脱敏助手-便携版"
if not exist "%SOFTWARE%\runtime\electron\electron.exe" (echo 找不到同包软件目录，请保留当前目录结构。& pause & exit /b 2)
set "ELECTRON_RUN_AS_NODE="
pushd "%SOFTWARE%"
"%SOFTWARE%\runtime\electron\electron.exe" "%~dp0." --wb08-software-root "%SOFTWARE%"
set "PROBE_EXIT=%ERRORLEVEL%"
popd
exit /b %PROBE_EXIT%
