. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'later-ui.ps1'))))
Invoke-R18LaterAction '确认五项警示' 'step08-confirm-warnings'
