# Run this one synthetic gate from a Windows session allowed to create file symlinks.
# This script does not enable Developer Mode or modify privileges, ACLs or system policy.
$ErrorActionPreference = 'Stop'
$wb05Repository = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$wb05Node = Join-Path $env:USERPROFILE '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node.exe'
if (-not (Test-Path -LiteralPath $wb05Node -PathType Leaf)) { throw 'Bundled Node runtime is unavailable' }
Push-Location -LiteralPath $wb05Repository
try {
    & $wb05Node artifacts/WB-05/resume-file-symlink.mjs
    $wb05ExitCode = $LASTEXITCODE
} finally { Pop-Location }
exit $wb05ExitCode
