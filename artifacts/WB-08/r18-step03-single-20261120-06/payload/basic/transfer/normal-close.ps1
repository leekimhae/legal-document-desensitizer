. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'),[Text.Encoding]::UTF8)))
if(Test-Path -LiteralPath (Join-Path $RunDir 'normal-close.json')){throw 'SPECIAL_CLOSE_ALREADY_CAPTURED'}
$product=Get-StepProcess;$binding=Read-StepJson (Join-Path $RunDir 'product-bound.json');Assert-SpecialBoundProduct $product $binding
$p=Get-Process -Id $product.mainPid -ErrorAction Stop
Save-StepEvidence 'normal-close.intent.json' ([ordered]@{utc=[DateTime]::UtcNow.ToString('o');product=$product;forceUsed=$false})
$requested=$p.CloseMainWindow();$w=[Diagnostics.Stopwatch]::StartNew()
do{$remaining=@(Get-SpecialCandidateProcesses);if($remaining.Count-eq0){break};Start-Sleep -Milliseconds 300}while($w.Elapsed.TotalSeconds-lt25)
$result=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');product=$product;normalCloseRequested=$requested;forceUsed=$false;remaining=$remaining;status=$(if($remaining.Count){'UNKNOWN'}else{'CLOSED'});fullR4=$false;round15Started=$false}
Save-StepEvidence 'normal-close.json' $result;$result
