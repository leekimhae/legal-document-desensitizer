. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'later-ui.ps1'))))
Start-R16LaterEntry 'step07-start-diagnostic' diagnostic
