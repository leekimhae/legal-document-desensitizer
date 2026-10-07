@echo off
rem One synthetic gate only. No system policy or permission changes.
pushd "%~dp0..\.."
"%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe" artifacts/WB-05/resume-file-symlink.mjs
set "WB05_RESULT=%ERRORLEVEL%"
popd
exit /b %WB05_RESULT%
