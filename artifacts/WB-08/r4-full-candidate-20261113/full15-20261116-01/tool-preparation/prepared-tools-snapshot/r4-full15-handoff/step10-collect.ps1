# Collection after all new-install windows have closed; never launches product.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'later-ui.ps1'))))
Assert-R15NoSecretPrompt
$exe=Join-Path $Install 'runtime\electron\electron.exe'
$processes=@(Get-Process -Name electron -ErrorAction SilentlyContinue|Where-Object {$_.Path -ieq $exe})
if($processes.Count){throw 'R15_CLOSE_NEW_INSTALL_BEFORE_COLLECTION'}
$positive=Get-R15LaterScope positive;$negative=Get-R15LaterScope negative
$null=Save-R15LaterIntent 'step10-final-collection' @{positiveWorkspaceId=$positive.workspaceId;negativeWorkspaceId=$negative.workspaceId;productExecuted=$false}
$path=Join-Path $RunDir 'external-tools\工具\收集结果\collect-final-results.ps1'
. ([scriptblock]::Create([IO.File]::ReadAllText($path)))
$result=Invoke-WB08FinalCollection (Get-WB08FinalContext)
$result
if($result.status -cne 'COLLECTED'){throw ('R15_COLLECTION_REJECTED '+$result.errorCode+'; keep original report and files')}
