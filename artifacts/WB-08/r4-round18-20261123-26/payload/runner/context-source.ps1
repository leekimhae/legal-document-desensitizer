param([Parameter(Mandatory=$true)][string]$Root)
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
# Protection accessors inherited from the previous diagnostic. Verification uses the standalone P3 module.
function Get-P3Sha([byte[]]$Bytes){$h=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($h.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}}

function Assert-P3Plain([string]$Path){
 $item=Get-Item -LiteralPath $Path -Force -ErrorAction Stop;$first=$item
 while($null-ne$item){if($item.Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'P3_REPARSE_FORBIDDEN'};$item=if($item.PSIsContainer){$item.Parent}else{$item.Directory}}
 $first
}

function Get-P3FilePin([string]$Path){
 $a=Assert-P3Plain $Path;if($a.PSIsContainer){throw 'P3_FILE_REQUIRED'}
 $f=[IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
 try{$bytes=New-Object byte[] $f.Length;$read=0;while($read-lt$bytes.Length){$n=$f.Read($bytes,$read,$bytes.Length-$read);if($n-le0){throw 'P3_FILE_SHORT_READ'};$read+=$n};$after=Get-Item -LiteralPath $Path -Force
  if($f.Length-ne$bytes.Length-or$after.Length-ne$a.Length-or$after.LastWriteTimeUtc.Ticks-ne$a.LastWriteTimeUtc.Ticks){throw 'P3_FILE_CHANGED_DURING_READ'}
  [pscustomobject]@{path=$Path;bytes=$bytes.Length;sha256=(Get-P3Sha $bytes)}
 }finally{$f.Dispose()}
}

function Read-P3Json([string]$Path){$null=Assert-P3Plain $Path;([Text.UTF8Encoding]::new($false,$true)).GetString([IO.File]::ReadAllBytes($Path)).TrimStart([char]0xfeff)|ConvertFrom-Json}

function Write-P3NewJson([string]$Path,$Value){
 $null=Assert-P3Plain ([IO.Path]::GetDirectoryName($Path));$b=[Text.UTF8Encoding]::new($false).GetBytes(($Value|ConvertTo-Json -Depth 64))
 $f=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$f.Write($b,0,$b.Length);$f.Flush($true)}finally{$f.Dispose()}
}

function Get-P3SafeError($Record,[string]$Stage){
 $e=$Record.Exception;while($null-ne$e.InnerException){$e=$e.InnerException}
 $code=if($Record.Exception.Message-cmatch'^P3_[A-Z0-9_]+$'){$Record.Exception.Message}else{'P3_OPERATION_UNAVAILABLE'}
 [ordered]@{stage=$Stage;code=$code;type=$e.GetType().FullName;hresult=$e.HResult}
}

function Get-P3Context {
 $identity=[Security.Principal.WindowsIdentity]::GetCurrent();$principal=[Security.Principal.WindowsPrincipal]$identity
 [ordered]@{identity=$identity.Name;session=(Get-Process -Id $PID).SessionId;elevated=$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator);psVersion=$PSVersionTable.PSVersion.ToString();apartment=[Threading.Thread]::CurrentThread.GetApartmentState().ToString();effectivePolicy=(Get-ExecutionPolicy).ToString();processPolicy=$env:PSExecutionPolicyPreference;scopes=@(Get-ExecutionPolicy -List|ForEach-Object{[ordered]@{scope=$_.Scope.ToString();policy=$_.ExecutionPolicy.ToString()}});commandLine=(Get-CimInstance Win32_Process -Filter ('ProcessId = '+$PID) -ErrorAction Stop).CommandLine}
}

function Assert-P3OrdinaryContext($Context){
 if($Context.identity-cne'DESKTOP-NTBK127\小李'-or$Context.session-ne1-or$Context.elevated-isnot[bool]-or$Context.elevated-or$Context.psVersion-notmatch'^5\.1\.'-or$Context.apartment-cne'STA'-or$Context.effectivePolicy-cne'Restricted'-or$null-ne$Context.processPolicy){throw 'P3_ORDINARY_CONTEXT_REQUIRED'}
 $scopes=@($Context.scopes);if($scopes.Count-ne5-or@($scopes|Where-Object{$_.policy-cne'Undefined'}).Count-or(@($scopes.scope|Sort-Object)-join',')-cne'CurrentUser,LocalMachine,MachinePolicy,Process,UserPolicy'){throw 'P3_FIVE_UNDEFINED_SCOPES_REQUIRED'}
 $line=$Context.commandLine;if($line-notmatch'(?i)-NoProfile\b'-or$line-notmatch'(?i)-NonInteractive\b'-or$line-notmatch'(?i)-STA\b'-or$line-notmatch'(?i)-WindowStyle\s+Hidden\b'-or$line-notmatch'(?i)-EncodedCommand\b'-or$line-match'(?i)-(?:ExecutionPolicy|ep)\s+Bypass'){throw 'P3_ORIGINAL_COMMAND_CONTEXT_REQUIRED'}
}

function Get-P3OfflineNetwork {
 $rows=@(Get-NetAdapter -ErrorAction Stop|Select-Object Name,Status|Sort-Object Name)
 if(@($rows|Where-Object{$_.Name-ceq'Ethernet0'}).Count-ne1-or
    @($rows|Where-Object{$_.Status-cne'Disconnected'}).Count){throw 'P3_ALL_ADAPTERS_DISCONNECTED_REQUIRED'};$rows
}

function Initialize-P3DirectoryId {
 if('P3DirectoryId'-as[type]){return}
 Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using Microsoft.Win32.SafeHandles;
public static class P3DirectoryId {
 [StructLayout(LayoutKind.Sequential)] struct IdInfo { public ulong Volume; [MarshalAs(UnmanagedType.ByValArray,SizeConst=16)] public byte[] Id; }
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern SafeFileHandle CreateFile(string path,uint access,uint share,IntPtr security,uint creation,uint flags,IntPtr template);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetFileInformationByHandleEx(SafeFileHandle h,int c,out IdInfo info,uint size);
 public static string Read(string path){using(var h=CreateFile(path,0,7,IntPtr.Zero,3,0x02000000,IntPtr.Zero)){if(h.IsInvalid)throw new System.ComponentModel.Win32Exception();IdInfo i;if(!GetFileInformationByHandleEx(h,18,out i,24))throw new System.ComponentModel.Win32Exception();Array.Reverse(i.Id);return "0x"+BitConverter.ToString(i.Id).Replace("-","").ToLowerInvariant();}}
}
'@
}

function Normalize-P3DirectoryId([string]$Id){if($Id-cmatch'^0x([0-9a-fA-F]{32})$'){return $Matches[1].ToLowerInvariant()};if($Id-cmatch'^[0-9a-fA-F]{8}:([0-9a-fA-F]{16})$'){return ('0'*16)+$Matches[1].ToLowerInvariant()};throw 'P3_DIRECTORY_ID_FORMAT'}

function Get-P3DirectoryPin([string]$Path){$item=Assert-P3Plain $Path;if(!$item.PSIsContainer){throw 'P3_DIRECTORY_REQUIRED'};[ordered]@{path=$Path;id=[P3DirectoryId]::Read($Path);sddl=(Get-Acl -LiteralPath $Path -ErrorAction Stop).Sddl}}

function Get-P3TreePins([string]$Directory){
 $dirs=New-Object 'Collections.Generic.List[object]';$files=New-Object 'Collections.Generic.List[object]';$queue=New-Object 'Collections.Generic.Queue[string]';$queue.Enqueue($Directory)
 while($queue.Count){$path=$queue.Dequeue();$dirs.Add((Get-P3DirectoryPin $path));foreach($i in @(Get-ChildItem -LiteralPath $path -Force -ErrorAction Stop)){$null=Assert-P3Plain $i.FullName;if($i.PSIsContainer){$queue.Enqueue($i.FullName)}else{$files.Add((Get-P3FilePin $i.FullName))}}}
 [ordered]@{root=$Directory;directories=@($dirs.ToArray()|Sort-Object path);files=@($files.ToArray()|Sort-Object path)}
}

function Assert-P3FilePins($Pins){
 @(foreach($p in $Pins){if($p.sha256-cnotmatch'^[a-f0-9]{64}$'-or($p.bytes-isnot[int]-and$p.bytes-isnot[long])-or$p.bytes-lt0){throw 'P3_FILE_PIN_SCHEMA'};$actual=Get-P3FilePin $p.path;if($actual.bytes-ne$p.bytes-or$actual.sha256-cne$p.sha256){throw 'P3_PROTECTED_FILE_CHANGED'};$actual})
}

function Get-P3Protection($Config){
 Assert-P3FlatEvidencePins $Config.protection.flatEvidenceFiles
 $flat=@(Assert-P3FilePins $Config.protection.flatEvidenceFiles)
 Initialize-P3DirectoryId
 $dirs=@(foreach($p in $Config.protection.directories){$actual=Get-P3DirectoryPin $p.path;if((Normalize-P3DirectoryId $actual.id)-cne(Normalize-P3DirectoryId $p.id)-or$actual.sddl-cne$p.sddl){throw 'P3_PROTECTED_DIRECTORY_CHANGED'};$actual})
 $files=@(Assert-P3FilePins $Config.protection.files);$install=@(Assert-P3FilePins $Config.installPins)
 [ordered]@{directories=$dirs;files=$files;installPins=$install;additionalRoots=@(foreach($r in $Config.protection.additionalRoots){Get-P3TreePins $r});flatEvidenceFiles=$flat}
}


function Assert-P3ToolPins($Manifest,[string]$Directory){
 foreach($pin in $Manifest.files){$actual=Get-P3FilePin (Join-Path $Directory $pin.name);if($actual.bytes-ne$pin.bytes-or$actual.sha256-cne$pin.sha256){throw 'P3_TOOL_PIN_CHANGED'}}
 if((Get-P3FilePin (Join-Path $Directory 'manifest.json')).sha256-cne$Manifest.sha256){throw 'P3_MANIFEST_CHANGED'}
}


function Get-P3CandidateSnapshot([string]$Install){
 $all=@(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,ExecutablePath,Name -OperationTimeoutSec 5 -ErrorAction Stop);if(!$all.Count-or@($all|Where-Object{$null-eq$_}).Count){throw 'P3_REMAINING_SNAPSHOT_UNAVAILABLE'}
 $remaining=@($all|Where-Object{($_.ExecutablePath-and$_.ExecutablePath.StartsWith($Install+'\',[StringComparison]::OrdinalIgnoreCase))-or$_.Name-in@('electron.exe','法律文书脱敏助手.exe','MineruHost.exe','SidecarHost.exe','PathBroker.exe')}|Select-Object ProcessId,ParentProcessId,ExecutablePath,Name)
 [ordered]@{completed=$true;remaining=$remaining;error=$null;errors=@()}
}

function Assert-P3CandidateSnapshot($Snapshot){
 if($null-eq$Snapshot-or$Snapshot.completed-isnot[bool]-or!$Snapshot.completed-or$Snapshot.remaining-isnot[array]-or$null-ne$Snapshot.error-or$Snapshot.errors-isnot[array]-or$Snapshot.errors.Count){throw 'P3_REMAINING_SNAPSHOT_UNAVAILABLE'}
}


function Assert-P3Manifest([string]$Directory){
 $item=Assert-P3Plain $Directory;if(!$item.PSIsContainer){throw 'P3_ROOT_DIRECTORY_REQUIRED'}
 $dependencies=@('config.json','diagnose.ps1','initial-readiness-p3.ps1','readiness.ps1','driver.mjs','prepare.mjs','transport.mjs','query-pin.cs','window-metadata.cs')
 $expected=$dependencies+@('manifest.json');$actual=@(Get-ChildItem -LiteralPath $Directory -Force -ErrorAction Stop)
 if($actual.Count-ne$expected.Count-or@($actual|Where-Object{$_.PSIsContainer-or$_.Name-cnotin$expected}).Count){throw 'P3_INITIAL_ROOT_COLLISION'}
 foreach($file in $actual){$null=Assert-P3Plain $file.FullName}
 $m=Read-P3Json (Join-Path $Directory 'manifest.json')
 if($m.schemaVersion-ne1-or$m.kind-cne'WB08_P3_TOOL_MANIFEST'-or$m.run-cne'p3-readiness-verify-20261120-01'-or$m.files-isnot[array]-or$m.files.Count-ne$dependencies.Count){throw 'P3_MANIFEST_SCHEMA'}
 $seen=@{};$pins=@(foreach($row in $m.files){
  if($row.name-isnot[string]-or$row.name-cnotin$dependencies-or$seen.ContainsKey($row.name.ToLowerInvariant())-or$row.sha256-cnotmatch'^[a-f0-9]{64}$'-or($row.bytes-isnot[int]-and$row.bytes-isnot[long])-or$row.bytes-lt0){throw 'P3_MANIFEST_CLOSURE'}
  $seen[$row.name.ToLowerInvariant()]=$true;$pin=Get-P3FilePin (Join-Path $Directory $row.name)
  if($pin.bytes-ne$row.bytes-or$pin.sha256-cne$row.sha256){throw 'P3_MANIFEST_PIN_CHANGED'}
  [ordered]@{name=$row.name;bytes=$pin.bytes;sha256=$pin.sha256}
 })
 [pscustomobject]@{files=$pins;sha256=(Get-P3FilePin (Join-Path $Directory 'manifest.json')).sha256}
}
function Get-P3AdditionalRoots {
 # P2-01 failed admission; the user confirmed its output was never created, so it is not old evidence.
 @('C:\Users\Public\Documents\WB08-Acceptance\results\full17-20261116-01','C:\Users\小李\Desktop\WB08虚拟机输出-R4-20261113-第17次','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-01','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-02','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-retry-network-precheck-20261117-02','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-03','C:\Users\小李\Desktop\WB08只读诊断-P2-20261117-03','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-third-network-precheck-20261117-03','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\source-availability-20261117-01','C:\Users\小李\Desktop\WB08只读诊断-P2-20261117-02','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-fourth-network-precheck-20261117-04','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-04','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-fifth-network-precheck-20261117-05','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-05','C:\Users\小李\Desktop\WB08只读诊断-P2-20261117-05','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-sixth-network-precheck-20261118-06','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261118-06','C:\Users\小李\Desktop\WB08只读诊断-P2-20261118-06','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-metadata-timing-20261118-01','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-seventh-network-precheck-20261118-07','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261118-07','C:\Users\小李\Desktop\WB08只读诊断-P2-20261118-07','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-refresh-measurement-20261118-01','C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-eighth-network-precheck-20261118-08',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261118-08',
  'C:\Users\小李\Desktop\WB08只读诊断-P2-20261118-08',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-baseline-measurement-20261118-01',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-ninth-network-precheck-20261119-09',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261119-09',
  'C:\Users\小李\Desktop\WB08只读诊断-P2-20261119-09',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-getowner-measurement-20261119-01',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-tenth-network-precheck-20261119-10',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261119-10',
  'C:\Users\小李\Desktop\WB08只读诊断-P2-20261119-10',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-snapshot-measurement-20261119-02',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-snapshot-measurement-20261119-03',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-eleventh-network-precheck-20261119-11',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261119-11',
  'C:\Users\小李\Desktop\WB08只读诊断-P2-20261119-11',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-twelfth-network-precheck-20261119-12',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261119-12',
  'C:\Users\小李\Desktop\WB08只读诊断-P2-20261119-12',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-exit-measurement-20261119-01',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-exit-measurement-20261119-02',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-exit-measurement-20261119-03',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-thirteenth-network-precheck-20261119-13',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261119-13',
  'C:\Users\小李\Desktop\WB08只读诊断-P2-20261119-13',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-fourteenth-network-precheck-20261120-14',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261120-14',
  'C:\Users\小李\Desktop\WB08只读诊断-P2-20261120-14',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-fifteenth-network-precheck-20261120-15',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261120-15',
  'C:\Users\小李\Desktop\WB08只读诊断-P2-20261120-15',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-sixteenth-network-precheck-20261120-16',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261120-16',
  'C:\Users\小李\Desktop\WB08只读诊断-P2-20261120-16',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-seventeenth-network-precheck-20261120-17',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261120-17',
  'C:\Users\小李\Desktop\WB08只读诊断-P2-20261120-17',
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p3-verify-network-precheck-20261120-01')
}

function Get-P3FlatEvidencePaths {
 $prefix='C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-protection-paths-20261117-01-'
 @('paths.json','collector.ps1','probe.ps1','manifest.json','stage-meta.json','measurement.claim.json','result.json','result-meta.json','task.xml','cleanup.json')|ForEach-Object{$prefix+$_}
}
function Assert-P3FlatEvidencePins($Pins) {
 $expected=@(Get-P3FlatEvidencePaths)
 if($Pins-isnot[array]-or$Pins.Count-ne10){throw 'P3_FLAT_EVIDENCE_SCHEMA'}
 for($index=0;$index-lt10;$index++) {
  $pin=$Pins[$index];if($null-eq$pin){throw 'P3_FLAT_EVIDENCE_SCHEMA'}
  $keys=if($pin-is[Collections.IDictionary]){@($pin.Keys)}else{@($pin.PSObject.Properties.Name)}
  if($keys.Count-ne3-or($keys|Sort-Object)-join','-cne'bytes,path,sha256'-or$pin.path-isnot[string]-or$pin.path-cne$expected[$index]-or($pin.bytes-isnot[int]-and$pin.bytes-isnot[long])-or$pin.bytes-lt0-or$pin.sha256-isnot[string]-or$pin.sha256-cnotmatch'^[a-f0-9]{64}$'){throw 'P3_FLAT_EVIDENCE_SCHEMA'}
 }
}
function Assert-P3Config($Config,[string]$Directory){
 if($Config.kind-cne'WB08_P3_READINESS_VERIFICATION'-or$Config.run-cne'p3-readiness-verify-20261120-01'-or$Directory-cne'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p3-readiness-verify-20261120-01'-or$Config.guestRoot-cne$Directory-or$Config.outputRoot-cne'C:\Users\小李\Desktop\WB08只读验证-P3-20261120-01'-or$Config.install-cne'C:\PaddleCandidate-05\CaseRedactor-Paddle'-or$Config.account-cne'DESKTOP-NTBK127\小李'-or$Config.session-isnot[int]-or$Config.session-ne1-or$Config.budget.maxStarts-ne1-or$Config.budget.maxSamples-ne1-or$Config.maxWaitSeconds-ne30){throw 'P3_EXACT_CONFIG_REQUIRED'}
 if($null-ne$Config.PSObject.Properties['recorder']){throw 'P3_EXACT_CONFIG_REQUIRED'}
 Assert-P3FlatEvidencePins $Config.protection.flatEvidenceFiles
 if(@($Config.installPins).Count-ne5-or@($Config.protection.directories).Count-ne197-or@($Config.protection.files).Count-ne651-or(@($Config.protection.additionalRoots)-join'|')-cne((Get-P3AdditionalRoots)-join'|')){throw 'P3_PROTECTION_CONFIG_REQUIRED'}
 $parent=Assert-P3Plain ([IO.Path]::GetDirectoryName($Config.outputRoot));if(!$parent.PSIsContainer-or(Test-Path -LiteralPath $Config.outputRoot)){throw 'P3_OUTPUT_COLLISION'}
 foreach($set in @(@($Config.protection.directories),@($Config.protection.files),@($Config.installPins))){$seen=@{};foreach($row in $set){if($row.path-isnot[string]-or![IO.Path]::IsPathRooted($row.path)-or[IO.Path]::GetFullPath($row.path)-cne$row.path-or$seen.ContainsKey($row.path.ToLowerInvariant())){throw 'P3_PROTECTION_PATH_INVALID'};$seen[$row.path.ToLowerInvariant()]=$true}}
 foreach($pin in $Config.installPins){if(!$pin.path.StartsWith($Config.install+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'P3_INSTALL_PIN_OUTSIDE_INSTALL'}}
}
function ConvertTo-P3SafeContext($Context){
 $safe=[ordered]@{};foreach($key in @('identity','session','elevated','psVersion','apartment','effectivePolicy','processPolicy','scopes')){$safe[$key]=$Context.$key};$safe.originalCommandVerified=$true;[pscustomobject]$safe
}

function Start-P3OriginalEntry($Config, [string]$ReceiptRoot, $Budget) {
    if ($Budget.starts -ne 0) { throw 'P3_START_BUDGET_SPENT' }
    $baseline = Get-P3CandidateSnapshot $Config.install
    Assert-P3CandidateSnapshot $baseline
    if ($baseline.remaining.Count) { throw 'P3_EXISTING_PRODUCT' }
    $Budget.launchedAt = [DateTime]::UtcNow
    Write-P3NewJson (Join-Path $ReceiptRoot 'start.claim.json') @{
        run = $Config.run; utc = $Budget.launchedAt.ToString('o'); maxStarts = 1; maxSamples = 1
    }
    $Budget.starts++
    Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\cmd.exe') -WorkingDirectory $Config.install `
        -ArgumentList '/d /c start-portable.cmd' -WindowStyle Hidden
}

function Get-P3LiveGui($Config, $Pin, [long]$Handle, [string]$OwnerSid, $WindowApi) {
    $life = $Pin.ExitProof()
    if (!$Pin.IdentityVerified -or !$life.Checked -or $life.Exited) { throw 'P3_GUI_PROCESS_NOT_ACTIVE' }
    $identity = Read-P3ReadinessProcess $Pin.Pid
    $expectedExe = Join-Path $Config.install 'runtime\electron\electron.exe'
    if (!$identity -or $identity.pid -ne $Pin.Pid -or $identity.session -ne $Config.session -or
        $identity.ownerSid -cne $OwnerSid -or ![string]::Equals($identity.exe, $expectedExe, [StringComparison]::OrdinalIgnoreCase) -or
        [Math]::Abs(($Pin.BirthUtc() - $identity.startedUtc).Ticks) -gt 9) { throw 'P3_GUI_PROCESS_IDENTITY_CHANGED' }
    $window = [Wb08.P2Recorder.WindowMetadataReader]::Read($WindowApi, $Pin.Pid)
    if ($window.Handle -ne $Handle -or !$window.Visible) { throw 'P3_GUI_WINDOW_CHANGED' }
    $main = [Windows.Automation.AutomationElement]::FromHandle([intptr]$Handle)
    $diag = @{propertyTypes=@{}}
    $state = Read-P3ReadinessProperty $main 'Current' $diag
    if ((Read-P3ReadinessProperty $state 'ProcessId' $diag) -ne $Pin.Pid -or
        (Read-P3ReadinessProperty $state 'NativeWindowHandle' $diag) -ne $Handle -or
        (Read-P3ReadinessProperty $state 'ClassName' $diag) -cne 'Chrome_WidgetWin_1') { throw 'P3_GUI_UIA_CHANGED' }
    $life = $Pin.ExitProof()
    if (!$life.Checked -or $life.Exited) { throw 'P3_GUI_PROCESS_NOT_ACTIVE' }
    return ,$main
}

function Wait-P3Gui($Config, [DateTime]$LaunchedAt, [string]$OwnerSid, $WindowApi, $QueryApi, $Session) {
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $expectedExe = Join-Path $Config.install 'runtime\electron\electron.exe'
    do {
        $snapshot = Get-P3CandidateSnapshot $Config.install
        Assert-P3CandidateSnapshot $snapshot
        if ($clock.Elapsed.TotalSeconds -ge $Config.maxWaitSeconds) { break }
        $candidate = $null
        foreach ($process in $snapshot.remaining) {
            if ($process.ExecutablePath -ine $expectedExe) { continue }
            $window = [Wb08.P2Recorder.WindowMetadataReader]::Read($WindowApi, [int]$process.ProcessId)
            if (!$window.Visible -or $window.Handle -le 0) { continue }
            if ($candidate) { throw 'P3_GUI_AMBIGUOUS' }
            $candidate = @{pid=[int]$process.ProcessId;handle=$window.Handle}
        }
        if ($candidate -and $clock.Elapsed.TotalSeconds -lt $Config.maxWaitSeconds) {
            # Keep the query pin in session state even if window binding fails.
            $Session.pin = [Wb08.P2Recorder.QueryPin]::Acquire($QueryApi, $candidate.pid)
            if ($Session.pin.BirthUtc() -lt $LaunchedAt) { throw 'P3_GUI_BEFORE_LAUNCH' }
            $null = Get-P3LiveGui $Config $Session.pin $candidate.handle $OwnerSid $WindowApi
            if ($clock.Elapsed.TotalSeconds -ge $Config.maxWaitSeconds) { throw 'P3_GUI_WAIT_EXPIRED' }
            return [ordered]@{
                mainPid = $Session.pin.Pid; startedUtc = $Session.pin.StartedUtc; handle = $candidate.handle
                windowClass = 'Chrome_WidgetWin_1'; session = $Config.session; account = $Config.account
            }
        }
        if ($clock.Elapsed.TotalSeconds -lt $Config.maxWaitSeconds) { Start-Sleep -Milliseconds 250 }
    } while ($clock.Elapsed.TotalSeconds -lt $Config.maxWaitSeconds)
    throw 'P3_GUI_WAIT_EXPIRED'
}

function Close-P3Gui($Config, $Anchor, $Pin, [string]$OwnerSid, $WindowApi, $Receipt) {
    if (!$Anchor -or !$Pin -or $Pin.Pid -ne $Anchor.mainPid -or $Pin.StartedUtc -cne $Anchor.startedUtc) {
        throw 'P3_CLOSE_GUI_ANCHOR_REQUIRED'
    }
    $null = Get-P3LiveGui $Config $Pin $Anchor.handle $OwnerSid $WindowApi
    $process = Get-Process -Id $Anchor.mainPid -ErrorAction Stop
    try {
        if ($process.StartTime.ToUniversalTime() -ne $Pin.BirthUtc() -or
            $process.MainWindowHandle.ToInt64() -ne $Anchor.handle) { throw 'P3_CLOSE_WINDOW_CHANGED' }
        $life = $Pin.ExitProof()
        if (!$life.Checked -or $life.Exited -or $WindowApi.OwnerPid($Anchor.handle) -ne $Pin.Pid -or
            $WindowApi.ClassName($Anchor.handle) -cne $Anchor.windowClass) { throw 'P3_CLOSE_WINDOW_CHANGED' }
        $Receipt.closeCalls++
        if (!$process.CloseMainWindow()) { throw 'P3_CLOSE_REFUSED' }
        $Receipt.normalCloseRequested = $true
    } finally { $process.Dispose() }

    $clock = [Diagnostics.Stopwatch]::StartNew()
    do {
        $proof = $Pin.ExitProof()
        if (!$proof.Checked) { throw 'P3_CLOSE_EXIT_UNAVAILABLE' }
        if ($proof.Exited) {
            if ($proof.Source -cne 'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE' -or
                $proof.ExitUtc -cnotmatch '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}Z$') { throw 'P3_CLOSE_EXIT_UNAVAILABLE' }
            $Receipt.exitProof = [ordered]@{checked=$true;exited=$true;pid=$Pin.Pid;startedUtc=$Pin.StartedUtc;exitUtc=$proof.ExitUtc;source=$proof.Source}
            $snapshot = Get-P3CandidateSnapshot $Config.install
            Assert-P3CandidateSnapshot $snapshot
            $Receipt.remaining = @($snapshot.remaining | Select-Object ProcessId,ParentProcessId,Name)
            $Receipt.remainingChecked = $true
            if (!$Receipt.remaining.Count) { $Receipt.status = 'CLOSED'; return }
        }
        if ($clock.Elapsed.TotalSeconds -lt 25) { Start-Sleep -Milliseconds 250 }
    } while ($clock.Elapsed.TotalSeconds -lt 25)
    throw 'P3_CLOSE_EXIT_UNPROVEN'
}

function Invoke-P3SingleTree($Config, $Session, [string]$OwnerSid, $WindowApi, [string]$ReceiptRoot, $Budget) {
    if ($Budget.samples -ne 0) { throw 'P3_SAMPLE_BUDGET_SPENT' }
    $main = Get-P3LiveGui $Config $Session.pin $Session.anchor.handle $OwnerSid $WindowApi
    Write-P3NewJson (Join-Path $ReceiptRoot 'sample.claim.json') @{
        run=$Config.run; utc=[DateTime]::UtcNow.ToString('o'); maxSamples=1; mainPid=$Session.anchor.mainPid
    }
    $Budget.samples++
    $tree = Get-P3ReadinessTree -Main $main -Install $Config.install
    $sample = [ordered]@{}
    foreach ($field in @('status','reason','complete','count','ownedChildCount','caseLabelCount','createButtonCount','busy','errors','treeDiagnostics')) {
        $sample[$field] = $tree.$field
    }
    Write-P3NewJson (Join-Path $ReceiptRoot 'sample.json') $sample
    $null = Get-P3LiveGui $Config $Session.pin $Session.anchor.handle $OwnerSid $WindowApi
    $sample
}

$result = [ordered]@{
    kind='WB08_P3_READINESS_VERIFICATION_RESULT'; run='p3-readiness-verify-20261120-01'; status='FAIL'
    starts=0; samples=0; maxStarts=1; maxSamples=1; caseCreated=$false; uiaActuations=0
    anchor=$null; sample=$null; close=$null; cleanup=@{verified=$false;error=$null}
    protection=@{beforeVerified=$false;afterVerified=$false;paths=914;flatEvidenceFiles=10}
    error=$null; laterErrors=@(); utc=$null
}
$budget = @{starts=0;samples=0;launchedAt=$null}
$session = @{pin=$null;anchor=$null}
$close = [ordered]@{
    status='NOT_STARTED'; forceUsed=$false; normalCloseRequested=$false; closeCalls=0
    anchor=$null; exitProof=$null; remaining=$null; remainingChecked=$false; error=$null
}
$canWrite = $false
$before = $null
$stage = 'ADMISSION'
try {
    $manifest = Assert-P3Manifest $Root
    $canWrite = $true
    $config = Read-P3Json (Join-Path $Root 'config.json')
    Assert-P3Config $config $Root
    $context = Get-P3Context
    Assert-P3OrdinaryContext $context
    $safeContext = ConvertTo-P3SafeContext $context
    $ownerSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
    Add-Type -Path @((Join-Path $Root 'query-pin.cs'),(Join-Path $Root 'window-metadata.cs'))
    $windowApi = [Wb08.P2Recorder.NativeWindowMetadataApi]::new()
    $queryApi = [Wb08.P2Recorder.NativeQueryApi]::new()
    . ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $Root 'initial-readiness-p3.ps1'),[Text.UTF8Encoding]::new($false,$true))))
    $stage = 'PROTECTION_BEFORE'
    $networkBefore = @(Get-P3OfflineNetwork)
    $protectedBefore = Get-P3Protection $config
    Write-P3NewJson (Join-Path $Root 'before.json') @{context=$safeContext;network=$networkBefore;protection=$protectedBefore}
    $before = $protectedBefore
    $result.protection.beforeVerified = $true
    $stage = 'START'
    if (Test-Path -LiteralPath $config.outputRoot) { throw 'P3_OUTPUT_COLLISION' }
    Start-P3OriginalEntry $config $Root $budget
    $stage = 'WINDOW'
    $session.anchor = Wait-P3Gui $config $budget.launchedAt $ownerSid $windowApi $queryApi $session
    $result.anchor = $session.anchor
    Write-P3NewJson (Join-Path $Root 'anchor.json') $session.anchor
    $stage = 'SAMPLE'
    $result.sample = Invoke-P3SingleTree $config $session $ownerSid $windowApi $Root $budget
} catch {
    $result.error = Get-P3SafeError $_ $stage
} finally {
    if ($budget.starts) {
        $close.status = 'UNKNOWN'
        $close.anchor = $session.anchor
        try { Close-P3Gui $config $session.anchor $session.pin $ownerSid $windowApi $close }
        catch { $close.error = Get-P3SafeError $_ 'CLOSE'; $result.laterErrors += $close.error }
    }
    try {
        if ($session.pin) {
            $session.pin.Dispose()
            if (!$session.pin.IsClosed) { throw 'P3_QUERY_PIN_NOT_RELEASED' }
        }
        $result.cleanup.verified = $true
    } catch { $result.cleanup.error = Get-P3SafeError $_ 'PIN_RELEASE'; $result.laterErrors += $result.cleanup.error }
    if ($null -ne $before) {
        try {
            $networkAfter = @(Get-P3OfflineNetwork)
            $after = Get-P3Protection $config
            Assert-P3ToolPins $manifest $Root
            $same = ($before | ConvertTo-Json -Depth 64 -Compress) -ceq ($after | ConvertTo-Json -Depth 64 -Compress)
            $networkSame = ($networkBefore | ConvertTo-Json -Compress) -ceq ($networkAfter | ConvertTo-Json -Compress)
            $outputExists = Test-Path -LiteralPath $config.outputRoot
            Write-P3NewJson (Join-Path $Root 'after.json') @{
                protection=$after;network=$networkAfter;protectionUnchanged=$same;networkUnchanged=$networkSame;outputRootExists=$outputExists
            }
            if (!$same -or !$networkSame -or $outputExists) { throw 'P3_AFTER_PROTECTION_CHANGED' }
            $result.protection.afterVerified = $true
        } catch { $result.laterErrors += (Get-P3SafeError $_ 'PROTECTION_AFTER') }
    }
}
$result.utc = [DateTime]::UtcNow.ToString('o')
$result.starts = $budget.starts
$result.samples = $budget.samples
$result.close = $close
if (!$result.error -and !$result.laterErrors.Count -and $null -ne $result.sample -and $close.status -ceq 'CLOSED') {
    $result.status = 'VERIFICATION_COMPLETED'
}
if (!$canWrite) { throw 'P3_ADMISSION_BEFORE_RECEIPT_ROOT' }
Write-P3NewJson (Join-Path $Root 'close-proof.json') $close
Write-P3NewJson (Join-Path $Root 'result.json') $result
