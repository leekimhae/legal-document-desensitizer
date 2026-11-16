. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'later-ui.ps1'))))
Invoke-R16LaterAction 'A3 保留换版前授权' 'step07-probe-a3-prepare'
