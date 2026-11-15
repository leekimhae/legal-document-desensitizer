. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'later-ui.ps1'))))
Start-R13LaterEntry 'step07-start-diagnostic' diagnostic
