. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'later-ui.ps1'))))
Invoke-R16LaterAction '校验映射三项完整性' 'step09-mapping-verify'
