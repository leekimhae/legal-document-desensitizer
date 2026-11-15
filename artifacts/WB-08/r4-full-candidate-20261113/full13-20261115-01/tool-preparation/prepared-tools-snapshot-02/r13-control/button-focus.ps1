. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'controls.ps1'))))
$button=Find-R13Element (Get-R13Main) '^读取本案复核数据$' Button
$button.SetFocus()
Start-Sleep -Milliseconds 200
& ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'screenshot.ps1'))))
