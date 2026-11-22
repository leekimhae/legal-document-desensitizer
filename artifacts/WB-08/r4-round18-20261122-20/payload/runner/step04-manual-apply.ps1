. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step4-ui.ps1'))))
Set-R18StepPhase 'manual-apply'
$intent=Invoke-R18Button '^确认并写入规则$' 'step04-manual-apply' '选择原文并先看影响范围' -BeforeInvoke {
    Assert-R18ManualScope
    $text=Get-R18PanelTexts '选择原文并先看影响范围'
    if([regex]::Matches($text,'影响\s*1\s*份材料[、，,]\s*1\s*处[、，,]\s*共\s*3\s*字').Count -ne 1){throw 'R18_MANUAL_PLAN_NOT_ONE_OCCURRENCE'}
    Set-R18StepPhase 'manual-apply'
}
if($intent.status -cne 'INVOKED'){return $intent}
[ordered]@{status='SUBMITTED';intent=$intent}
