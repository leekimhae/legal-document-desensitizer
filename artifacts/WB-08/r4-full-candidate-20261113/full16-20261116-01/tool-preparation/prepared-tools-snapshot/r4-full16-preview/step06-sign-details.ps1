. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'preview-ui.ps1'))))
Expand-R16Summary '^签署版本与校验摘要$'
