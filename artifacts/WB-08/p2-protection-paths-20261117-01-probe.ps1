param([Parameter(Mandatory=$true)][string]$Base,[Parameter(Mandatory=$true)][string]$Prefix)

function Get-P2PathProbeSafeError($Record,[string]$Stage){
 $e=$Record.Exception;if($null-eq$e-and$Record-is[Exception]){$e=$Record}
 for($i=0;$i-lt8-and$null-ne$e.InnerException;$i++){$e=$e.InnerException}
 [pscustomobject]@{stage=$Stage;code='PATH_PROBE_UNAVAILABLE';errorType=$(if($null-ne$e){$e.GetType().FullName}else{$null});hresult=$(if($null-ne$e){$e.HResult}else{$null});nativeErrorCode=$(if($e-is[ComponentModel.Win32Exception]){$e.NativeErrorCode}else{$null})}
}
function Get-P2PathProbeContext {
 $ErrorActionPreference='Stop';$identity=$null;$process=$null
 try{$identity=[Security.Principal.WindowsIdentity]::GetCurrent();$name=$identity.Name;$principal=[Security.Principal.WindowsPrincipal]::new($identity);$elevated=$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator);$process=[Diagnostics.Process]::GetCurrentProcess();$session=[int]$process.SessionId}
 finally{try{if($null-ne$process){$process.Dispose()}}finally{if($null-ne$identity){$identity.Dispose()}}}
 [pscustomobject]@{identity=$name;session=$session;elevated=$elevated;psVersion=$PSVersionTable.PSVersion.ToString();apartment=[Threading.Thread]::CurrentThread.GetApartmentState().ToString();effectivePolicy=(Get-ExecutionPolicy).ToString();processPolicy=$env:PSExecutionPolicyPreference;scopes=@(Get-ExecutionPolicy -List|ForEach-Object{[pscustomobject]@{scope=$_.Scope.ToString();policy=$_.ExecutionPolicy.ToString()}})}
}
function Copy-P2PathProbeContext($Context){
 $safe=[ordered]@{};foreach($name in @('identity','session','elevated','psVersion','apartment','effectivePolicy','processPolicy','scopes')){$safe[$name]=Read-P2ProtectionPathProperty $Context $name}
 if($safe.identity-isnot[string]-or$safe.identity-cne'DESKTOP-NTBK127\小李'-or$safe.session-isnot[int]-or$safe.session-ne1-or$safe.elevated-isnot[bool]-or$safe.elevated-or$safe.psVersion-isnot[string]-or$safe.psVersion-cnotmatch'^5\.1\.'-or$safe.apartment-isnot[string]-or$safe.apartment-cne'STA'-or$safe.effectivePolicy-isnot[string]-or$safe.effectivePolicy-cne'Restricted'-or$null-ne$safe.processPolicy-or$safe.scopes-isnot[array]-or$safe.scopes.Count-ne5){throw 'P2_PATH_ORDINARY_CONTEXT_REQUIRED'}
 $seen=@{};$scopes=@(foreach($scope in $safe.scopes){$name=Read-P2ProtectionPathProperty $scope 'scope';$policy=Read-P2ProtectionPathProperty $scope 'policy';if($name-isnot[string]-or$name-cnotin@('MachinePolicy','UserPolicy','Process','CurrentUser','LocalMachine')-or$seen.ContainsKey($name)-or$policy-isnot[string]-or$policy-cne'Undefined'){throw 'P2_PATH_ORIGINAL_POLICY_REQUIRED'};$seen[$name]=$true;[pscustomobject]@{scope=$name;policy=$policy}})
 $safe.scopes=$scopes;[pscustomobject]$safe
}
function Get-P2PathProbeRowsSha($Rows){
 $text=[Text.StringBuilder]::new()
 foreach($row in $Rows){if($row.path-match'[\r\n\t]'){throw 'P2_PATH_DELIMITER_FORBIDDEN'};$null=$text.Append(([string]$row.index)+"`t"+$row.group+"`t"+([string]$row.groupIndex)+"`t"+$row.expectedType+"`t"+$row.path+"`n")}
 $hash=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($hash.ComputeHash([Text.UTF8Encoding]::new($false).GetBytes($text.ToString())))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}
}
function Invoke-P2ProtectionPathEntry($ProbeInput,[scriptblock]$ContextProvider=$null,[scriptblock]$ReadItem=$null){
 $ErrorActionPreference='Stop';$stage='INPUT'
 $r=[ordered]@{schemaVersion=1;kind='WB08_P2_PROTECTION_PATH_MEASUREMENT';measurement='p2-protection-paths-20261117-01';sourceRun='p2-readiness-diag-20261117-04';sourceConfigSha256='fd94257e9f8479dd083c904986532b7facc2e82917ab37d05ecd06f55a555ee2';status='BLOCKED';context=$null;measurements=0;productStarts=0;uiaSamples=0;directoryChanges=$false;error=$null;data=$null;startedUtc=[DateTime]::UtcNow.ToString('o');completedUtc=$null;nextP2Allowed=$false;nextStageAllowed=$false}
 try{
  if((Read-P2ProtectionPathProperty $ProbeInput 'schemaVersion')-ne1-or(Read-P2ProtectionPathProperty $ProbeInput 'kind')-cne'WB08_P2_FIXED_PROTECTION_PATHS'-or(Read-P2ProtectionPathProperty $ProbeInput 'measurement')-cne$r.measurement-or(Read-P2ProtectionPathProperty $ProbeInput 'sourceRun')-cne$r.sourceRun-or(Read-P2ProtectionPathProperty $ProbeInput 'sourceConfigSha256')-cne$r.sourceConfigSha256){throw 'P2_PATH_INPUT_BINDING'}
  $counts=Read-P2ProtectionPathProperty $ProbeInput 'counts';foreach($pair in @(@('directory',197),@('file',651),@('installPin',5),@('additionalRoot',12))){$value=Read-P2ProtectionPathProperty $counts $pair[0];if(($value-isnot[int]-and$value-isnot[long])-or$value-ne$pair[1]){throw 'P2_PATH_INPUT_COUNTS'}}
  $rows=Copy-P2ProtectionPathRows (Read-P2ProtectionPathProperty $ProbeInput 'items')
  if((Get-P2PathProbeRowsSha $rows)-cne'd815af4ca39f975286b589731514f53932a6739fb149c00c8b2da32189d2e310'){throw 'P2_PATH_FIXED_ROWS_DIFFER'}
  $stage='CONTEXT';if($null-eq$ContextProvider){$ContextProvider={Get-P2PathProbeContext}};$r.context=Copy-P2PathProbeContext (& $ContextProvider)
  $stage='PATH_METADATA';$r.measurements=1;$r.data=Invoke-P2ProtectionPathMeasurement $rows $ReadItem;$r.status='COMPLETED'
 }catch{$r.error=Get-P2PathProbeSafeError $_ $stage}
 $r.completedUtc=[DateTime]::UtcNow.ToString('o');[pscustomobject]$r
}
function Assert-P2PathProbeBase([string]$Directory,[string]$Name){
 if($Directory-cne'C:\Users\Public\Documents\WB08-Acceptance\tool-checks'-or$Name-cne'p2-protection-paths-20261117-01'){throw 'P2_PATH_PROBE_SCOPE'}
 $item=Get-Item -LiteralPath $Directory -Force -ErrorAction Stop
 if(!$item.PSIsContainer){throw 'P2_PATH_BASE_DIRECTORY_REQUIRED'}
 while($null-ne$item){if($item.Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'P2_PATH_BASE_REPARSE'};$item=$item.Parent}
}
function Write-P2PathProbeNewJson([string]$Path,$Value){
 $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($Value|ConvertTo-Json -Depth 16));$file=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 try{$file.Write($bytes,0,$bytes.Length);$file.Flush($true)}finally{$file.Dispose()}
}

$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
Assert-P2PathProbeBase $Base $Prefix
$manifestPath=Join-Path $Base ($Prefix+'-manifest.json');$manifest=[IO.File]::ReadAllText($manifestPath,[Text.UTF8Encoding]::new($false,$true))|ConvertFrom-Json
if($manifest.schemaVersion-ne1-or$manifest.kind-cne'WB08_P2_PATH_METADATA_MANIFEST'-or$manifest.measurement-cne$Prefix-or$manifest.sourceRun-cne'p2-readiness-diag-20261117-04'-or$manifest.sourceConfigSha256-cne'fd94257e9f8479dd083c904986532b7facc2e82917ab37d05ecd06f55a555ee2'-or$manifest.files-isnot[array]-or$manifest.files.Count-ne3){throw 'P2_PATH_MANIFEST_BINDING'}
$allowed=@(($Prefix+'-paths.json'),($Prefix+'-collector.ps1'),($Prefix+'-probe.ps1'));$seen=@{}
foreach($pin in $manifest.files){if($pin.name-cnotin$allowed-or$seen.ContainsKey($pin.name)-or$pin.sha256-cnotmatch'^[a-f0-9]{64}$'){throw 'P2_PATH_MANIFEST_MEMBER'};$seen[$pin.name]=$true;$path=Join-Path $Base $pin.name;$item=Get-Item -LiteralPath $path -Force -ErrorAction Stop;if($item.PSIsContainer-or($item.Attributes-band[IO.FileAttributes]::ReparsePoint)-or$item.Length-ne$pin.bytes-or(Get-FileHash -LiteralPath $path -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()-cne$pin.sha256){throw 'P2_PATH_SOURCE_PIN'}}
$collectorPath=Join-Path $Base ($Prefix+'-collector.ps1');$tokens=$null;$parseErrors=$null;$source=[IO.File]::ReadAllText($collectorPath,[Text.UTF8Encoding]::new($false,$true));$ast=[Management.Automation.Language.Parser]::ParseInput($source,[ref]$tokens,[ref]$parseErrors)
if($parseErrors.Count-or@($ast.EndBlock.Statements|Where-Object{$_-isnot[Management.Automation.Language.FunctionDefinitionAst]}).Count){throw 'P2_PATH_COLLECTOR_DEFINITIONS_ONLY'}
. ([scriptblock]::Create($source))
$probeInput=[IO.File]::ReadAllText((Join-Path $Base ($Prefix+'-paths.json')),[Text.UTF8Encoding]::new($false,$true))|ConvertFrom-Json
$claim=Join-Path $Base ($Prefix+'-measurement.claim.json')
Write-P2PathProbeNewJson $claim ([ordered]@{measurement=$Prefix;role='PATH_METADATA_ONLY_NOT_A_P2_RUN';utc=[DateTime]::UtcNow.ToString('o');maxMeasurements=1;productStarts=0;uiaSamples=0})
$result=Invoke-P2ProtectionPathEntry $probeInput
Write-P2PathProbeNewJson (Join-Path $Base ($Prefix+'-result.json')) $result
