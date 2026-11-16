& ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'capture-render.ps1')))) -OutputPath (Join-Path $RunDir 'final-render-export.json')
