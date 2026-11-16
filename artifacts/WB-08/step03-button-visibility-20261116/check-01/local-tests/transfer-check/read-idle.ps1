# Generated dependency gate: runs before any UI/helper/business script loads.
$R4DependencyRoot=[IO.Path]::GetFullPath($RunDir).TrimEnd('\')
$R4DependencyCheckerPath=Join-Path $R4DependencyRoot 'verify-dependencies.ps1'
if(![IO.File]::Exists($R4DependencyCheckerPath)){throw 'DEPENDENCY_GATE_CHECKER_MISSING'}
$R4DependencyCheckerBytes=[IO.File]::ReadAllBytes($R4DependencyCheckerPath)
$R4DependencyHasher=[Security.Cryptography.SHA256]::Create()
try{$R4DependencyCheckerSha=([BitConverter]::ToString($R4DependencyHasher.ComputeHash($R4DependencyCheckerBytes))).Replace('-','').ToLowerInvariant()}finally{$R4DependencyHasher.Dispose()}
if($R4DependencyCheckerSha -cne '8f69c7de298d99a7e1e9aaabe5a4df8c7b9eabebada45d853a020bb7a2f68f8e'){throw 'DEPENDENCY_GATE_CHECKER_SHA256_DIFFERS'}
$R4DependencyResult=@(& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($R4DependencyCheckerBytes).TrimStart([char]0xfeff))) -ToolRoot $R4DependencyRoot -ManifestPath (Join-Path $R4DependencyRoot 'manifest.json') -EntryFile 'read-idle.ps1')
if($R4DependencyResult.Count -ne 1 -or $R4DependencyResult[0].status -cne 'DEPENDENCIES_PASS'){throw 'DEPENDENCIES_NOT_PASSED'}
# Original tool follows only after the complete dependency check.
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$view=Get-R12ViewUntil {
    param($actual)
    $busy=@($actual.rows|Where-Object {$_.type -eq 'Text' -and $_.name -match '^正在处理复核操作|^正在读取本案件|^其他步骤正在运行'})
    $read=@($actual.rows|Where-Object {$_.type -eq 'Button' -and $_.name -eq '读取本案复核数据' -and $_.enabled})
    $busy.Count -eq 0 -and $read.Count -eq 1
} 35
$pending=@($view.rows|Where-Object {$_.type -eq 'Text' -and $_.name -match '^正在处理复核操作|^正在读取本案件|^其他步骤正在运行'})
$read=@($view.rows|Where-Object {$_.type -eq 'Button' -and $_.name -eq '读取本案复核数据' -and $_.enabled})
$isIdle=($pending.Count -eq 0 -and $read.Count -eq 1)
$capture=if($isIdle){@(& ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'capture-review.ps1')))))}else{@()}
[ordered]@{status=$(if($isIdle){'IDLE'}else{'PENDING'});view=$view;capture=$capture}
