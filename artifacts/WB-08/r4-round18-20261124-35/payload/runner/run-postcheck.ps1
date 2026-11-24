$workspaces=Join-Path $env:LOCALAPPDATA 'CaseRedactor\workspaces'
& ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'postcheck.ps1')))) -GuestRunDir $RunDir -OutputPath (Join-Path $RunDir 'postcheck-final.raw.json') -EngineRecoveryRoots @((Join-Path $workspaces '.mineru-runtime'),(Join-Path $workspaces '.sidecar-runtime')) -ScanManifestAcls
