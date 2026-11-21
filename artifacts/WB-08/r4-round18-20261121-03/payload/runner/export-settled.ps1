& ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'export-step2.ps1')))) -GuestRunDir $RunDir -OutputPath (Join-Path $RunDir 'step02-settled-originals.json')
