. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'later-ui.ps1'))))
Close-R12ProductNormally 'step07-close-diagnostic'
