param([Parameter(Mandatory=$true)][string]$Root)
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'

function Get-P2Sha([byte[]]$Bytes){$h=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($h.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}}
function Assert-P2Plain([string]$Path){
 $item=Get-Item -LiteralPath $Path -Force -ErrorAction Stop;$first=$item
 while($null-ne$item){if($item.Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'P2_REPARSE_FORBIDDEN'};$item=if($item.PSIsContainer){$item.Parent}else{$item.Directory}}
 $first
}
function Get-P2FilePin([string]$Path){
 $a=Assert-P2Plain $Path;if($a.PSIsContainer){throw 'P2_FILE_REQUIRED'}
 $f=[IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
 try{$bytes=New-Object byte[] $f.Length;$read=0;while($read-lt$bytes.Length){$n=$f.Read($bytes,$read,$bytes.Length-$read);if($n-le0){throw 'P2_FILE_SHORT_READ'};$read+=$n};$after=Get-Item -LiteralPath $Path -Force
  if($f.Length-ne$bytes.Length-or$after.Length-ne$a.Length-or$after.LastWriteTimeUtc.Ticks-ne$a.LastWriteTimeUtc.Ticks){throw 'P2_FILE_CHANGED_DURING_READ'}
  [pscustomobject]@{path=$Path;bytes=$bytes.Length;sha256=(Get-P2Sha $bytes)}
 }finally{$f.Dispose()}
}
function Read-P2Json([string]$Path){$null=Assert-P2Plain $Path;([Text.UTF8Encoding]::new($false,$true)).GetString([IO.File]::ReadAllBytes($Path)).TrimStart([char]0xfeff)|ConvertFrom-Json}
function Write-P2NewJson([string]$Path,$Value){
 $null=Assert-P2Plain ([IO.Path]::GetDirectoryName($Path));$b=[Text.UTF8Encoding]::new($false).GetBytes(($Value|ConvertTo-Json -Depth 64))
 $f=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$f.Write($b,0,$b.Length);$f.Flush($true)}finally{$f.Dispose()}
}
function Get-P2SafeError($Record,[string]$Stage){
 $e=$Record.Exception;while($null-ne$e.InnerException){$e=$e.InnerException}
 $code=if($Record.Exception.Message-cmatch'^P2_[A-Z0-9_]+$'){$Record.Exception.Message}else{'P2_OPERATION_UNAVAILABLE'}
 [ordered]@{stage=$Stage;code=$code;type=$e.GetType().FullName;hresult=$e.HResult}
}
function Assert-P2Manifest([string]$Directory){
 $rootItem=Assert-P2Plain $Directory;if(!$rootItem.PSIsContainer){throw 'P2_ROOT_DIRECTORY_REQUIRED'}
 $actual=@(Get-ChildItem -LiteralPath $Directory -Force -ErrorAction Stop)
 $dependencies=@('config.json','diagnose.ps1','readiness.ps1','driver.mjs','prepare.mjs','transport.mjs');$expected=@($dependencies)+@('manifest.json')
 if($actual.Count-ne7-or@($actual|Where-Object{$_.PSIsContainer-or$_.Name-cnotin$expected}).Count){throw 'P2_INITIAL_ROOT_COLLISION'}
 foreach($i in $actual){$null=Assert-P2Plain $i.FullName}
 $m=Read-P2Json (Join-Path $Directory 'manifest.json')
 if($m.kind-cne'WB08_P2_TOOL_MANIFEST'-or$m.run-cne'p2-readiness-diag-20261117-02'-or@($m.files).Count-ne6){throw 'P2_MANIFEST_SCHEMA'}
 $seen=@{};$pins=@(foreach($row in $m.files){
  if($row.name-cnotin$dependencies-or$seen.ContainsKey($row.name.ToLowerInvariant())-or$row.sha256-cnotmatch'^[a-f0-9]{64}$'-or($row.bytes-isnot[int]-and$row.bytes-isnot[long])-or$row.bytes-lt0){throw 'P2_MANIFEST_CLOSURE'}
  $seen[$row.name.ToLowerInvariant()]=$true;$pin=Get-P2FilePin (Join-Path $Directory $row.name)
  if($pin.bytes-ne$row.bytes-or$pin.sha256-cne$row.sha256){throw 'P2_MANIFEST_PIN_CHANGED'}
  [ordered]@{name=$row.name;bytes=$pin.bytes;sha256=$pin.sha256}
 })
 [pscustomobject]@{files=$pins;sha256=(Get-P2FilePin (Join-Path $Directory 'manifest.json')).sha256}
}
function Assert-P2Config($Config,[string]$Directory){
 if($Config.kind-cne'WB08_P2_READINESS_DIAGNOSTIC'-or$Config.run-cne'p2-readiness-diag-20261117-02'-or$Config.guestRoot-cne$Directory-or$Config.outputRoot-cne'C:\Users\小李\Desktop\WB08只读诊断-P2-20261117-02'-or$Config.install-cne'C:\PaddleCandidate-05\CaseRedactor-Paddle'-or$Config.account-cne'DESKTOP-NTBK127\小李'-or$Config.session-ne1-or$Config.budget.maxStarts-ne1-or$Config.budget.maxSamples-ne1-or$Config.maxWaitSeconds-ne30){throw 'P2_EXACT_CONFIG_REQUIRED'}
 if(@($Config.installPins).Count-ne5-or@($Config.protection.directories).Count-ne197-or@($Config.protection.files).Count-ne651-or(@($Config.protection.additionalRoots)-join'|')-cne'C:\Users\Public\Documents\WB08-Acceptance\results\full17-20261116-01|C:\Users\小李\Desktop\WB08虚拟机输出-R4-20261113-第17次|C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-01'){throw 'P2_PROTECTION_CONFIG_REQUIRED'}
 $parent=Assert-P2Plain ([IO.Path]::GetDirectoryName($Config.outputRoot));if(!$parent.PSIsContainer-or(Test-Path -LiteralPath $Config.outputRoot)){throw 'P2_OUTPUT_COLLISION'}
 foreach($set in @(@($Config.protection.directories),@($Config.protection.files),@($Config.installPins))){$seen=@{};foreach($r in $set){if($r.path-isnot[string]-or![IO.Path]::IsPathRooted($r.path)-or[IO.Path]::GetFullPath($r.path)-cne$r.path-or$seen.ContainsKey($r.path.ToLowerInvariant())){throw 'P2_PROTECTION_PATH_INVALID'};$seen[$r.path.ToLowerInvariant()]=$true}}
 foreach($pin in $Config.installPins){if(!$pin.path.StartsWith($Config.install+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'P2_INSTALL_PIN_OUTSIDE_INSTALL'}}
}
function Get-P2Context {
 $identity=[Security.Principal.WindowsIdentity]::GetCurrent();$principal=[Security.Principal.WindowsPrincipal]$identity
 [ordered]@{identity=$identity.Name;session=(Get-Process -Id $PID).SessionId;elevated=$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator);psVersion=$PSVersionTable.PSVersion.ToString();apartment=[Threading.Thread]::CurrentThread.GetApartmentState().ToString();effectivePolicy=(Get-ExecutionPolicy).ToString();processPolicy=$env:PSExecutionPolicyPreference;scopes=@(Get-ExecutionPolicy -List|ForEach-Object{[ordered]@{scope=$_.Scope.ToString();policy=$_.ExecutionPolicy.ToString()}});commandLine=(Get-CimInstance Win32_Process -Filter ('ProcessId = '+$PID) -ErrorAction Stop).CommandLine}
}
function Assert-P2OrdinaryContext($Context){
 if($Context.identity-cne'DESKTOP-NTBK127\小李'-or$Context.session-ne1-or$Context.elevated-isnot[bool]-or$Context.elevated-or$Context.psVersion-notmatch'^5\.1\.'-or$Context.apartment-cne'STA'-or$Context.effectivePolicy-cne'Restricted'-or$null-ne$Context.processPolicy){throw 'P2_ORDINARY_CONTEXT_REQUIRED'}
 $scopes=@($Context.scopes);if($scopes.Count-ne5-or@($scopes|Where-Object{$_.policy-cne'Undefined'}).Count-or(@($scopes.scope|Sort-Object)-join',')-cne'CurrentUser,LocalMachine,MachinePolicy,Process,UserPolicy'){throw 'P2_FIVE_UNDEFINED_SCOPES_REQUIRED'}
 $line=$Context.commandLine;if($line-notmatch'(?i)-NoProfile\b'-or$line-notmatch'(?i)-NonInteractive\b'-or$line-notmatch'(?i)-STA\b'-or$line-notmatch'(?i)-WindowStyle\s+Hidden\b'-or$line-notmatch'(?i)-EncodedCommand\b'-or$line-match'(?i)-(?:ExecutionPolicy|ep)\s+Bypass'){throw 'P2_ORIGINAL_COMMAND_CONTEXT_REQUIRED'}
}
function Get-P2OfflineNetwork {
 $rows=@(Get-NetAdapter -ErrorAction Stop|Select-Object Name,Status|Sort-Object Name)
 if(!$rows.Count-or@($rows|Where-Object{$_.Status-cne'Disconnected'}).Count){throw 'P2_ALL_ADAPTERS_DISCONNECTED_REQUIRED'};$rows
}
function Get-P2Candidates([string]$Install){
 @(Get-CimInstance Win32_Process -ErrorAction Stop|Where-Object{($_.ExecutablePath-and$_.ExecutablePath.StartsWith($Install+'\',[StringComparison]::OrdinalIgnoreCase))-or$_.Name-in@('electron.exe','法律文书脱敏助手.exe','MineruHost.exe','SidecarHost.exe','PathBroker.exe')}|Select-Object ProcessId,ParentProcessId,ExecutablePath,Name)
}
function Initialize-P2DirectoryId {
 if('P2DirectoryId'-as[type]){return}
 Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using Microsoft.Win32.SafeHandles;
public static class P2DirectoryId {
 [StructLayout(LayoutKind.Sequential)] struct IdInfo { public ulong Volume; [MarshalAs(UnmanagedType.ByValArray,SizeConst=16)] public byte[] Id; }
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern SafeFileHandle CreateFile(string path,uint access,uint share,IntPtr security,uint creation,uint flags,IntPtr template);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetFileInformationByHandleEx(SafeFileHandle h,int c,out IdInfo info,uint size);
 public static string Read(string path){using(var h=CreateFile(path,0,7,IntPtr.Zero,3,0x02000000,IntPtr.Zero)){if(h.IsInvalid)throw new System.ComponentModel.Win32Exception();IdInfo i;if(!GetFileInformationByHandleEx(h,18,out i,24))throw new System.ComponentModel.Win32Exception();Array.Reverse(i.Id);return "0x"+BitConverter.ToString(i.Id).Replace("-","").ToLowerInvariant();}}
}
'@
}
function Normalize-P2DirectoryId([string]$Id){if($Id-cmatch'^0x([0-9a-fA-F]{32})$'){return $Matches[1].ToLowerInvariant()};if($Id-cmatch'^[0-9a-fA-F]{8}:([0-9a-fA-F]{16})$'){return ('0'*16)+$Matches[1].ToLowerInvariant()};throw 'P2_DIRECTORY_ID_FORMAT'}
function Get-P2DirectoryPin([string]$Path){$item=Assert-P2Plain $Path;if(!$item.PSIsContainer){throw 'P2_DIRECTORY_REQUIRED'};[ordered]@{path=$Path;id=[P2DirectoryId]::Read($Path);sddl=(Get-Acl -LiteralPath $Path -ErrorAction Stop).Sddl}}
function Get-P2TreePins([string]$Directory){
 $dirs=New-Object 'Collections.Generic.List[object]';$files=New-Object 'Collections.Generic.List[object]';$queue=New-Object 'Collections.Generic.Queue[string]';$queue.Enqueue($Directory)
 while($queue.Count){$path=$queue.Dequeue();$dirs.Add((Get-P2DirectoryPin $path));foreach($i in @(Get-ChildItem -LiteralPath $path -Force -ErrorAction Stop)){$null=Assert-P2Plain $i.FullName;if($i.PSIsContainer){$queue.Enqueue($i.FullName)}else{$files.Add((Get-P2FilePin $i.FullName))}}}
 [ordered]@{root=$Directory;directories=@($dirs.ToArray()|Sort-Object path);files=@($files.ToArray()|Sort-Object path)}
}
function Assert-P2FilePins($Pins){
 @(foreach($p in $Pins){if($p.sha256-cnotmatch'^[a-f0-9]{64}$'-or($p.bytes-isnot[int]-and$p.bytes-isnot[long])-or$p.bytes-lt0){throw 'P2_FILE_PIN_SCHEMA'};$actual=Get-P2FilePin $p.path;if($actual.bytes-ne$p.bytes-or$actual.sha256-cne$p.sha256){throw 'P2_PROTECTED_FILE_CHANGED'};$actual})
}
function Get-P2Protection($Config){
 Initialize-P2DirectoryId
 $dirs=@(foreach($p in $Config.protection.directories){$actual=Get-P2DirectoryPin $p.path;if((Normalize-P2DirectoryId $actual.id)-cne(Normalize-P2DirectoryId $p.id)-or$actual.sddl-cne$p.sddl){throw 'P2_PROTECTED_DIRECTORY_CHANGED'};$actual})
 $files=@(Assert-P2FilePins $Config.protection.files);$install=@(Assert-P2FilePins $Config.installPins)
 [ordered]@{directories=$dirs;files=$files;installPins=$install;additionalRoots=@(foreach($r in $Config.protection.additionalRoots){Get-P2TreePins $r})}
}
function Get-P2ReadinessDefinitions([string]$Path){
 $tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($Path,[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors);if($errors.Count){throw 'P2_READINESS_PARSE_FAILED'}
 $names=@('Get-R17ReadinessRect','Test-R17ReadinessRect','Test-R17ReadinessIntersection','Test-R17ReadinessContext','Read-R17SafeUiaProp','Get-R17ReadinessTree','Get-R17FieldCandidates','Get-R17InitialVerdict','Read-R17InitialSample')
 (@(foreach($name in $names){$found=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]-and$n.Name-ceq$name},$true));if($found.Count-ne1){throw 'P2_READINESS_DEFINITION_NOT_UNIQUE'};$found[0].Extent.Text})-join"`n")
}
function Assert-P2ToolPins($Manifest,[string]$Directory){
 foreach($pin in $Manifest.files){$actual=Get-P2FilePin (Join-Path $Directory $pin.name);if($actual.bytes-ne$pin.bytes-or$actual.sha256-cne$pin.sha256){throw 'P2_TOOL_PIN_CHANGED'}}
 if((Get-P2FilePin (Join-Path $Directory 'manifest.json')).sha256-cne$Manifest.sha256){throw 'P2_MANIFEST_CHANGED'}
}
function Get-P2ProcessIdentity([int]$ProcessId){
 $p=Get-Process -Id $ProcessId -ErrorAction Stop;$cim=Get-CimInstance Win32_Process -Filter ('ProcessId = '+$ProcessId) -ErrorAction Stop
 if(!$cim){throw 'P2_PROCESS_UNAVAILABLE'};$owner=Invoke-CimMethod -InputObject $cim -MethodName GetOwner -ErrorAction Stop;if($owner.ReturnValue-ne0){throw 'P2_PROCESS_OWNER_UNAVAILABLE'}
 [ordered]@{mainPid=$p.Id;startedUtc=$p.StartTime.ToUniversalTime().ToString('o');session=$p.SessionId;exe=$p.Path;account=($owner.Domain+'\'+$owner.User);handle=$p.MainWindowHandle.ToInt64();appName=$p.MainWindowTitle;parentPid=$cim.ParentProcessId}
}
function Assert-P2ProcessBinding($Actual,$Anchor,[switch]$ProcessOnly){
 $keys=@('mainPid','startedUtc','session','exe','account');if(!$ProcessOnly){$keys+=@('handle')}
 foreach($key in $keys){if($null-eq$Actual.$key-or$Actual.$key-cne$Anchor.$key){throw 'P2_PROCESS_ANCHOR_CHANGED'}}
}
function Find-P2EarlyAnchor([string]$Install,[string]$Account,[DateTime]$NotBefore,[int]$LauncherId){
 $exe=Join-Path $Install 'runtime\electron\electron.exe'
 # Electron renderers and utility processes share the exe; only the main
 # process lacks --type. This probe never reads UIA or waits for a window.
 $rows=@(Get-CimInstance Win32_Process -Filter "Name='electron.exe'" -ErrorAction Stop|Where-Object{$_.ExecutablePath-ceq$exe-and$_.CommandLine-is[string]-and$_.CommandLine-notmatch'(?i)(?:^|\s)--type(?:=|\s)'-and$null-ne$_.CreationDate-and$_.CreationDate.ToUniversalTime()-ge$NotBefore})
 if(!$rows.Count){return $null};if($rows.Count-ne1){throw 'P2_UNIQUE_STARTED_PROCESS_REQUIRED'}
 $a=Get-P2ProcessIdentity $rows[0].ProcessId
 if($a.session-ne1-or$a.account-cne$Account-or$a.exe-cne$exe-or[DateTime]::Parse($a.startedUtc).ToUniversalTime()-lt$NotBefore){throw 'P2_STARTED_PROCESS_CONTEXT_DIFFERS'}
 $a.entry=Join-Path $Install 'start-portable.cmd';$a.launcherPid=$LauncherId;$a.launcher=Join-Path $env:SystemRoot 'System32\cmd.exe';$a.parameters='/d /c start-portable.cmd';$a.run='p2-readiness-diag-20261117-02';$a.expectedApplicationName='法律文书脱敏助手';$a.bindingStage='PROCESS'
 [pscustomobject]$a
}
function Get-P2WindowAnchor($EarlyAnchor){
 $a=Get-P2ProcessIdentity $EarlyAnchor.mainPid;Assert-P2ProcessBinding $a $EarlyAnchor -ProcessOnly
 if($a.handle-le0){return $null}
 foreach($key in @('entry','launcherPid','launcher','parameters','run','expectedApplicationName')){$a[$key]=$EarlyAnchor.$key};$a.bindingStage='WINDOW'
 [pscustomobject]$a
}
function Get-StepProcess {
 $p=Get-P2ProcessIdentity $script:P2Anchor.mainPid;Assert-P2ProcessBinding $p $script:P2Anchor
 $mainPin=@($script:P2Config.installPins|Where-Object{$_.path-ceq(Join-Path $script:P2Config.install 'out\main\index.js')});if($mainPin.Count-ne1){throw 'P2_MAIN_PIN_REQUIRED'};$null=Assert-P2FilePins $mainPin
 [ordered]@{mainPid=$p.mainPid;startedUtc=$p.startedUtc;exe=$p.exe;mainSha256=$mainPin[0].sha256;entry=$script:P2Anchor.entry;title=$p.appName;identity=$p.account;session=$p.session}
}
function Get-R17Main {
 $p=Get-P2ProcessIdentity $script:P2Anchor.mainPid;Assert-P2ProcessBinding $p $script:P2Anchor
 $main=[Windows.Automation.AutomationElement]::FromHandle([intptr]$p.handle);$state=$main.Current
 if($state.ProcessId-ne$p.mainPid-or$state.NativeWindowHandle-ne$p.handle-or$state.ClassName-cne'Chrome_WidgetWin_1'){throw 'P2_MAIN_UIA_ANCHOR_CHANGED'};$main
}
function Invoke-P2SingleSample($Anchor){
 if($script:P2Samples-ne0){throw 'P2_SAMPLE_BUDGET_SPENT'}
 Write-P2NewJson (Join-Path $script:P2Root 'sample.claim.json') ([ordered]@{run='p2-readiness-diag-20261117-02';utc=[DateTime]::UtcNow.ToString('o');maxSamples=1;anchor=$Anchor})
 $script:P2Samples++;$sample=Read-R17InitialSample $Anchor
 if($sample.contextError){$sample.contextError='P2_MEASUREMENT_UNAVAILABLE'}
 $verdict=Get-R17InitialVerdict $sample
 $sample|Add-Member -NotePropertyName visible -NotePropertyValue ([ordered]@{mainRect=$sample.mainRect;fields=@($sample.fields|Select-Object type,pid,enabled,offscreen,readOnly,rect);buttons=$sample.buttons}) -Force
 [ordered]@{sample=$sample;verdict=$verdict}
}
function Close-P2OwnedProcess($Anchor,[string]$Install){
 $r=[ordered]@{status='UNKNOWN';normalCloseRequested=$false;closeCalls=0;forceUsed=$false;anchor=$Anchor;before=$null;remaining=@();remainingChecked=$false;error=$null;remainingError=$null}
 try{
  if($null-eq$Anchor){throw 'P2_CLOSE_ANCHOR_UNAVAILABLE'}
  $live=Get-Process -Id $Anchor.mainPid -ErrorAction SilentlyContinue
  if($null-ne$live){$actual=Get-P2ProcessIdentity $Anchor.mainPid;Assert-P2ProcessBinding $actual $Anchor -ProcessOnly;$r.before=$actual;$r.closeCalls=1;$r.normalCloseRequested=$live.CloseMainWindow()}else{$r.status='ALREADY_EXITED'}
  $clock=[Diagnostics.Stopwatch]::StartNew()
  do{$r.remaining=@(Get-P2Candidates $Install);$r.remainingChecked=$true;if(!$r.remaining.Count){$r.status='CLOSED';break};Start-Sleep -Milliseconds 250}while($clock.Elapsed.TotalSeconds-lt25)
 }catch{
  $r.error=Get-P2SafeError $_ 'CLOSE';$r.status='UNKNOWN'
  try{$r.remaining=@(Get-P2Candidates $Install);$r.remainingChecked=$true}catch{$r.remainingError=Get-P2SafeError $_ 'CLOSE_REMAINING'}
 }
 $r
}

$script:P2Root=$Root;$script:P2Config=$null;$script:P2Anchor=$null;$script:P2Starts=0;$script:P2Samples=0
$stage='ADMISSION';$firstError=$null;$laterErrors=@();$manifest=$null;$before=$null;$after=$null;$observation=$null;$close=$null;$admitted=$false;$canWriteResult=$false;$launchAttempted=$false
try{
 if($Root-cne'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-02'-or![IO.Path]::IsPathRooted($Root)-or[IO.Path]::GetFullPath($Root)-cne$Root){throw 'P2_CANONICAL_ABSOLUTE_ROOT_REQUIRED'}
 $manifest=Assert-P2Manifest $Root;$script:P2Config=Read-P2Json (Join-Path $Root 'config.json');Assert-P2Config $script:P2Config $Root
 $canWriteResult=$true
 $context=Get-P2Context;Assert-P2OrdinaryContext $context;$network=@(Get-P2OfflineNetwork)
 if(@(Get-P2Candidates $script:P2Config.install).Count){throw 'P2_PRODUCT_ALREADY_RUNNING'}
 $stage='PROTECTION_BEFORE';$protection=Get-P2Protection $script:P2Config
 Assert-P2ToolPins $manifest $Root
 $before=[ordered]@{kind='WB08_P2_BEFORE';run=$script:P2Config.run;utc=[DateTime]::UtcNow.ToString('o');context=$context;network=$network;protection=$protection;manifest=$manifest}
 $admitted=$true
 Write-P2NewJson (Join-Path $Root 'start.claim.json') ([ordered]@{run=$script:P2Config.run;utc=[DateTime]::UtcNow.ToString('o');maxStarts=1;maxSamples=1})
 if(Test-Path -LiteralPath $script:P2Config.outputRoot){throw 'P2_OUTPUT_COLLISION'}
 [void][IO.Directory]::CreateDirectory($script:P2Config.outputRoot)
 Write-P2NewJson (Join-Path $Root 'before.json') $before
 Add-Type -AssemblyName UIAutomationClient;Add-Type -AssemblyName UIAutomationTypes
 . ([scriptblock]::Create((Get-P2ReadinessDefinitions (Join-Path $Root 'readiness.ps1'))))
 $RunDir=$Root;$Install=$script:P2Config.install
 foreach($name in @('ELECTRON_RUN_AS_NODE','ELECTRON_RENDERER_URL','T011_SMOKE','NODE_OPTIONS','CASE_REDACTOR_INSTALL_ROOT')){[Environment]::SetEnvironmentVariable($name,$null,'Process')}
 $stage='START';$launchUtc=[DateTime]::UtcNow;$launchAttempted=$true;$script:P2Starts++
 $launcher=Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\cmd.exe') -WorkingDirectory $Install -ArgumentList '/d /c start-portable.cmd' -WindowStyle Hidden -RedirectStandardOutput (Join-Path $Root 'start.stdout.txt') -RedirectStandardError (Join-Path $Root 'start.stderr.txt') -PassThru
 $clock=[Diagnostics.Stopwatch]::StartNew()
 do{$script:P2Anchor=Find-P2EarlyAnchor $Install $script:P2Config.account $launchUtc $launcher.Id;if($script:P2Anchor){break};Start-Sleep -Milliseconds 200}while($clock.Elapsed.TotalSeconds-lt$script:P2Config.maxWaitSeconds)
 if(!$script:P2Anchor){throw 'P2_UNIQUE_STARTED_PROCESS_REQUIRED'}
 Write-P2NewJson (Join-Path $Root 'early-anchor.json') $script:P2Anchor
 $stage='WINDOW';$windowAnchor=$null
 do{$windowAnchor=Get-P2WindowAnchor $script:P2Anchor;if($windowAnchor){break};Start-Sleep -Milliseconds 200}while($clock.Elapsed.TotalSeconds-lt$script:P2Config.maxWaitSeconds)
 if(!$windowAnchor){throw 'P2_BOUND_MAIN_WINDOW_UNAVAILABLE'}
 $script:P2Anchor=$windowAnchor;Write-P2NewJson (Join-Path $Root 'anchor.json') $script:P2Anchor
 $stage='SAMPLE';$observation=Invoke-P2SingleSample $script:P2Anchor
}catch{$firstError=Get-P2SafeError $_ $stage}
finally{
 if($launchAttempted){$close=Close-P2OwnedProcess $script:P2Anchor $script:P2Config.install;if($close.status-cne'CLOSED'-and!$close.error){$close.error=[ordered]@{stage='CLOSE';code='P2_NORMAL_CLOSE_INCOMPLETE';type=$null;hresult=$null}};if($close.error){if(!$firstError){$firstError=$close.error}else{$laterErrors+=@($close.error)}}}
 if($admitted){
  try{
   if($observation){Write-P2NewJson (Join-Path $Root 'sample.json') ([ordered]@{kind='WB08_P2_SINGLE_SAMPLE';run=$script:P2Config.run;samples=$script:P2Samples;observation=$observation})}
   $stage='PROTECTION_AFTER';$endProtection=Get-P2Protection $script:P2Config
   if(($endProtection|ConvertTo-Json -Depth 64 -Compress)-cne($before.protection|ConvertTo-Json -Depth 64 -Compress)){throw 'P2_OLD_PROTECTION_CHANGED'}
   $endContext=Get-P2Context;Assert-P2OrdinaryContext $endContext;$endNetwork=@(Get-P2OfflineNetwork)
   if(($endNetwork|ConvertTo-Json -Compress)-cne($before.network|ConvertTo-Json -Compress)){throw 'P2_NETWORK_CONTEXT_CHANGED'}
   Assert-P2ToolPins $manifest $Root
   $output=Get-P2TreePins $script:P2Config.outputRoot;if($output.files.Count-ne0-or$output.directories.Count-ne1){throw 'P2_OUTPUT_NOT_EMPTY'}
   $after=[ordered]@{kind='WB08_P2_AFTER';run=$script:P2Config.run;utc=[DateTime]::UtcNow.ToString('o');context=$endContext;network=$endNetwork;protection=$endProtection;protectionUnchanged=$true;output=$output}
   Write-P2NewJson (Join-Path $Root 'after.json') $after
  }catch{
   $safe=Get-P2SafeError $_ $stage;if(!$firstError){$firstError=$safe}else{$laterErrors+=@($safe)}
   if(!$after){$after=[ordered]@{kind='WB08_P2_AFTER';run=$script:P2Config.run;utc=[DateTime]::UtcNow.ToString('o');protectionUnchanged=$false;error=$safe};try{Write-P2NewJson (Join-Path $Root 'after.json') $after}catch{$laterErrors+=@(Get-P2SafeError $_ 'AFTER_RECEIPT')}}
  }
 }
}
$result=[ordered]@{schemaVersion=1;kind='WB08_P2_READINESS_DIAGNOSTIC_RESULT';run='p2-readiness-diag-20261117-02';utc=[DateTime]::UtcNow.ToString('o');status='FAIL';maxStarts=1;starts=$script:P2Starts;maxSamples=1;samples=$script:P2Samples;anchor=$script:P2Anchor;verdict=$(if($observation){$observation.verdict}else{$null});close=$close;protection=[ordered]@{beforeVerified=($null-ne$before);afterVerified=($null-ne$after-and$after.protectionUnchanged-eq$true);oldDirectories=197;oldFiles=651;additionalRoots=3};error=$firstError;laterErrors=$laterErrors;forceUsed=$false;caseCreated=$false;businessReplayed=$false;fullR4PassClaimed=$false;nextRoundAllowed=$false;functionalAcceptance=$false;formalAcceptance=$false;distributionAllowed=$false;productionReady=$false}
if(!$firstError-and$observation-and$close.status-ceq'CLOSED'-and$after.protectionUnchanged-eq$true){$result.status='DIAGNOSTIC_COMPLETED'}
if($canWriteResult){Write-P2NewJson (Join-Path $Root 'result.json') $result}
$result
