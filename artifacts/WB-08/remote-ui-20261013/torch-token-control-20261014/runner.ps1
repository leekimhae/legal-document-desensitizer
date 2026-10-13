param([switch]$DefinitionsOnly)
$ErrorActionPreference='Stop'
$fixedTarget='C:\Users\T\Desktop\WB08验收\法律文书脱敏助手-便携版'
$fixedSource='e51b9c7b851629e024192df327c85ce16019ff7a'
$targetRows=@(
 @{path='python-core/desensitizer_core/sidecar_worker.py';bytes=136453;sha256='f661210d16604856f5870a41b7dd209cc15c8e703d6cdd6d2ed5f55c84823acc'},
 @{path='python-core/desensitizer_core/mineru_worker.py';bytes=12203;sha256='a1948c957fd8da9114dabffffd3e8172b7e61dca87ce74ce9cc96318b18a129e'},
 @{path='python-core/desensitizer_core/stdio_runtime.py';bytes=2556;sha256='bef7e5435c65be6875f7b5d24867fedf11f72de415bf55dc2153d4ddf9a57072'},
 @{path='out/native/SidecarHost.exe';bytes=77824;sha256='e52aa109d4d7d0f9994bf3a032df2c757c6d1ec6173bff8a56ae1a4ae678d406'},
 @{path='out/native/MineruHost.exe';bytes=66560;sha256='8685c37ae3c9cf343d92b8a91a13c4bd136eaaf6c4c865c40eaa6e4658f2b8ea'},
 @{path='便携清单.json';bytes=7230776;sha256='99b1b9a865b9ac2ebf4ae3f72f8b6667c6edf18fe7859f3eec38cbf7e058c7ad'}
)
$torchRows=@(
 @{path='.runtime/mineru-3.4.5-cpu/packages/torch/__init__.py';bytes=109848;sha256='51f02753e29e0fcedd4250bc54c66435a7f9903b0603778b585d4b2ffa79f6be'},
 @{path='.runtime/mineru-3.4.5-cpu/packages/torch/lib/c10.dll';bytes=1081344;sha256='7871e7c40fb907c75ab8a26e8fd243d58c2664965b9a768adad348dc5b090f86'},
 @{path='.runtime/mineru-3.4.5-cpu/packages/torch/lib/libiomp5md.dll';bytes=1614192;sha256='d41a71c38f627a95748596820ab380135dcccc4ceecd6fe7d4e247d015bf55a4'},
 @{path='.runtime/mineru-3.4.5-cpu/packages/torch/lib/libiompstubs5md.dll';bytes=43888;sha256='137dd44f652a926eb540861994c58ea24ebfbf6b45886ac964a68c5742549c47'},
 @{path='.runtime/mineru-3.4.5-cpu/packages/torch/lib/shm.dll';bytes=15360;sha256='4802d8bfa8af83222ef8e0116c2258c617e56668c0415dd33b8f545fd2e884fa'},
 @{path='.runtime/mineru-3.4.5-cpu/packages/torch/lib/torch_cpu.dll';bytes=264942080;sha256='78542eb53af452d841b1b24645f90d25009679731c745e4357ae39c8d312eab7'},
 @{path='.runtime/mineru-3.4.5-cpu/packages/torch/lib/torch_global_deps.dll';bytes=9728;sha256='eb2389594aca849a9cc9a1d3af4acbb7ea2dbbacb3d50d887aa2d6b68ddb408d'},
 @{path='.runtime/mineru-3.4.5-cpu/packages/torch/lib/torch_python.dll';bytes=18705920;sha256='cedb370caeaabd220509c5a163645db214cbe3fe303fe5296afbbc1b86abc92f'},
 @{path='.runtime/mineru-3.4.5-cpu/packages/torch/lib/torch.dll';bytes=9728;sha256='7aeee15bac02856902d3f0709d22fbbee668cb05dffd3f347939962ecb93dcbd'},
 @{path='.runtime/mineru-3.4.5-cpu/packages/torch/lib/uv.dll';bytes=195072;sha256='fa569e682fc5fb7a8eb94c6829af9f30a569748dbbc6bce39735d48bc960bcf8'}
)
function Assert-ProbePlain([string]$Path){
 $p=[IO.Path]::GetFullPath($Path)
 while($p){if(Test-Path -LiteralPath $p){if((Get-Item -LiteralPath $p -Force).Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'PATH_REPARSE'}};$parent=[IO.Path]::GetDirectoryName($p);if($parent-eq$p){break};$p=$parent}
}
function Get-ProbeHash([string]$Path){$s=[IO.File]::OpenRead($Path);$a=[Security.Cryptography.SHA256]::Create();try{return ([BitConverter]::ToString($a.ComputeHash($s))).Replace('-','').ToLowerInvariant()}finally{$a.Dispose();$s.Dispose()}}
function Assert-ProbeFile([string]$Path,$Row){Assert-ProbePlain $Path;if(-not(Test-Path -LiteralPath $Path -PathType Leaf)-or(Get-Item -LiteralPath $Path).Length-ne$Row.bytes-or(Get-ProbeHash $Path)-cne$Row.sha256){throw 'FILE_IDENTITY'}}
function Assert-ProbeRows($Actual,$Expected){
 if(@($Actual).Count-ne@($Expected).Count){throw 'CONTRACT_INVALID'};$seen=@{}
 foreach($row in $Actual){$match=@($Expected|Where-Object path -ceq $row.path);if($match.Count-ne1-or$seen.ContainsKey($row.path)-or$row.bytes-ne$match[0].bytes-or$row.sha256-cne$match[0].sha256){throw 'CONTRACT_INVALID'};$seen[$row.path]=$true}
}
function Assert-ProbeAccount{
 $id=$null;$base=$null;$key=$null
 try{
  $id=[Security.Principal.WindowsIdentity]::GetCurrent();$base=[Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine,[Microsoft.Win32.RegistryView]::Registry64)
  $key=$base.OpenSubKey(('SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\'+$id.User.Value),$false);if($null-eq$key){throw 'ACCOUNT_SCOPE'}
  $value=$key.GetValue('ProfileImagePath',$null,[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames);if($value-isnot[string]){throw 'ACCOUNT_SCOPE'}
  $profile=[IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($value)).TrimEnd('\')
  if(-not[StringComparer]::OrdinalIgnoreCase.Equals($profile,'C:\Users\T')){throw 'ACCOUNT_SCOPE'}
  foreach($p in @($env:LOCALAPPDATA,[Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData))){if($p-notmatch'^[A-Za-z]:\\'-or-not[StringComparer]::OrdinalIgnoreCase.Equals([IO.Path]::GetFullPath($p).TrimEnd('\'),'C:\Users\T\AppData\Local')){throw 'ACCOUNT_SCOPE'}}
  Assert-ProbePlain $profile;Assert-ProbePlain 'C:\Users\T\AppData\Local'
 }catch{throw 'ACCOUNT_SCOPE'}finally{if($key){$key.Dispose()};if($base){$base.Dispose()};if($id){$id.Dispose()}}
}
function Assert-ProbeProcessRows([object[]]$Rows,[string]$Target,[string]$Helper){
 foreach($row in $Rows){if([string]::IsNullOrWhiteSpace($row.ExecutablePath)-or$row.ExecutablePath-notmatch'^[A-Za-z]:\\'){throw 'PROCESS_UNVERIFIED'}
  try{$p=[IO.Path]::GetFullPath($row.ExecutablePath)}catch{throw 'PROCESS_UNVERIFIED'}
  if($row.Name-ieq'TorchTokenControlHost.exe'-or$row.Name-ieq'TorchProbeHost.exe'-or$row.Name-ieq'MineruProbeHost.exe'-or$p.StartsWith($Target+'\',[StringComparison]::OrdinalIgnoreCase)-or$p.StartsWith($Helper+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'PROCESS_LIVE'}
 }
}
function Assert-ProbeProcesses([string]$Target,[string]$Helper){$rows=@(Get-CimInstance Win32_Process -Filter "Name='electron.exe' OR Name='python.exe' OR Name='SidecarHost.exe' OR Name='MineruHost.exe' OR Name='TorchTokenControlHost.exe' OR Name='TorchProbeHost.exe' OR Name='MineruProbeHost.exe' OR Name='PathBroker.exe' OR Name='SecretPrompt.exe'");Assert-ProbeProcessRows $rows $Target $Helper}
function Assert-ProbeOwned([string]$Helper,[string]$Owned,[string]$RunId){
 if($RunId-cnotmatch'^[a-f0-9]{32}$'-or-not[StringComparer]::OrdinalIgnoreCase.Equals([IO.Path]::GetDirectoryName($Owned),$Helper)-or[IO.Path]::GetFileName($Owned)-cne('owned-run-'+$RunId)){throw 'OWNED_SCOPE'};Assert-ProbePlain $Owned
}
function Assert-ProbeRecoveryJournal([object[]]$Rows,[string]$JobId){
 if($Rows.Count-ne1-or$Rows[0].Name-cne($JobId+'.sidecar.json')-or$Rows[0].PSIsContainer){throw 'RECOVERY_JOURNAL_SCOPE'}
}
function Get-ProbeMutexName([string]$Target){
 $algorithm=[Security.Cryptography.SHA256]::Create();try{$key=([BitConverter]::ToString($algorithm.ComputeHash([Text.Encoding]::UTF8.GetBytes($Target.ToUpperInvariant())))).Replace('-','');return 'Local\CaseRedactor.WB08.TorchTokenControl.'+$key}finally{$algorithm.Dispose()}
}
function Test-ProbeTorchPass($Operation,[bool]$OwnedCleanup){
 return $OwnedCleanup-and$Operation-and$Operation.metadata-and$Operation.metadata.status-ceq'completed'-and$Operation.metadata.stage-ceq'torch-imported'-and$Operation.metadata.torchImported-eq$true-and$Operation.metadata.initializationCompleted-eq$false-and$Operation.metadata.productionReady-eq$false-and$Operation.workerExitCode-eq0-and$Operation.workerStderrBytes-eq0-and$Operation.nativeCleaned-eq$true-and$Operation.hostExited-eq$true-and$Operation.hostExitCode-eq0-and$Operation.controllerStderrBytes-eq0-and$null-eq$Operation.operationCode-and$null-eq$Operation.nativeFailureCode-and$null-eq$Operation.cleanupCode-and$Operation.timeoutTerminationAttempted-eq$false-and$Operation.treeReaped-eq$true-and$Operation.nativeParentIntegrityVerified-eq$true-and$Operation.nativeTokenVerified-eq$true-and$Operation.sameUserVerified-eq$true-and$Operation.appContainer-eq$false-and$Operation.inJob-eq$true-and$Operation.isElevated-eq$false-and$Operation.metadata.control.appContainer-eq$false-and$Operation.metadata.control.inJob-eq$true-and$Operation.metadata.control.isElevated-eq$false-and$Operation.metadata.control.pythonNetworkGuardInstalled-eq$true
}
function Assert-ProbeHelperScope([string]$Helper,[string]$Target){
 if(-not$Helper.StartsWith('C:\Users\T\Desktop\',[StringComparison]::OrdinalIgnoreCase)-or[StringComparer]::OrdinalIgnoreCase.Equals($Helper,$Target)-or$Helper.StartsWith($Target+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'HELPER_SCOPE'}
}
function Write-ProbeReceipt([string]$Path,$Value){Assert-ProbePlain $Path;$json=$Value|ConvertTo-Json -Depth 18;[IO.File]::WriteAllText($Path,$json,[Text.UTF8Encoding]::new($false))}
if($DefinitionsOnly){return}
$helper=if($env:WB08_TOKEN_CONTROL_DIR){[IO.Path]::GetFullPath($env:WB08_TOKEN_CONTROL_DIR).TrimEnd('\')}else{[IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\')}
$runId=[Guid]::NewGuid().ToString('N');$jobId=[Guid]::NewGuid().ToString();$owned=Join-Path $helper ('owned-run-'+$runId);$recovery=Join-Path $owned 'recovery'
$reportPath=Join-Path $helper ('WB08-torch-token-control-'+$runId+'.json')
$report=[ordered]@{schemaVersion=1;purpose='WB08TorchTokenControl';diagnosticVersion='v1';controlMode='ordinary-token';guardSkippedReason='NORMAL_TOKEN_CONTROL';integrityAuthority='native-parent-original-13pins-and-full-tree';originalOfflineGuardFullyExecuted=$false;appContainerGuardExecuted=$false;runtimeVerifierExecuted=$false;osNetworkPrecheckExecuted=$false;osNetworkIsolationVerified=$false;osPathIsolationVerified=$false;strictSingleVariableComparison=$false;runId=$runId;jobId=$jobId;atUtc=[DateTime]::UtcNow.ToString('o');status='not-completed';stage='PREFLIGHT';failureCode=$null;accountScopeVerified=$false;targetIdentityVerified=$false;contractSha256=$null;productSourceCommit=$fixedSource;caseAccessed=$false;runtimeCopied=$false;modelInstalled=$false;productModified=$false;originalRuntimeAclMayHaveChanged=$false;operation=$null;recovery=$null;torchImportPassed=$false;originalInitializationPassed=$false;instrumentation='ctypes-kernel32-one-call-forwarder';profileAbsent=$null;ownedRecoveryEmpty=$null;ownedRootRemoved=$false;ownedCleanupVerified=$false;globalCleanupVerified=$false;baselineAccessEqual=$null;functionalAcceptance=$false;cleanEnvironmentVerified=$false;distributionAllowed=$false;productionReady=$false;limitation='Ordinary non-elevated user token and original Job; native parent integrity verified before resume. Original AppContainer guard/runtime verifier/OS network precheck skipped. Private AST tail retains Python audit/env/sys.path only. This does not establish OS network/path isolation or strict single-variable causality. Torch import only; no original initialization, model, material or GUI acceptance.'}
$contract=$null;$loaded=$false;$mutex=$null;$locked=$false;$exit=1
try{
 Write-Host 'Phase: preflight'
 Assert-ProbePlain $helper;Assert-ProbeHelperScope $helper $fixedTarget;if(-not(Test-Path -LiteralPath $helper -PathType Container)){throw 'HELPER_SCOPE'}
 Assert-ProbeAccount;$report.accountScopeVerified=$true;Assert-ProbePlain $fixedTarget
 $contractFile=Join-Path $helper 'probe-contract.json';Assert-ProbePlain $contractFile
 if(-not(Test-Path -LiteralPath $contractFile -PathType Leaf)-or(Get-Item -LiteralPath $contractFile).Length-gt32768){throw 'CONTRACT_INVALID'}
 $contract=Get-Content -LiteralPath $contractFile -Raw -Encoding UTF8|ConvertFrom-Json
 if($contract.schemaVersion-ne1-or$contract.purpose-cne'WB08TorchTokenControl'-or$contract.diagnosticVersion-cne'v1'-or$contract.controlMode-cne'ordinary-token'-or$contract.guardSkippedReason-cne'NORMAL_TOKEN_CONTROL'-or$contract.integrityAuthority-cne'native-parent-original-13pins-and-full-tree'-or$contract.originalOfflineGuardFullyExecuted-ne$false-or$contract.osNetworkIsolationVerified-ne$false-or$contract.osPathIsolationVerified-ne$false-or$contract.strictSingleVariableComparison-ne$false-or$contract.productSourceCommit-cne$fixedSource-or$contract.baseZipSha256-cne'70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9'-or$contract.adapterSha256-cne'c774ca534a587cadab833a9cbe733f6ac2d579cb1bf73bc3cb9a401bc21f9d86'-or$contract.functionalAcceptance-ne$false-or$contract.productionReady-ne$false-or$contract.distributionAllowed-ne$false){throw 'CONTRACT_INVALID'}
 Assert-ProbeRows $contract.target $targetRows
 foreach($row in $targetRows){Assert-ProbeFile (Join-Path $fixedTarget $row.path) $row}
 $pinPaths=@('references/mineru/runtime-lock.json','references/mineru/advisory-policy.json','references/mineru/vulnerability-review.json','python-core/desensitizer_core/mineru_worker.py','python-core/desensitizer_core/mineru_adapter.py','python-core/desensitizer_core/mineru_ocr.py','python-core/desensitizer_core/sidecar_worker.py','python-core/desensitizer_core/stdio_runtime.py','python-core/desensitizer_core/ocr_quality.py','python-core/desensitizer_core/mineru_scored.py','references/mineru/ocr-policy.json','tools/mineru/integrity.py','tools/mineru/model_policy.py')
 if(@($contract.productPins).Count-ne13-or@(Compare-Object $pinPaths @($contract.productPins.path)).Count){throw 'CONTRACT_INVALID'}
 foreach($row in $contract.productPins){if($row.sha256-cnotmatch'^[a-f0-9]{64}$'-or$row.bytes-lt1-or$row.bytes-gt16777216){throw 'CONTRACT_INVALID'};Assert-ProbeFile (Join-Path $fixedTarget $row.path) $row}
 $assets=@('TorchTokenControlHost.exe','ProbeController.dll','torch-token-control.py','runner.ps1','run-probe.cmd','README.txt','ProbeMetadata.cs','ProbeController.cs','TorchTokenControlHost.cs','MineruIntegrity.cs')
 if(@($contract.assets).Count-ne10-or@(Compare-Object $assets @($contract.assets.path)).Count){throw 'CONTRACT_INVALID'}
 foreach($row in $contract.assets){if($assets-cnotcontains$row.path-or$row.sha256-cnotmatch'^[a-f0-9]{64}$'-or$row.bytes-lt1-or$row.bytes-gt1048576){throw 'CONTRACT_INVALID'};Assert-ProbeFile (Join-Path $helper $row.path) $row}
 Assert-ProbeRows $contract.torchPins $torchRows;foreach($row in $torchRows){Assert-ProbeFile (Join-Path $fixedTarget $row.path) $row}
 $report.contractSha256=Get-ProbeHash $contractFile;$report.targetIdentityVerified=$true
 Assert-ProbeProcesses $fixedTarget $helper
 $mutex=New-Object Threading.Mutex($false,(Get-ProbeMutexName $fixedTarget));try{$locked=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$locked=$true};if(-not$locked){throw 'PROBE_BUSY'}
 Assert-ProbeOwned $helper $owned $runId;if(Test-Path -LiteralPath $owned){throw 'OWNED_EXISTS'};$null=[IO.Directory]::CreateDirectory($recovery);Assert-ProbePlain $recovery
 Write-ProbeReceipt (Join-Path $helper ('WB08-torch-token-control-intent-'+$runId+'.json')) ([ordered]@{schemaVersion=1;purpose='WB08TorchTokenControlIntent';runId=$runId;jobId=$jobId;productSourceCommit=$fixedSource;contractSha256=$report.contractSha256;caseAccessed=$false})
 Add-Type -LiteralPath (Join-Path $helper 'ProbeController.dll');$loaded=$true;$report.stage='NATIVE_TORCH_IMPORT';$report.originalRuntimeAclMayHaveChanged=$true
 $report.operation=[Wb08Probe.ProbeController]::Run((Join-Path $helper 'TorchTokenControlHost.exe'),$fixedTarget,$recovery,$jobId)
 $report.status=if($report.operation.metadata){'metadata-collected'}else{'metadata-unavailable'}
 if($report.operation.operationCode){$report.failureCode=$report.operation.operationCode}
 $exit=if($report.operation.metadata){0}else{1}
}catch{
 $allowed=@('PATH_REPARSE','FILE_IDENTITY','CONTRACT_INVALID','ACCOUNT_SCOPE','HELPER_SCOPE','PROCESS_UNVERIFIED','PROCESS_LIVE','OWNED_SCOPE','OWNED_EXISTS','PROBE_BUSY')
 $report.failureCode=if($allowed-ccontains$_.Exception.Message){$_.Exception.Message}else{'PROBE_CONTROLLER_FAILURE'};$report.status='stopped';$exit=1
}finally{
 try{
  if($loaded-and(Test-Path -LiteralPath $recovery)){
   Assert-ProbeOwned $helper $owned $runId;Assert-ProbePlain $recovery
   $journalRows=@(Get-ChildItem -LiteralPath $recovery -Force)
   if($report.operation-and$report.operation.hostExited-and$journalRows.Count){Assert-ProbeRecoveryJournal $journalRows $jobId;Write-Host 'Phase: owned-recovery';$report.recovery=[Wb08Probe.ProbeController]::Recover((Join-Path $helper 'TorchTokenControlHost.exe'),$fixedTarget,$recovery)}
   $report.profileAbsent=[Wb08Probe.ProbeController]::ProfileAbsent($jobId)
   $report.ownedRecoveryEmpty=@(Get-ChildItem -LiteralPath $recovery -Force).Count-eq0
   $nativeGone=$report.operation-and$report.operation.hostExited
   $sidAbsent=$report.operation-and$report.operation.ownedSidAceAbsent-eq$true
   if($report.recovery){$nativeGone=$nativeGone-and$report.recovery.hostExited;$sidAbsent=$report.recovery.ownedSidAceAbsent-eq$true}
   if($nativeGone-and$sidAbsent-and$report.profileAbsent-and$report.ownedRecoveryEmpty){
    if(@(Get-ChildItem -LiteralPath $owned -Force).Count-ne1){throw 'OWNED_SCOPE'}
    [IO.Directory]::Delete($recovery,$false);[IO.Directory]::Delete($owned,$false);$report.ownedRootRemoved=-not(Test-Path -LiteralPath $owned);$report.ownedCleanupVerified=$report.ownedRootRemoved
   }
  }
 }catch{if(-not$report.failureCode){$report.failureCode='OWNED_CLEANUP_UNVERIFIED'}}
 $report.torchImportPassed=Test-ProbeTorchPass $report.operation $report.ownedCleanupVerified
 if($report.operation-and$report.operation.metadata-and$report.operation.metadata.status-ceq'running'){$exit=1;if(-not$report.failureCode){$report.failureCode='TORCH_IMPORT_INCOMPLETE'}}
 if($report.originalRuntimeAclMayHaveChanged-and-not$report.ownedCleanupVerified){$exit=1;if(-not$report.failureCode){$report.failureCode='OWNED_CLEANUP_UNVERIFIED'}}
 if($locked){$mutex.ReleaseMutex()};if($mutex){$mutex.Dispose()}
 try{Write-ProbeReceipt $reportPath $report;Write-Host ('Receipt: '+[IO.Path]::GetFileName($reportPath))}catch{Write-Host 'Stopped: receipt write failed';$exit=1}
 if($exit-eq0){Write-Host 'Diagnostic metadata collected. This is not functional acceptance.'}else{Write-Host 'Stopped or incomplete. Send the receipt; do not repeat the probe.'}
}
exit $exit
