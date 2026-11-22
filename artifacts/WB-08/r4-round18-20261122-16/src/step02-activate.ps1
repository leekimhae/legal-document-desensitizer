$parseProgress.phase='binding'
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'),[Text.Encoding]::UTF8)))
$inputs=Read-StepJson (Join-Path $RunDir 'step01-materials.json')
$case=Read-StepJson (Join-Path $RunDir 'positive-case.json')
$ids=@($inputs.materials | ForEach-Object {$_.materialId})
if($inputs.status -cne 'PASS' -or $case.workspaceId -cnotmatch $Uuid -or $inputs.workspace.workspaceId -cne $case.workspaceId -or
    $inputs.product.mainPid -ne $life.anchor.mainPid -or $inputs.product.startedUtc -cne $life.anchor.startedUtc -or
    $ids.Count -ne 6 -or @($ids|Where-Object {$_ -cnotmatch $Uuid}).Count -or @($ids|Sort-Object -Unique).Count -ne 6){
    throw 'R18_PARSE_INPUT_BINDING'
}
if(Test-Path -LiteralPath (Join-Path $RunDir 'step02-activation-intent.json')){throw 'R18_PARSE_ALREADY_CLAIMED'}
Invoke-R18ParseActivation $case.workspaceId $ids $parseProgress
