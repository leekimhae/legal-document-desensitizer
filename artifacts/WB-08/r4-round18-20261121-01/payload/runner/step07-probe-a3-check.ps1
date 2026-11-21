. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'later-ui.ps1'))))
Invoke-R18LaterAction 'A3 换版后核旧授权' 'step07-probe-a3-check'
