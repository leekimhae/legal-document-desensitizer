. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'preview-ui.ps1'))))
Select-R18ReleaseTab '发布'
