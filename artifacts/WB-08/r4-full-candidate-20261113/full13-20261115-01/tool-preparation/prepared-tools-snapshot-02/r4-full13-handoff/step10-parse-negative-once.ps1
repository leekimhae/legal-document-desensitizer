. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'negative-lib.ps1'))))
$Product=Get-StepProcess
$case=Find-StepCase
$proof=Read-StepJson (Join-Path $RunDir 'negative-materials.json')
if($proof.status -cne 'PASS' -or !$case -or $case.workspaceId -cne $proof.workspace.workspaceId){throw 'R13_NEGATIVE_PARSE_BINDING'}
$main=Get-R13Main
Invoke-StepElement (Find-R13Element $main '^自动解析' Hyperlink)
$button=Wait-StepControl '^解析全部待处理[（(]1[）)]$' Button
Save-StepEvidence 'negative-parse-intent.json' @{utc=[DateTime]::UtcNow.ToString('o');workspaceId=$case.workspaceId;materialId=$proof.material.materialId;button=$button.Current.Name;activations=1}
Invoke-StepElement $button
[ordered]@{status='SUBMITTED_ONCE';workspaceId=$case.workspaceId;materialId=$proof.material.materialId}
