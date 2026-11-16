. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))
$view=Get-R15ViewUntil {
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
