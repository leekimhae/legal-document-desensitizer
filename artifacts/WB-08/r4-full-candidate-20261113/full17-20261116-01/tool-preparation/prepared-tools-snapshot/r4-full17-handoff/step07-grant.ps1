. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'later-ui.ps1'))))
Invoke-R17LaterAction '授权读取当前版本' 'step07-grant'
