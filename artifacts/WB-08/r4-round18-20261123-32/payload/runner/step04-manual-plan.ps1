. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step4-ui.ps1'))))
$prepared=Prepare-R18ManualSingle -DocumentOption (Get-R18MaterialId '01-同名甲-合成.txt') -CategoryOption 'name' -ScopeOption '仅本处'
Set-R18StepPhase 'manual-plan'
$intent=Invoke-R18Button '^查看影响范围$' 'step04-manual-plan' '选择原文并先看影响范围' -BeforeInvoke {
    Assert-R18ManualScope
    Set-R18StepPhase 'manual-plan'
}
if($intent.status -cne 'INVOKED'){return $intent}
# The product can spend up to 120 s preparing the engine and 60 s running it.
# Wait only for UI evidence after the single invocation, before advancing.
$readback=Wait-R18ManualPlan 210000
[ordered]@{status='SUBMITTED_PLAN_ONLY';prepared=$prepared;intent=$intent;readback=$readback}
