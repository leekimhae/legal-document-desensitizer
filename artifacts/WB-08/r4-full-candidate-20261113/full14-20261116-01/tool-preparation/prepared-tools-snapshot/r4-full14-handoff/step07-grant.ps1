. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'later-ui.ps1'))))
Invoke-R14LaterAction '授权读取当前版本' 'step07-grant'
