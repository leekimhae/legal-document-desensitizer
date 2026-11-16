. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'later-ui.ps1'))))
Invoke-R14LaterAction '校验映射三项完整性' 'step09-mapping-verify'
