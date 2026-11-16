. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'later-ui.ps1'))))
Invoke-R17LaterAction '读取当前版本' 'step09-current'
