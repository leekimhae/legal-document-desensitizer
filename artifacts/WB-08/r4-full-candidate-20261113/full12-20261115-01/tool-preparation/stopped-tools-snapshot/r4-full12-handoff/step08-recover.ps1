. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'later-ui.ps1'))))
Invoke-R12LaterAction '输入口令并恢复映射' 'step08-recover'
