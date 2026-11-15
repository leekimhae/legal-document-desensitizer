. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$view=Get-R11View
$load=@($view.rows|Where-Object {$_.type -eq 'Button' -and $_.name -ceq '读取类别与本案识别状态' -and $_.enabled})
if($load.Count){$null=Invoke-R11Button '^读取类别与本案识别状态$'}
$view=Get-R11ViewUntil {param($v) @($v.rows|Where-Object {$_.type -eq 'Button' -and $_.name -ceq '运行本案识别' -and $_.enabled}).Count -gt 0 -or $v.errors.Count -gt 0}
[ordered]@{stage='policy-read';workspaceId=$view.workspaceId;choices=@(Get-R11PolicyChoices);saveButton=@($view.rows|Where-Object {$_.type -eq 'Button' -and $_.name -ceq '保存类别选择'});errors=$view.errors;rows=$view.rows}
