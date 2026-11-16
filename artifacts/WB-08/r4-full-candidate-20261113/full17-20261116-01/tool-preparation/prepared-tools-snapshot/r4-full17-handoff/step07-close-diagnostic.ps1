. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'later-ui.ps1'))))
Close-R17ProductNormally 'step07-close-diagnostic'
