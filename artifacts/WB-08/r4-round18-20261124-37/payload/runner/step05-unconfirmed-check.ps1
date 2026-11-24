. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'preview-ui.ps1'))))
Invoke-R18PreviewAction readiness 'step05-unconfirmed-check'
