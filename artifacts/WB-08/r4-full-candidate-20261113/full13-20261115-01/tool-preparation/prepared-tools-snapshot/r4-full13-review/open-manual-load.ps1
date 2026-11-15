. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$null=Expand-R13Summary '^批量复核（可选，先查看影响范围）$' $false
$null=Expand-R13Summary '^指定代称或撤销已有决定$' $false
$null=Expand-R13Summary '^补充遗漏内容（人工选词与规则）$' $true
$intent=Invoke-R13Button '^读取人工规则与原文$' 'step04-manual-load'
[ordered]@{status='SUBMITTED_READ_ONLY';intent=$intent}
