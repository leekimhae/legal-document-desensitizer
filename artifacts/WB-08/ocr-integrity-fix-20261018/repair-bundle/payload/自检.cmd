@echo off
rem T09.3 portable launcher uses only the packaged runtime and start script.
rem No PATH lookup or installed Node, Python, or Electron is required.
setlocal
set "HERE=%~dp0"
set "ELECTRON_RUN_AS_NODE=1"
"%HERE%runtime\electron\electron.exe" "%HERE%tools\portable-start.mjs" --self-check
pause
endlocal
