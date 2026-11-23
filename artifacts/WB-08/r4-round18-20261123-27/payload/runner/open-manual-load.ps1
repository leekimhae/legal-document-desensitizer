. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step4-ui.ps1'))))
Set-R18StepPhase 'manual-details'
Set-R18ReviewSummary '^批量复核（可选，先查看影响范围）$' $false
Set-R18ReviewSummary '^指定代称或撤销已有决定$' $false
Set-R18ReviewSummary '^补充遗漏内容（人工选词与规则）$' $true
Set-R18StepPhase 'manual-load'
$intent=Invoke-R18Button '^读取人工规则与原文$' 'step04-manual-load' '选择原文并先看影响范围'
if($intent.status -cne 'INVOKED'){return $intent}
[ordered]@{status='SUBMITTED_READ_ONLY';intent=$intent}
