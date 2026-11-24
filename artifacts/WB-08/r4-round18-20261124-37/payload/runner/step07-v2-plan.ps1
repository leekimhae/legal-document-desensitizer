. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'later-ui.ps1'),[Text.Encoding]::UTF8)))
Set-R18StepPhase 'release-ready'
$null=Wait-R18EngineControl '复核人标识' (Get-R18LaterButtonScope -Opening) -EngineControlType Edit -CheckNativePrompt
Set-R18StepPhase 'release-actor'
$null=Set-R18Edit '^复核人标识$' 'WB08-final-001' '受控发布' -GetCaseScope {Get-R18LaterButtonScope}
Invoke-R18LaterAction '检查发布计划' 'step07-v2-plan'
