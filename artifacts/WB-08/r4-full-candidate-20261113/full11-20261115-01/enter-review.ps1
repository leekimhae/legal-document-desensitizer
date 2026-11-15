. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$navigation=Invoke-R11Page '复核结果'
@{navigation=$navigation;view=Get-R11View;businessWrite=$false}
