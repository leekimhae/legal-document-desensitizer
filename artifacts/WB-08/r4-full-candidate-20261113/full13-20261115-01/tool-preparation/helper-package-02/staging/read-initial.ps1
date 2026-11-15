. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'controls.ps1'))))
$tree=Get-R13Tree -Limit 1500
[ordered]@{utc=$tree.utc;main=(Get-R13Main).Current.Name;elements=$tree.elements;businessStarted=$false}
