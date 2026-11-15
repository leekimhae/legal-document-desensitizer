. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'preview-ui.ps1'))))
Invoke-R12ReleaseAction status 'step06-post-publish-status'
