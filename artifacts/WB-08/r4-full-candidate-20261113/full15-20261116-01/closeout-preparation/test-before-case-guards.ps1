$ErrorActionPreference='Stop'
$prep=Join-Path (Get-Location) 'artifacts/WB-08/r4-full-candidate-20261113/full15-20261116-01/closeout-preparation'
$script=Join-Path $prep 'capture-before-case-02.ps1'
$tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseFile($script,[ref]$tokens,[ref]$errors)
if($errors.Count){throw ($errors|Out-String)}
foreach($name in @('Assert-R15BeforeCaseContext','Assert-R15BeforeCaseFacts')){$fn=$ast.FindAll({param($node)$node-is[Management.Automation.Language.FunctionDefinitionAst]-and$node.Name-ceq$name},$true);if($fn.Count-ne1){throw 'TEST_FUNCTION_MISSING'};. ([scriptblock]::Create($fn[0].Extent.Text))}
function Copy-Value($v){$v|ConvertTo-Json -Depth 25|ConvertFrom-Json}
$facts=[pscustomobject]@{close=[pscustomobject]@{run='full15-20261116-01';round=15;utc='2026-11-16T07:42:26.5021693Z';before=[pscustomobject]@{pid=5804;path='C:\PaddleCandidate-05\CaseRedactor-Paddle\runtime\electron\electron.exe';startedUtc='2026-11-16T07:34:10.1627833Z';session=1};forceUsed=$false;normalCloseRequested=$true;remaining=@();status='CLOSED';caseNotCreated=$true;workspaceId=$null;createCalls=0;imports=0;parsing=0;sensitiveScan=0;round16Started=$false};remaining=@();network=@([pscustomobject]@{Name='Ethernet0';Status='Disconnected'});businessEvidence=@();outputFileCount=0;publishDirectoryCount=0;newWorkspaceIds=@();missingWorkspaceIds=@();directories=@(1..81|ForEach-Object{[pscustomobject]@{idMatch=$true;sddlMatch=$true}});oldPins=@(1..4|ForEach-Object{[pscustomobject]@{match=$true}});protectedEvidence=@(1..7|ForEach-Object{[pscustomobject]@{match=$true}});preservedCases=@(1..2|ForEach-Object{[pscustomobject]@{pass=$true}})}
$context=[pscustomobject]@{machine='DESKTOP-NTBK127';identity='DESKTOP-NTBK127\小李';elevated=$false;session=1;executablePath='C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe';commandLine='"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand JABhAD0AMQA=';psVersion='5.1.26100.9818';apartment='STA';effectivePolicy='Restricted';policyList=@('MachinePolicy','UserPolicy','Process','CurrentUser','LocalMachine'|ForEach-Object{[pscustomobject]@{scope=$_;policy='Undefined'}});processPolicy=$null}
$results=[Collections.Generic.List[object]]::new()
function Check([string]$Name,[scriptblock]$Body,[bool]$Reject){$caught=$false;$message=$null;try{& $Body}catch{$caught=$true;$message=$_.Exception.Message};if($caught-ne$Reject){throw "GUARD_TEST_FAILED $Name : $message"};$results.Add([ordered]@{name=$Name;expectedReject=$Reject;pass=$true;error=$message})}
Check 'actual-zero-case-shape-accepted' {Assert-R15BeforeCaseFacts $facts} $false
Check 'ordinary-original-flags-accepted' {Assert-R15BeforeCaseContext $context} $false
Check 'wrong-pid-rejected' {$v=Copy-Value $facts;$v.close.before.pid=5180;Assert-R15BeforeCaseFacts $v} $true
Check 'wrong-start-rejected' {$v=Copy-Value $facts;$v.close.before.startedUtc='2026-11-16T07:34:09Z';Assert-R15BeforeCaseFacts $v} $true
Check 'old-round-receipt-rejected' {$v=Copy-Value $facts;$v.close.round=14;Assert-R15BeforeCaseFacts $v} $true
Check 'force-rejected' {$v=Copy-Value $facts;$v.close.forceUsed=$true;Assert-R15BeforeCaseFacts $v} $true
Check 'case-created-rejected' {$v=Copy-Value $facts;$v.close.caseNotCreated=$false;Assert-R15BeforeCaseFacts $v} $true
Check 'step01-found-rejected' {$v=Copy-Value $facts;$v.businessEvidence=@('step01-materials.json');Assert-R15BeforeCaseFacts $v} $true
Check 'live-product-rejected' {$v=Copy-Value $facts;$v.remaining=@(5804);Assert-R15BeforeCaseFacts $v} $true
Check 'network-up-rejected' {$v=Copy-Value $facts;$v.network[0].Status='Up';Assert-R15BeforeCaseFacts $v} $true
Check 'output-file-rejected' {$v=Copy-Value $facts;$v.outputFileCount=1;Assert-R15BeforeCaseFacts $v} $true
Check 'new-workspace-rejected' {$v=Copy-Value $facts;$v.newWorkspaceIds=@('new');Assert-R15BeforeCaseFacts $v} $true
Check 'missing-workspace-rejected' {$v=Copy-Value $facts;$v.missingWorkspaceIds=@('old');Assert-R15BeforeCaseFacts $v} $true
Check 'incomplete-freeze-rejected' {$v=Copy-Value $facts;$v.directories=@($v.directories|Select-Object -First 80);Assert-R15BeforeCaseFacts $v} $true
Check 'changed-directory-id-rejected' {$v=Copy-Value $facts;$v.directories[0].idMatch=$false;Assert-R15BeforeCaseFacts $v} $true
Check 'changed-directory-acl-rejected' {$v=Copy-Value $facts;$v.directories[0].sddlMatch=$false;Assert-R15BeforeCaseFacts $v} $true
Check 'old-pin-changed-rejected' {$v=Copy-Value $facts;$v.oldPins[0].match=$false;Assert-R15BeforeCaseFacts $v} $true
Check 'old-evidence-changed-rejected' {$v=Copy-Value $facts;$v.protectedEvidence[0].match=$false;Assert-R15BeforeCaseFacts $v} $true
Check 'old-case-changed-rejected' {$v=Copy-Value $facts;$v.preservedCases[0].pass=$false;Assert-R15BeforeCaseFacts $v} $true
Check 'elevated-rejected' {$v=Copy-Value $context;$v.elevated=$true;Assert-R15BeforeCaseContext $v} $true
Check 'ps7-rejected' {$v=Copy-Value $context;$v.psVersion='7.5.0';Assert-R15BeforeCaseContext $v} $true
Check 'mta-rejected' {$v=Copy-Value $context;$v.apartment='MTA';Assert-R15BeforeCaseContext $v} $true
Check 'executionpolicy-flag-rejected' {$v=Copy-Value $context;$v.commandLine=$v.commandLine.Replace('-NoProfile','-ExecutionPolicy Bypass -NoProfile');Assert-R15BeforeCaseContext $v} $true
Check 'process-env-policy-rejected' {$v=Copy-Value $context;$v.processPolicy='Bypass';Assert-R15BeforeCaseContext $v} $true
Check 'scope-policy-changed-rejected' {$v=Copy-Value $context;$v.policyList[0].policy='RemoteSigned';Assert-R15BeforeCaseContext $v} $true
$text=[IO.File]::ReadAllText($script)
if($text-match'(?im)^\s*(?:Remove-Item|Move-Item|Stop-Process|Set-ExecutionPolicy|Start-Process|Register-ScheduledTask)\b'-or$text-match'Get-R15BoundState'){throw 'FORBIDDEN_OR_UNBOUND_RUNTIME_CALL'}
$data=[ordered]@{kind='LOCAL_PURE_GUARD_AND_SYNTAX_TEST_ONLY';guestExecuted=$false;scriptSha256=(Get-FileHash -LiteralPath $script -Algorithm SHA256).Hash.ToLowerInvariant();passed=$results.Count;failed=0;parserErrors=0;tests=$results}
$out=Join-Path $prep 'before-case-guard-tests-02.json';$b=[Text.UTF8Encoding]::new($false).GetBytes(($data|ConvertTo-Json -Depth 10));$s=[IO.File]::Open($out,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$s.Write($b,0,$b.Length)}finally{$s.Dispose()}
$data|Select-Object kind,passed,failed,parserErrors,scriptSha256
