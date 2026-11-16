. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'later-ui.ps1'))))
Close-R16ProductNormally 'step07-close-diagnostic'
