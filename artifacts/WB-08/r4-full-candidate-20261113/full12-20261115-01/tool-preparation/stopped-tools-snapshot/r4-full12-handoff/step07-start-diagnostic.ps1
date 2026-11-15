. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'later-ui.ps1'))))
Start-R12LaterEntry 'step07-start-diagnostic' diagnostic
