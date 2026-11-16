. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'controls.ps1'))))
$button=Find-R14Element (Get-R14Main) '^读取本案复核数据$' Button
$button.SetFocus()
Start-Sleep -Milliseconds 200
& ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'screenshot.ps1'))))
