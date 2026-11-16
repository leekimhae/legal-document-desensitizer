. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'step1-lib.ps1'))))
function Assert-R17CreateReadiness {
 foreach($name in @('create-intent.json','parent-intent.json','positive-case.json')){if(Test-Path -LiteralPath (Join-Path $RunDir $name)){throw 'R17_CREATE_ALREADY_RECORDED'}}
 $found=@();for($index=1;$index-le12;$index++){$label='initial-casefield-readiness-observe-'+$index.ToString('00');$path=Join-Path $RunDir ('bridge-'+$label+'.json');if([IO.File]::Exists($path)){if($index-ne($found.Count+1)){throw 'R17_READINESS_RECEIPT_CHAIN_GAP'};$found+=@([pscustomobject]@{index=$index;label=$label;value=(Read-StepJson $path)})}}
 if(!$found.Count){throw 'R17_INITIAL_READINESS_REQUIRED'};$latest=$found[-1];$receipt=$latest.value;$rows=@($receipt.output)
 if($receipt.success-isnot[bool]-or!$receipt.success-or$receipt.identity-cne'DESKTOP-NTBK127\小李'-or$receipt.elevated-ne$false-or$receipt.session-ne1-or$receipt.expectedRemoteSha256-cnotmatch'^[a-f0-9]{64}$'-or$receipt.remoteSha256-cne$receipt.expectedRemoteSha256-or$rows.Count-ne1){throw 'R17_READINESS_RECEIPT_INVALID'}
 $ready=$rows[0];if($ready.status-cnotin@('READY_TO_FILL','READY_TO_CREATE')-or$ready.observationIndex-ne$latest.index-or$ready.expectedLabel-cne$latest.label-or$ready.elapsedMs-lt0-or$ready.elapsedMs-gt30000-or$ready.totalElapsedMs-lt$ready.elapsedMs-or$ready.totalElapsedMs-gt360000){throw 'R17_INITIAL_READINESS_NOT_READY'}
 $receiptPath=Join-Path $RunDir 'bridge-start-product.json';if($ready.anchor.receiptPath-cne$receiptPath-or$ready.anchor.receiptSha256-cne(Get-StepHash $receiptPath)){throw 'R17_READINESS_START_RECEIPT_CHANGED'}
 $product=Get-StepProcess;if($ready.anchor.mainPid-ne$product.mainPid-or$ready.anchor.startedUtc-cne$product.startedUtc-or$ready.anchor.session-ne$product.session){throw 'R17_READINESS_PRODUCT_CHANGED'}
 foreach($field in @('mainPid','startedUtc','exe','entry','mainSha256','identity','session')){if($ready.lastSample.product.$field-cne$product.$field){throw ('R17_READINESS_LIVE_PRODUCT_DIFFERS '+$field)}}
}
Assert-R17CreateReadiness
if(Test-Path -LiteralPath (Join-Path $RunDir 'create-intent.json')){throw 'CREATE_ALREADY_SUBMITTED_OBSERVE_ONLY'}
$clock=[Diagnostics.Stopwatch]::StartNew()
do{$field=Get-R17CaseField (Get-R17Main);if($field -and $field.Current.IsEnabled -and !$field.Current.IsOffscreen){break};Start-Sleep -Milliseconds 100}while($clock.Elapsed.TotalSeconds -lt 8)
if(!$field -or !$field.Current.IsEnabled -or $field.Current.IsOffscreen){throw 'CASE_FORM_NOT_SETTLED_READ_ONLY'}
& ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'action-create-positive.ps1'))))
