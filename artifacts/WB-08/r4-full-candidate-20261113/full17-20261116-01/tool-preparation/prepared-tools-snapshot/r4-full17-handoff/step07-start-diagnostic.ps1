. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'later-ui.ps1'))))
Start-R17LaterEntry 'step07-start-diagnostic' diagnostic
