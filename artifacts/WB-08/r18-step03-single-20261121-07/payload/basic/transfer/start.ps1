. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'),[Text.Encoding]::UTF8)))
if((Test-Path -LiteralPath (Join-Path $RunDir 'product-launch.intent.json'))-or(Test-Path -LiteralPath (Join-Path $RunDir 'product-bound.json'))){throw 'SPECIAL_PRODUCT_START_ALREADY_CLAIMED'}
$admission=Read-StepJson (Join-Path $RunDir 'admission.json')
if($admission.status-cne'READ_ONLY_ADMISSION_PASS'-or$admission.context.identity-cne$SpecialConfig.expectedIdentity-or$admission.context.session-ne1-or$admission.context.elevated-or$admission.output.path-cne$SpecialConfig.outputRoot-or$admission.output.exists){throw 'SPECIAL_READ_ONLY_ADMISSION_REQUIRED'}
if(@(Get-SpecialCandidateProcesses).Count-ne0-or(Test-Path -LiteralPath $SpecialConfig.outputRoot)){throw 'SPECIAL_IDLE_NEW_OUTPUT_REQUIRED'}
$network=@(Get-NetAdapter);if($network.Count-eq0-or@($network|Where-Object Status -ne 'Disconnected').Count-ne0){throw 'SPECIAL_DISCONNECTED_REQUIRED'}
foreach($pin in $SpecialConfig.installPins){$file=Join-Path $Install $pin.path;if((Get-StepHash $file)-cne$pin.sha256-or(Get-Item -LiteralPath $file).Length-ne$pin.bytes){throw 'SPECIAL_C5_PIN_DIFFERS'}}
Save-StepEvidence 'product-launch.intent.json' ([ordered]@{utc=[DateTime]::UtcNow.ToString('o');entry=(Join-Path $Install 'start-portable.cmd');launcher='cmd.exe';arguments='/d /c start-portable.cmd';expectedApplicationName='法律文书脱敏助手';outputRoot=$SpecialConfig.outputRoot;recognitionClicks=0;fullR4=$false})
[void][IO.Directory]::CreateDirectory((Join-Path $SpecialConfig.outputRoot 'positive'))
foreach($name in @('ELECTRON_RUN_AS_NODE','ELECTRON_RENDERER_URL','T011_SMOKE','NODE_OPTIONS','CASE_REDACTOR_INSTALL_ROOT')){[Environment]::SetEnvironmentVariable($name,$null,'Process')}
$launcher=Start-Process -FilePath "$env:SystemRoot\System32\cmd.exe" -WorkingDirectory $Install -ArgumentList '/d /c start-portable.cmd' -WindowStyle Hidden -RedirectStandardOutput (Join-Path $RunDir 'start.stdout.txt') -RedirectStandardError (Join-Path $RunDir 'start.stderr.txt') -PassThru
$watch=[Diagnostics.Stopwatch]::StartNew();$product=$null
do{try{$product=Get-StepProcess;if($product){break}}catch{if($_.Exception.Message-notmatch'R4_PRODUCT_WINDOW_PROCESS_NOT_FOUND|R4_MAIN_WINDOW_COUNT=0'){throw}};Start-Sleep -Milliseconds 300}while($watch.Elapsed.TotalSeconds-lt30)
if(-not$product){throw 'SPECIAL_PRODUCT_WINDOW_NOT_OBSERVED'}
Save-StepEvidence 'product-bound.json' $product
[ordered]@{status='SPECIAL_PRODUCT_STARTED';launcherPid=$launcher.Id;product=$product;productOnly=$true;caseCreated=$false;recognitionClicks=0;fullR4=$false}
