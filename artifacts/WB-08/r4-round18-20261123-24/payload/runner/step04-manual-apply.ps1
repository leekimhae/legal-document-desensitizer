. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step4-ui.ps1'))))
$area='选择原文并先看影响范围'
Set-R18StepPhase 'manual-readback'
Wait-R18PlanReadback {Get-R18ManualPlanFacts (Get-R18Area $area)} 'R18_MANUAL_PLAN_NOT_ONE_OCCURRENCE'
$intent=Invoke-R18Button '^确认并写入规则$' 'step04-manual-apply' $area -BeforeInvoke {
    Assert-R18ManualScope
    $facts=Get-R18ManualPlanFacts (Get-R18Area $area)
    Set-R18ReadbackFacts $facts
    if(!$facts.ready){throw 'R18_MANUAL_PLAN_NOT_ONE_OCCURRENCE'}
    Set-R18StepPhase 'manual-apply'
}
if($intent.status -cne 'INVOKED'){return $intent}
[ordered]@{status='SUBMITTED';intent=$intent}
