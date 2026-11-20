param([Parameter(Mandatory=$true)][string]$Root)
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
# Selected protection/P1 accessors copied from frozen03; capture and close are replaced below.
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
 Assert-P2SeventeenthFlatEvidencePins $Config.protection.flatEvidenceFiles
 $flat=@(Assert-P2FilePins $Config.protection.flatEvidenceFiles)
 Initialize-P2DirectoryId
 $dirs=@(foreach($p in $Config.protection.directories){$actual=Get-P2DirectoryPin $p.path;if((Normalize-P2DirectoryId $actual.id)-cne(Normalize-P2DirectoryId $p.id)-or$actual.sddl-cne$p.sddl){throw 'P2_PROTECTED_DIRECTORY_CHANGED'};$actual})
 $files=@(Assert-P2FilePins $Config.protection.files);$install=@(Assert-P2FilePins $Config.installPins)
 [ordered]@{directories=$dirs;files=$files;installPins=$install;additionalRoots=@(foreach($r in $Config.protection.additionalRoots){Get-P2TreePins $r});flatEvidenceFiles=$flat}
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

function Read-P2ProcessProperty($Object,[string]$Property){
 if($null-eq$Object){throw 'P2_PROCESS_PROPERTY_UNAVAILABLE'}
 $prop=$Object.PSObject.Properties[$Property];if($null-eq$prop){throw 'P2_PROCESS_PROPERTY_UNAVAILABLE'}
 # Read as a method: PowerShell otherwise converts some CLR getter exceptions
 # into null even under ErrorActionPreference=Stop.
 $value=$prop.GetType().GetProperty('Value').GetValue($prop,$null)
 return ,$value
}

function Assert-P2ProcessBinding($Actual,$Anchor,[switch]$ProcessOnly){
 $keys=@('mainPid','startedUtc','session','exe','account');if(!$ProcessOnly){$keys+=@('handle')}
 if($null-ne$Anchor.parentPid){$keys+=@('parentPid')}
 foreach($key in $keys){if($null-eq$Actual.$key-or$Actual.$key-cne$Anchor.$key){throw 'P2_PROCESS_ANCHOR_CHANGED'}}
}

function Get-P2CandidateSnapshot([string]$Install){
 $all=@(Get-CimInstance Win32_Process -ErrorAction Stop);if(!$all.Count-or@($all|Where-Object{$null-eq$_}).Count){throw 'P2_REMAINING_SNAPSHOT_UNAVAILABLE'}
 $remaining=@($all|Where-Object{($_.ExecutablePath-and$_.ExecutablePath.StartsWith($Install+'\',[StringComparison]::OrdinalIgnoreCase))-or$_.Name-in@('electron.exe','法律文书脱敏助手.exe','MineruHost.exe','SidecarHost.exe','PathBroker.exe')}|Select-Object ProcessId,ParentProcessId,ExecutablePath,Name)
 [ordered]@{completed=$true;remaining=$remaining;error=$null;errors=@()}
}

function Assert-P2CandidateSnapshot($Snapshot){
 if($null-eq$Snapshot-or$Snapshot.completed-isnot[bool]-or!$Snapshot.completed-or$Snapshot.remaining-isnot[array]-or$null-ne$Snapshot.error-or$Snapshot.errors-isnot[array]-or$Snapshot.errors.Count){throw 'P2_REMAINING_SNAPSHOT_UNAVAILABLE'}
}

function New-P2SeventeenthPidDiagnostics([string]$Status){
 [ordered]@{status=$Status;totalEnumerated=$null;mainPidCount=$null;differsCount=$null;unreadablePidCount=$null;
  snapshotAvailable=$null;firstFailedNode=$null;differsNodes=@()}
}

function Read-P2SeventeenthUiaMetadata($Object,[string]$Property){
 try{return ,(Read-R17SafeUiaProp $Object $Property)}catch{return $null}
}

function Get-P2SeventeenthPidDiffersDiagnostics($Elements,$Anchor,$TreeDiagnostics,[string]$Install,
 [scriptblock]$ReadProcesses={Get-CimInstance -ClassName Win32_Process -Property ProcessId,ParentProcessId,ExecutablePath -ErrorAction Stop}){
 $report=New-P2SeventeenthPidDiagnostics 'ENUMERATION_UNAVAILABLE'
 if($Elements-isnot[array]){return $report}
 $report.totalEnumerated=$Elements.Length
 if($Elements.Length-gt1800){$report.status='ENUMERATION_LIMIT_EXCEEDED';return $report}
 $report.status='COMPLETE';$report.mainPidCount=0;$report.differsCount=0;$report.unreadablePidCount=0
 if(!$Elements.Length){return $report}

 $mainPid=[long]$Anchor.mainPid
 $failedIndex=$TreeDiagnostics.failedIndex
 if($TreeDiagnostics.stage-cne'NODE'-or$TreeDiagnostics.enumeratedCount-ne$Elements.Length-or
   ($failedIndex-isnot[int]-and$failedIndex-isnot[long])-or$failedIndex-lt0-or$failedIndex-ge$Elements.Length){$failedIndex=-1}
 $live=@{}
 try{
  foreach($process in @(& $ReadProcesses)){
   $id=$process.ProcessId
   if(($id-isnot[uint32]-and$id-isnot[int]-and$id-isnot[long])-or$id-le0){continue}
   $key=[long]$id
   if($live.ContainsKey($key)){$live[$key]=$null}else{$live[$key]=$process}
  }
  $report.snapshotAvailable=$live.Count-gt0
 }catch{$live.Clear();$report.snapshotAvailable=$false}
 if(!$report.snapshotAvailable){$report.status='PARTIAL'}

 $lineage=@{}
 foreach($entry in $Anchor.lineage){
  if($entry.role-ceq'IGNORE'-and$entry.argumentKind-ceq'CHROMIUM_CHILD'){$lineage[[long]$entry.mainPid]='LINEAGE_CHROMIUM_CHILD'}
  elseif($entry.role-cin@('BOOTSTRAP','CMD')){$lineage[[long]$entry.mainPid]='LINEAGE_BOOTSTRAP_OR_CMD'}
 }
 $installPrefix=[IO.Path]::GetFullPath($Install).TrimEnd([char]'\')+'\'
 $exeNames=@('electron.exe','cmd.exe','法律文书脱敏助手.exe','PathBroker.exe','SidecarHost.exe','MineruHost.exe',
  'explorer.exe','dwm.exe','ctfmon.exe','msedgewebview2.exe','RuntimeBroker.exe','ApplicationFrameHost.exe','TextInputHost.exe')
 $controlTypes=@('Button','Calendar','CheckBox','ComboBox','Edit','Hyperlink','Image','ListItem','List','Menu','MenuBar',
  'MenuItem','ProgressBar','RadioButton','ScrollBar','Slider','Spinner','StatusBar','Tab','TabItem','Text','ToolBar',
  'ToolTip','Tree','TreeItem','Custom','Group','Thumb','DataGrid','DataItem','Document','SplitButton','Window','Pane',
  'Header','HeaderItem','Table','TitleBar','Separator','SemanticZoom','AppBar')
 $allowed=@{
  frameworkId=@('Chrome','Win32','WPF','WinForm','XAML','DirectUI')
  className=@('Chrome_WidgetWin_0','Chrome_WidgetWin_1','Chrome_RenderWidgetHostHWND','#32770','Edit','Button','Static',
   'ApplicationFrameWindow','Windows.UI.Core.CoreWindow','Microsoft.UI.Content.DesktopChildSiteBridge','Intermediate D3D Window')
  automationId=@('case-label')
 }
 $differs=[Collections.Generic.List[object]]::new()
 for($index=0;$index-lt$Elements.Length;$index++){
  $view=Read-P2SeventeenthUiaMetadata $Elements[$index] 'Current'
  $pidValue=Read-P2SeventeenthUiaMetadata $view 'ProcessId'
  $readable=($pidValue-is[int]-or$pidValue-is[long])-and$pidValue-gt0
  $isMain=$readable-and$pidValue-eq$mainPid
  if(!$readable){$report.unreadablePidCount++;$report.status='PARTIAL'}
  elseif($isMain){$report.mainPidCount++}
  if($index-ne$failedIndex-and(!$readable-or$isMain)){continue}

  $row=[ordered]@{index=$index;processId=$null;classification='PID_UNAVAILABLE';exeBasename=$null;parentIsMain=$null;
   controlType=$null;frameworkId=$null;className=$null;automationId=$null;nativeWindowHandleRelation='UNAVAILABLE';
   isEnabled=$null;isOffscreen=$null;isPassword=$null}
  if($readable){
   $row.processId=[long]$pidValue
   $process=$live[$row.processId];$path=$null
   if($null-ne$process){
    $parent=$process.ParentProcessId
    if(($parent-is[uint32]-or$parent-is[int]-or$parent-is[long])-and$parent-ge0){$row.parentIsMain=$parent-eq$mainPid}
    if($process.ExecutablePath-is[string]-and$process.ExecutablePath){
     try{
      if([IO.Path]::IsPathRooted($process.ExecutablePath)){$path=[IO.Path]::GetFullPath($process.ExecutablePath)}
     }catch{}
    }
    if($path){
     $basename=[IO.Path]::GetFileName($path)
     foreach($approved in $exeNames){if([string]::Equals($basename,$approved,[StringComparison]::OrdinalIgnoreCase)){$row.exeBasename=$approved;break}}
    }
   }
   $row.classification=if($isMain){'MAIN_GUI'}elseif($lineage.ContainsKey($row.processId)){$lineage[$row.processId]}
    elseif(!$path){$report.status='PARTIAL';'PROCESS_UNRESOLVED'}
    elseif($path.StartsWith($installPrefix,[StringComparison]::OrdinalIgnoreCase)){'SAME_INSTALL_CHILD_PROCESS'}
    else{'SYSTEM_OR_FOREIGN_PROCESS'}
  }

  $control=Read-P2SeventeenthUiaMetadata $view 'ControlType'
  $programmatic=Read-P2SeventeenthUiaMetadata $control 'ProgrammaticName'
  if($programmatic-is[string]-and$programmatic.StartsWith('ControlType.',[StringComparison]::Ordinal)-and
    $programmatic.Substring(12)-cin$controlTypes){$row.controlType=$programmatic}
  foreach($property in $allowed.Keys){
   $value=Read-P2SeventeenthUiaMetadata $view $property
   if($value-is[string]-and$value-cin$allowed[$property]){$row[$property]=$value}
  }
  $hwnd=Read-P2SeventeenthUiaMetadata $view 'NativeWindowHandle'
  if($hwnd-is[int]-or$hwnd-is[long]){
   $row.nativeWindowHandleRelation=if($hwnd-eq0){'NONE'}elseif([long]$hwnd-eq$Anchor.handle){'ANCHOR_WINDOW'}else{'DIFFERENT'}
  }
  foreach($property in @('isEnabled','isOffscreen','isPassword')){
   $value=Read-P2SeventeenthUiaMetadata $view $property
   if($value-is[bool]){$row[$property]=$value}
  }
  if($index-eq$failedIndex){$report.firstFailedNode=$row}
  if($readable-and!$isMain){$differs.Add($row)}
 }
 $report.differsNodes=$differs.ToArray();$report.differsCount=$differs.Count
 return $report
}

function Invoke-P2SingleSample($Anchor){
 if($script:P2Samples-ne0){throw 'P2_SAMPLE_BUDGET_SPENT'}
 Write-P2NewJson (Join-Path $script:P2Root 'sample.claim.json') ([ordered]@{run='p2-readiness-diag-20261120-17';utc=[DateTime]::UtcNow.ToString('o');maxSamples=1;anchor=$Anchor})
 $script:P2Samples++
 $capture=@{elements=$null;attempted=$false}
 $readElements={
  param($Root)
  if($capture.attempted){throw 'P2_UIA_ENUMERATION_BUDGET_SPENT'}
  $capture.attempted=$true
  $capture.elements=@($Root.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition))
  $capture.elements
 }.GetNewClosure()
 # PowerShell evaluates a scripted default. Return the reader as the parameter value.
 $readElementsDefault={$readElements}.GetNewClosure()
 $frozenTree=${function:Get-R17ReadinessTree}
 $sample=& {
  # The frozen function uses a simple parameter block. This local wrapper enables default binding.
  function Get-R17ReadinessTree {
   [CmdletBinding()]
   param($Main,[int]$Limit,[scriptblock]$ReadElements,[hashtable]$Diag)
   & $frozenTree @PSBoundParameters
  }
  $inheritedDefaults=$PSDefaultParameterValues
  $PSDefaultParameterValues=@{}
  foreach($key in $inheritedDefaults.Keys){$PSDefaultParameterValues[$key]=$inheritedDefaults[$key]}
  $PSDefaultParameterValues['Get-R17ReadinessTree:ReadElements']=$readElementsDefault
  Read-R17InitialSample $Anchor
 }
 if($sample.contextError){$sample.contextError='P2_MEASUREMENT_UNAVAILABLE'}
 $verdict=Get-R17InitialVerdict $sample
 try{$pidDiagnostics=Get-P2SeventeenthPidDiffersDiagnostics $capture.elements $Anchor $sample.treeDiagnostics $script:P2Config.install}
 catch{$pidDiagnostics=New-P2SeventeenthPidDiagnostics 'PROJECTION_UNAVAILABLE'}
 $sample|Add-Member -NotePropertyName pidDiffersDiagnostics -NotePropertyValue $pidDiagnostics
  # Freeze the original P1 verdict first; only its persisted envelope is projected.
  if($null-ne$sample.context){
   $safeContext=[ordered]@{};foreach($key in @('identity','session','elevated','psVersion','apartment','effectivePolicy','processPolicy','scopes')){$safeContext[$key]=$sample.context.$key}
   $line=$sample.context.commandLine;$known=$line-is[string]
   $safeContext.commandFlags=[ordered]@{noProfile=($known-and$line-match'(?i)-NoProfile\b');nonInteractive=($known-and$line-match'(?i)-NonInteractive\b');sta=($known-and$line-match'(?i)-STA\b');hidden=($known-and$line-match'(?i)-WindowStyle\s+Hidden\b');encodedCommand=($known-and$line-match'(?i)-EncodedCommand\b');noBypass=($known-and$line-notmatch'(?i)-(?:ExecutionPolicy|ep)\s+Bypass')};$sample.context=[pscustomobject]$safeContext
  }
  if($null-ne$sample.product){$safeProduct=[ordered]@{};foreach($key in @('mainPid','startedUtc','exe','mainSha256','entry','identity','session')){$safeProduct[$key]=$sample.product.$key};$safeProduct.expectedApplicationName='法律文书脱敏助手';$sample.product=[pscustomobject]$safeProduct}
  $sample.fields=@(foreach($field in $sample.fields){$safeField=[ordered]@{};foreach($key in @('type','pid','password','enabled','offscreen','readOnly','rect')){$safeField[$key]=$field.$key};$value=$field.value;$safeField.valueType=$(if($null-ne$value){$value.GetType().FullName}else{$null});$safeField.valueChars=$(if($value-is[string]){$value.Length}else{$null});[pscustomobject]$safeField})
 $sample|Add-Member -NotePropertyName visible -NotePropertyValue ([ordered]@{mainRect=$sample.mainRect;fields=@($sample.fields|Select-Object type,pid,enabled,offscreen,readOnly,rect);buttons=$sample.buttons}) -Force
 [ordered]@{sample=$sample;verdict=$verdict}
}

function Assert-P2Manifest([string]$Directory){
 $item=Assert-P2Plain $Directory;if(!$item.PSIsContainer){throw 'P2_ROOT_DIRECTORY_REQUIRED'}
 $dependencies=@('config.json','diagnose.ps1','readiness.ps1','driver.mjs','prepare.mjs','transport.mjs','recorder.ps1','provider.ps1','runner.ps1','entry.ps1','native-entry.ps1','query-pin.cs','process-snapshot.cs','window-metadata.cs')
 $expected=$dependencies+@('manifest.json');$actual=@(Get-ChildItem -LiteralPath $Directory -Force -ErrorAction Stop)
 if($actual.Count-ne15-or@($actual|Where-Object{$_.PSIsContainer-or$_.Name-cnotin$expected}).Count){throw 'P2_INITIAL_ROOT_COLLISION'}
 foreach($file in $actual){$null=Assert-P2Plain $file.FullName}
 $m=Read-P2Json (Join-Path $Directory 'manifest.json')
 if($m.kind-cne'WB08_P2_TOOL_MANIFEST'-or$m.run-cne'p2-readiness-diag-20261120-17'-or$m.files-isnot[array]-or$m.files.Count-ne14){throw 'P2_MANIFEST_SCHEMA'}
 $seen=@{};$pins=@(foreach($row in $m.files){
  if($row.name-isnot[string]-or$row.name-cnotin$dependencies-or$seen.ContainsKey($row.name.ToLowerInvariant())-or$row.sha256-cnotmatch'^[a-f0-9]{64}$'-or($row.bytes-isnot[int]-and$row.bytes-isnot[long])-or$row.bytes-lt0){throw 'P2_MANIFEST_CLOSURE'}
  $seen[$row.name.ToLowerInvariant()]=$true;$pin=Get-P2FilePin (Join-Path $Directory $row.name)
  if($pin.bytes-ne$row.bytes-or$pin.sha256-cne$row.sha256){throw 'P2_MANIFEST_PIN_CHANGED'}
  [ordered]@{name=$row.name;bytes=$pin.bytes;sha256=$pin.sha256}
 })
 [pscustomobject]@{files=$pins;sha256=(Get-P2FilePin (Join-Path $Directory 'manifest.json')).sha256}
}
function Get-P2SeventeenthAdditionalRoots {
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
  'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-seventeenth-network-precheck-20261120-17')
}
function Get-P2SeventeenthRecorderConfig($Config){
 $defaults=@{pollMs=20;maxGapMs=100;maxCallMs=100;maxCaptureMs=1500;maxFrames=50;maxPins=32;maxRecords=200}
 foreach($key in $defaults.Keys){$value=$Config.recorder.$key;if(($value-isnot[int]-and$value-isnot[long])-or$value-ne$defaults[$key]){throw 'P2_RECORDER_EXACT_BUDGET_REQUIRED'}}
 $copy=@{install=$Config.install;account=$Config.account;session=$Config.session};foreach($key in $defaults.Keys){$copy[$key]=$defaults[$key]};$copy
}
function Get-P2SeventeenthFlatEvidencePaths {
 $prefix='C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-protection-paths-20261117-01-'
 @('paths.json','collector.ps1','probe.ps1','manifest.json','stage-meta.json','measurement.claim.json','result.json','result-meta.json','task.xml','cleanup.json')|ForEach-Object{$prefix+$_}
}
function Assert-P2SeventeenthFlatEvidencePins($Pins) {
 $expected=@(Get-P2SeventeenthFlatEvidencePaths)
 if($Pins-isnot[array]-or$Pins.Count-ne10){throw 'P2_FLAT_EVIDENCE_SCHEMA'}
 for($index=0;$index-lt10;$index++) {
  $pin=$Pins[$index];if($null-eq$pin){throw 'P2_FLAT_EVIDENCE_SCHEMA'}
  $keys=if($pin-is[Collections.IDictionary]){@($pin.Keys)}else{@($pin.PSObject.Properties.Name)}
  if($keys.Count-ne3-or($keys|Sort-Object)-join','-cne'bytes,path,sha256'-or$pin.path-isnot[string]-or$pin.path-cne$expected[$index]-or($pin.bytes-isnot[int]-and$pin.bytes-isnot[long])-or$pin.bytes-lt0-or$pin.sha256-isnot[string]-or$pin.sha256-cnotmatch'^[a-f0-9]{64}$'){throw 'P2_FLAT_EVIDENCE_SCHEMA'}
 }
}
function Assert-P2Config($Config,[string]$Directory){
 if($Config.kind-cne'WB08_P2_READINESS_DIAGNOSTIC'-or$Config.run-cne'p2-readiness-diag-20261120-17'-or$Directory-cne'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261120-17'-or$Config.guestRoot-cne$Directory-or$Config.outputRoot-cne'C:\Users\小李\Desktop\WB08只读诊断-P2-20261120-17'-or$Config.install-cne'C:\PaddleCandidate-05\CaseRedactor-Paddle'-or$Config.account-cne'DESKTOP-NTBK127\小李'-or$Config.session-isnot[int]-or$Config.session-ne1-or$Config.budget.maxStarts-ne1-or$Config.budget.maxSamples-ne1-or$Config.maxWaitSeconds-ne30){throw 'P2_EXACT_CONFIG_REQUIRED'}
 $null=Get-P2SeventeenthRecorderConfig $Config
 Assert-P2SeventeenthFlatEvidencePins $Config.protection.flatEvidenceFiles
 if(@($Config.installPins).Count-ne5-or@($Config.protection.directories).Count-ne197-or@($Config.protection.files).Count-ne651-or(@($Config.protection.additionalRoots)-join'|')-cne((Get-P2SeventeenthAdditionalRoots)-join'|')){throw 'P2_PROTECTION_CONFIG_REQUIRED'}
 $parent=Assert-P2Plain ([IO.Path]::GetDirectoryName($Config.outputRoot));if(!$parent.PSIsContainer-or(Test-Path -LiteralPath $Config.outputRoot)){throw 'P2_OUTPUT_COLLISION'}
 foreach($set in @(@($Config.protection.directories),@($Config.protection.files),@($Config.installPins))){$seen=@{};foreach($row in $set){if($row.path-isnot[string]-or![IO.Path]::IsPathRooted($row.path)-or[IO.Path]::GetFullPath($row.path)-cne$row.path-or$seen.ContainsKey($row.path.ToLowerInvariant())){throw 'P2_PROTECTION_PATH_INVALID'};$seen[$row.path.ToLowerInvariant()]=$true}}
 foreach($pin in $Config.installPins){if(!$pin.path.StartsWith($Config.install+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'P2_INSTALL_PIN_OUTSIDE_INSTALL'}}
}
function ConvertTo-P2SeventeenthSafeContext($Context){
 $safe=[ordered]@{};foreach($key in @('identity','session','elevated','psVersion','apartment','effectivePolicy','processPolicy','scopes')){$safe[$key]=$Context.$key};$safe.originalCommandVerified=$true;[pscustomobject]$safe
}
function Import-P2SeventeenthRecorder([string]$Directory){
 # Return definitions to be dot-sourced in the owning guest script scope.
 $names=@('recorder.ps1','provider.ps1','runner.ps1','entry.ps1','native-entry.ps1')
 $parts=@(foreach($name in $names){$text=[IO.File]::ReadAllText((Join-Path $Directory $name),[Text.UTF8Encoding]::new($false,$true));$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$t,[ref]$e);if($e.Count-or@($a.EndBlock.Statements|Where-Object{$_-isnot[Management.Automation.Language.FunctionDefinitionAst]}).Count){throw 'P2_RECORDER_DEFINITIONS_REQUIRED'};$text})
 $parts-join"`n"
}
function Start-P2SeventeenthOriginalEntry([string]$Install,$Budget,[scriptblock]$StartProcess=$null,[string]$RunRoot){
 $ErrorActionPreference='Stop'
 if($Budget.starts-isnot[int]-or$Budget.starts-ne0){throw 'P2_START_BUDGET_SPENT'}
 if($null-eq$StartProcess){$StartProcess={param($directory,$receipts)Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\cmd.exe') -WorkingDirectory $directory -ArgumentList '/d /c start-portable.cmd' -WindowStyle Hidden -RedirectStandardOutput (Join-Path $receipts 'start.stdout.txt') -RedirectStandardError (Join-Path $receipts 'start.stderr.txt') -PassThru}}
 # This is the actual original-entry attempt counter; recorder.reference productStarts remains zero.
 $Budget.starts++;$Budget.launchAttempted=$true
 & $StartProcess $Install $RunRoot
}
function Invoke-P2SeventeenthCapture($Config,[string]$ModuleRoot,$Session,$Dependencies=$null){
 $ErrorActionPreference='Stop';$recorderConfig=Get-P2SeventeenthRecorderConfig $Config;$Session.config=$recorderConfig
 if($null-eq$Dependencies){$Dependencies=@{StartRunner={param($c,$r)Start-P2RecorderRunner -Config $c -ModuleRoot $r};CallerProvider=$null;StartProcess=$null}}
 $Session.runner=& $Dependencies.StartRunner $recorderConfig $ModuleRoot
 $startFunction=${function:Start-P2SeventeenthOriginalEntry};$budget=$Session.budget;$startProcess=$Dependencies.StartProcess;$receipts=$Config.guestRoot
 $start={param($directory)& $startFunction $directory $budget $startProcess $receipts}.GetNewClosure()
 $Session.callbacks=New-P2RecorderNativeEntryCallbacks $recorderConfig $Dependencies.CallerProvider $start -ModuleRoot $ModuleRoot
 $Session.entry=Invoke-P2RecorderLegacyEntry $Session.runner $recorderConfig $Config.run $Session.callbacks -ModuleRoot $ModuleRoot
 $Session.entry
}
function Get-P2ProcessIdentity([int]$ProcessId){
 if($null-eq$script:P2Session.guiPin-or$script:P2Session.guiPin.Pid-ne$ProcessId){throw 'P2_GUI_QUERY_PIN_REQUIRED'}
 & $script:P2Session.guiProvider.Metadata $script:P2Session.guiPin $null
}
function Add-P2SeventeenthWrapperRecovery($Process,$Failure){
 if($null-eq$script:P2WrapperRecovery){$script:P2WrapperRecovery=[Collections.Generic.List[object]]::new()}
 foreach($resource in $script:P2WrapperRecovery){if([object]::ReferenceEquals($resource.process,$Process)){return}}
 $script:P2WrapperRecovery.Add(@{process=$Process;failure=$Failure})
}
function Get-StepProcess {
 $p=Get-P2ProcessIdentity $script:P2Anchor.mainPid;Assert-P2ProcessBinding $p $script:P2Anchor
 $mainPin=@($script:P2Config.installPins|Where-Object{$_.path-ceq(Join-Path $script:P2Config.install 'out\main\index.js')});if($mainPin.Count-ne1){throw 'P2_MAIN_PIN_REQUIRED'};$null=Assert-P2FilePins $mainPin
 # Title is read only for the unchanged P1 product context sample.
 $live=Get-Process -Id $p.mainPid -ErrorAction Stop
 try{$title=Read-P2ProcessProperty $live 'MainWindowTitle';if($title-isnot[string]){throw 'P2_P1_TITLE_UNAVAILABLE'}}finally{try{$live.Dispose()}catch{Add-P2SeventeenthWrapperRecovery $live (Get-P2SafeError $_ 'P1_WRAPPER_RELEASE');throw}}
 [ordered]@{mainPid=$p.mainPid;startedUtc=$p.startedUtc;exe=$p.exe;mainSha256=$mainPin[0].sha256;entry=$script:P2Anchor.entry;title=$title;identity=$p.account;session=$p.session}
}
function Get-R17Main {
 $p=Get-P2ProcessIdentity $script:P2Anchor.mainPid;Assert-P2ProcessBinding $p $script:P2Anchor
 $main=[Windows.Automation.AutomationElement]::FromHandle([intptr]$p.handle);$state=$main.Current
 if($state.ProcessId-ne$p.mainPid-or$state.NativeWindowHandle-ne$p.handle-or$state.ClassName-cne'Chrome_WidgetWin_1'){throw 'P2_MAIN_UIA_ANCHOR_CHANGED'};$main
}
function Test-P2CloseProof($Close){
 ($null-ne$Close-and$Close.status-ceq'CLOSED'-and$Close.forceUsed-is[bool]-and!$Close.forceUsed-and$Close.normalCloseRequested-is[bool]-and$Close.normalCloseRequested-and$Close.closeCalls-eq1-and$Close.anchor.role-ceq'GUI'-and$Close.anchor.bindingStage-ceq'WINDOW'-and$Close.remainingChecked-is[bool]-and$Close.remainingChecked-and$Close.remaining-is[array]-and$Close.remaining.Count-eq0-and$null-eq$Close.error-and$null-eq$Close.remainingError-and$Close.errors-is[array]-and$Close.errors.Count-eq0-and$Close.exitProof.checked-eq$true-and$Close.exitProof.exited-eq$true-and$Close.exitProof.pid-eq$Close.anchor.mainPid-and$Close.exitProof.startedUtc-ceq$Close.anchor.startedUtc-and$Close.exitProof.source-ceq'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE')
}
function Close-P2SeventeenthOwnedProcess($Anchor,[string]$Install,$Pin,$Provider,$Dependencies=$null){
 $ErrorActionPreference='Stop'
 $r=[ordered]@{status='UNKNOWN';normalCloseRequested=$false;closeCalls=0;forceUsed=$false;anchor=$Anchor;before=$null;exitProof=$null;remaining=$null;remainingChecked=$false;error=$null;remainingError=$null;errors=@()};$live=$null
 if($null-eq$Dependencies){$Dependencies=@{ReadProcess={param($id)Get-Process -Id $id -ErrorAction Stop};Snapshot={param($i)Get-P2CandidateSnapshot $i};Sleep={param($ms)Start-Sleep -Milliseconds $ms}}}
 try {
  if($null-eq$Anchor-or$Anchor.role-cne'GUI'-or$Anchor.bindingStage-cne'WINDOW'-or$Anchor.handle-le0-or$null-eq$Pin-or$Pin.Pid-ne$Anchor.mainPid-or$Pin.StartedUtc-cne$Anchor.startedUtc){throw 'P2_CLOSE_GUI_ANCHOR_REQUIRED'}
  $actual=& $Provider.Metadata $Pin $null;Assert-P2ProcessBinding $actual $Anchor;$r.before=$actual
  $before=$Pin.ExitProof();if($before.Checked-isnot[bool]-or!$before.Checked-or$before.Exited-isnot[bool]-or$before.Exited){throw 'P2_CLOSE_GUI_ALREADY_EXITED_OR_UNKNOWN'}
  $live=& $Dependencies.ReadProcess $Anchor.mainPid
  if($live.Id-ne$Anchor.mainPid-or$live.MainWindowHandle-isnot[IntPtr]-or$live.MainWindowHandle.ToInt64()-ne$Anchor.handle){throw 'P2_CLOSE_PROCESS_WINDOW_CHANGED'}
  $again=& $Provider.Metadata $Pin $null;Assert-P2ProcessBinding $again $Anchor
  $r.closeCalls=1;$accepted=$live.CloseMainWindow();if($accepted-isnot[bool]-or!$accepted){throw 'P2_NORMAL_CLOSE_REFUSED'};$r.normalCloseRequested=$true
  $clock=[Diagnostics.Stopwatch]::StartNew()
  do {
   $proof=$Pin.ExitProof()
   if($proof.Checked-isnot[bool]-or!$proof.Checked-or$proof.Exited-isnot[bool]){throw 'P2_CLOSE_EXIT_UNAVAILABLE'}
   if($proof.Exited){if($proof.ExitUtc-isnot[string]-or$proof.Source-cne'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE'){throw 'P2_CLOSE_EXIT_UNAVAILABLE'};$r.exitProof=[ordered]@{checked=$true;exited=$true;exitUtc=$proof.ExitUtc;pid=$Pin.Pid;startedUtc=$Pin.StartedUtc;source=$proof.Source}}
   $snapshot=& $Dependencies.Snapshot $Install;Assert-P2CandidateSnapshot $snapshot;$r.remaining=@($snapshot.remaining);$r.remainingChecked=$true
   if($null-ne$r.exitProof-and$r.remaining.Count-eq0){$r.status='CLOSED';break}
   & $Dependencies.Sleep 250
  }while($clock.Elapsed.TotalSeconds-lt25)
  if($r.status-cne'CLOSED'){throw 'P2_NORMAL_CLOSE_INCOMPLETE'}
 } catch {
  $r.error=Get-P2SafeError $_ 'CLOSE';$r.errors+=@($r.error);$r.status='UNKNOWN';$r.remaining=$null;$r.remainingChecked=$false
  try{$last=& $Dependencies.Snapshot $Install;Assert-P2CandidateSnapshot $last;$r.remaining=@($last.remaining);$r.remainingChecked=$true}catch{$r.remainingError=Get-P2SafeError $_ 'CLOSE_REMAINING';$r.errors+=@($r.remainingError)}
 } finally {
  if($null-ne$live){try{$live.Dispose()}catch{$errorView=Get-P2SafeError $_ 'CLOSE_WRAPPER_RELEASE';Add-P2SeventeenthWrapperRecovery $live $errorView;$r.errors+=@($errorView);if(!$r.error){$r.error=$errorView};$r.status='UNKNOWN'}}
 }
 [pscustomobject]$r
}
# The pinned recorder entry returns a scalar-only failure view. Copy just its metadata evidence.
function Copy-P2SeventeenthEntryMetadataFailure($Failure){
 if($null-eq$Failure-or$null-eq$Failure.metadataSubstage){return $null}
 [ordered]@{
  metadataSubstage=$Failure.metadataSubstage;reasonCode=$Failure.reasonCode
  fieldCode=$Failure.fieldCode;observedClrType=$Failure.observedClrType
  cachedSnapshotPid=$Failure.cachedSnapshotPid;cachedSnapshotParentPid=$Failure.cachedSnapshotParentPid
  cachedSnapshotName=$Failure.cachedSnapshotName;cachedPinStartedUtc=$Failure.cachedPinStartedUtc
 }
}

function Stop-P2SeventeenthRecorderSession($Session){
 $ErrorActionPreference='Stop';$errors=@();$entryCleanup=[pscustomobject]@{verified=$true;remainingCount=0;errors=@()};$callbacksCleanup=[pscustomobject]@{verified=$true;remainingCount=0;errors=@()};$guiCleanup=[pscustomobject]@{complete=$true;remaining=@();errors=@();error=$null};$report=$null
 if($null-ne$Session.wrapperRecovery){foreach($resource in @($Session.wrapperRecovery.ToArray())){try{$resource.process.Dispose();$null=$Session.wrapperRecovery.Remove($resource)}catch{$errors+=@(Get-P2SafeError $_ 'WRAPPER_RELEASE')}}}
 if($Session.runner){try{$entryCleanup=Retry-P2RecorderEntryCleanup $Session.runner}catch{$errors+=@(Get-P2SafeError $_ 'CALLER_HANDOFF_CLEANUP');$entryCleanup.verified=$false}}
 if($Session.callbacks){
  if($entryCleanup.verified){try{$callbacksCleanup=& $Session.callbacks.CleanupCaller}catch{$errors+=@(Get-P2SafeError $_ 'CALLER_CLEANUP');$callbacksCleanup.verified=$false}}
  else {$callbacksCleanup.verified=$false}
 }
 if($Session.guiProvider){
  if($Session.guiPin){try{$ok=& $Session.guiProvider.Release $Session.guiPin;if($ok-isnot[bool]-or!$ok){throw 'P2_GUI_PIN_RELEASE_UNVERIFIED'}}catch{$errors+=@(Get-P2SafeError $_ 'GUI_PIN_RELEASE')}}
  try{$guiCleanup=& $Session.guiProvider.Remaining;if($guiCleanup.complete-isnot[bool]-or!$guiCleanup.complete-or$guiCleanup.remaining-isnot[array]-or$guiCleanup.remaining.Count-or$null-ne$guiCleanup.error-or$guiCleanup.errors-isnot[array]-or$guiCleanup.errors.Count){throw 'P2_GUI_PIN_REMAINING_UNVERIFIED'}}catch{$errors+=@(Get-P2SafeError $_ 'GUI_PIN_REMAINING');$guiCleanup=[pscustomobject]@{complete=$false;remaining=$null;errors=@();error=$null}}
 }
 # Worker Stop is deliberately after the single sample and normal-close attempt.
 if($Session.runner){try{$report=Stop-P2RecorderRunner $Session.runner}catch{$errors+=@(Get-P2SafeError $_ 'RECORDER_STOP');try{$report=Get-P2RecorderRunnerReport $Session.runner}catch{$errors+=@(Get-P2SafeError $_ 'RECORDER_FINAL_REPORT')}}}
 $wrapperRemainingCount=$(if($null-ne$Session.wrapperRecovery){$Session.wrapperRecovery.Count}else{0})
 [pscustomobject]@{recorder=$report;callerCleanup=[pscustomobject]@{verified=($entryCleanup.verified-eq$true-and$callbacksCleanup.verified-eq$true-and$guiCleanup.complete-eq$true-and$errors.Count-eq0-and$wrapperRemainingCount-eq0);entry=$entryCleanup;callbacks=$callbacksCleanup;gui=$guiCleanup;wrapperRemainingCount=$wrapperRemainingCount;errors=$errors}}
}

$script:P2Root=$Root;$script:P2Config=$null;$script:P2Anchor=$null;$script:P2Samples=0
$script:P2WrapperRecovery=[Collections.Generic.List[object]]::new()
$script:P2Session=@{budget=@{starts=[int]0;launchAttempted=$false};runner=$null;callbacks=$null;entry=$null;guiProvider=$null;guiPin=$null;wrapperRecovery=$script:P2WrapperRecovery}
$stage='ADMISSION';$firstError=$null;$laterErrors=@();$manifest=$null;$before=$null;$after=$null;$observation=$null;$close=$null;$admitted=$false;$canWriteResult=$false;$finalRecorder=$null;$callerCleanup=$null;$entryFailure=$null
try {
 if($Root-cne'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261120-17'-or![IO.Path]::IsPathRooted($Root)-or[IO.Path]::GetFullPath($Root)-cne$Root){throw 'P2_CANONICAL_ABSOLUTE_ROOT_REQUIRED'}
 $manifest=Assert-P2Manifest $Root;$script:P2Config=Read-P2Json (Join-Path $Root 'config.json');Assert-P2Config $script:P2Config $Root;$canWriteResult=$true
 $context=Get-P2Context;Assert-P2OrdinaryContext $context;$network=@(Get-P2OfflineNetwork)
 $initial=Get-P2CandidateSnapshot $script:P2Config.install;Assert-P2CandidateSnapshot $initial;if($initial.remaining.Count){throw 'P2_PRODUCT_ALREADY_RUNNING'}
 $stage='PROTECTION_BEFORE';$protection=Get-P2Protection $script:P2Config;Assert-P2ToolPins $manifest $Root
 $before=[ordered]@{kind='WB08_P2_BEFORE';run=$script:P2Config.run;utc=[DateTime]::UtcNow.ToString('o');context=(ConvertTo-P2SeventeenthSafeContext $context);network=$network;protection=$protection;manifest=$manifest};$admitted=$true
 Write-P2NewJson (Join-Path $Root 'start.claim.json') ([ordered]@{run=$script:P2Config.run;utc=[DateTime]::UtcNow.ToString('o');maxStarts=1;maxSamples=1})
 if(Test-Path -LiteralPath $script:P2Config.outputRoot){throw 'P2_OUTPUT_COLLISION'};[void][IO.Directory]::CreateDirectory($script:P2Config.outputRoot)
 Write-P2NewJson (Join-Path $Root 'before.json') $before
 Add-Type -AssemblyName UIAutomationClient;Add-Type -AssemblyName UIAutomationTypes
 . ([scriptblock]::Create((Get-P2ReadinessDefinitions (Join-Path $Root 'readiness.ps1'))))
 . ([scriptblock]::Create((Import-P2SeventeenthRecorder $Root)))
 $RunDir=$Root;$Install=$script:P2Config.install
 foreach($name in @('ELECTRON_RUN_AS_NODE','ELECTRON_RENDERER_URL','T011_SMOKE','NODE_OPTIONS','CASE_REDACTOR_INSTALL_ROOT')){[Environment]::SetEnvironmentVariable($name,$null,'Process')}
 $stage='WINDOW';$entry=Invoke-P2SeventeenthCapture $script:P2Config $Root $script:P2Session
 $entryFailure=Copy-P2SeventeenthEntryMetadataFailure $entry.failure
 if($entry.anchor){$script:P2Anchor=$entry.anchor}
 if($entry.failure-or$null-eq$script:P2Anchor){throw 'P2_RECORDER_ENTRY_UNPROVEN'}
 Write-P2NewJson (Join-Path $Root 'anchor.json') $script:P2Anchor
 $script:P2Session.guiProvider=New-P2NativeProvider $script:P2Session.config $null -ModuleRoot $Root
 $script:P2Session.guiPin=& $script:P2Session.guiProvider.Pin ([pscustomobject]@{pid=[int]$script:P2Anchor.mainPid})
 $gui=Get-P2ProcessIdentity $script:P2Anchor.mainPid;Assert-P2ProcessBinding $gui $script:P2Anchor
 $stage='SAMPLE';$observation=Invoke-P2SingleSample $script:P2Anchor
} catch {$firstError=Get-P2SafeError $_ $stage}
finally {
 if($script:P2Session.budget.launchAttempted){$close=Close-P2SeventeenthOwnedProcess $script:P2Anchor $script:P2Config.install $script:P2Session.guiPin $script:P2Session.guiProvider;if($close.error){if(!$firstError){$firstError=$close.error}else{$laterErrors+=@($close.error)}};if($close.remainingError){$laterErrors+=@($close.remainingError)}}
 else {$close=[pscustomobject]@{status='NOT_STARTED';normalCloseRequested=$false;closeCalls=0;forceUsed=$false;anchor=$null;before=$null;exitProof=$null;remaining=@();remainingChecked=$false;error=$null;remainingError=$null;errors=@()}}
 $cleanup=Stop-P2SeventeenthRecorderSession $script:P2Session;$finalRecorder=$cleanup.recorder;$callerCleanup=$cleanup.callerCleanup
 if(!$callerCleanup.verified-or$null-eq$finalRecorder-or$finalRecorder.cleanup.verified-ne$true){$safe=[ordered]@{stage='PIN_RELEASE';code='P2_RECORDER_CLEANUP_UNVERIFIED';type=$null;hresult=$null};if(!$firstError){$firstError=$safe}else{$laterErrors+=@($safe)}}
 if($canWriteResult){foreach($receipt in @(@('recorder-report.json',$finalRecorder),@('close-proof.json',$close))){try{Write-P2NewJson (Join-Path $Root $receipt[0]) $receipt[1]}catch{$laterErrors+=@(Get-P2SafeError $_ 'RECORDER_RECEIPT')}}}
 if($admitted){
  try {
   if($observation){Write-P2NewJson (Join-Path $Root 'sample.json') ([ordered]@{kind='WB08_P2_SINGLE_SAMPLE';run=$script:P2Config.run;samples=$script:P2Samples;observation=$observation})}
   $stage='PROTECTION_AFTER';$endProtection=Get-P2Protection $script:P2Config;if(($endProtection|ConvertTo-Json -Depth 64 -Compress)-cne($before.protection|ConvertTo-Json -Depth 64 -Compress)){throw 'P2_OLD_PROTECTION_CHANGED'}
   $endContext=Get-P2Context;Assert-P2OrdinaryContext $endContext;$endNetwork=@(Get-P2OfflineNetwork);if(($endNetwork|ConvertTo-Json -Compress)-cne($before.network|ConvertTo-Json -Compress)){throw 'P2_NETWORK_CONTEXT_CHANGED'}
   Assert-P2ToolPins $manifest $Root;$output=Get-P2TreePins $script:P2Config.outputRoot;if($output.files.Count-ne0-or$output.directories.Count-ne1){throw 'P2_OUTPUT_NOT_EMPTY'}
   $after=[ordered]@{kind='WB08_P2_AFTER';run=$script:P2Config.run;utc=[DateTime]::UtcNow.ToString('o');context=(ConvertTo-P2SeventeenthSafeContext $endContext);network=$endNetwork;protection=$endProtection;protectionUnchanged=$true;output=$output};Write-P2NewJson (Join-Path $Root 'after.json') $after
  } catch {$safe=Get-P2SafeError $_ $stage;if(!$firstError){$firstError=$safe}else{$laterErrors+=@($safe)};if(!$after){$after=[ordered]@{kind='WB08_P2_AFTER';run=$script:P2Config.run;utc=[DateTime]::UtcNow.ToString('o');protectionUnchanged=$false;error=$safe};try{Write-P2NewJson (Join-Path $Root 'after.json') $after}catch{$laterErrors+=@(Get-P2SafeError $_ 'AFTER_RECEIPT')}}}
 }
}
$result=[ordered]@{schemaVersion=1;kind='WB08_P2_READINESS_DIAGNOSTIC_RESULT';run='p2-readiness-diag-20261120-17';utc=[DateTime]::UtcNow.ToString('o');status='FAIL';maxStarts=1;starts=$script:P2Session.budget.starts;maxSamples=1;samples=$script:P2Samples;anchor=$script:P2Anchor;verdict=$(if($observation){$observation.verdict}else{$null});close=$close;recorder=$finalRecorder;entryFailure=$entryFailure;callerCleanup=$callerCleanup;protection=[ordered]@{beforeVerified=($null-ne$before);afterVerified=($null-ne$after-and$after.protectionUnchanged-eq$true);oldDirectories=197;oldFiles=651;additionalRoots=58;flatEvidenceFiles=10};error=$firstError;laterErrors=$laterErrors;forceUsed=$false;caseCreated=$false;businessReplayed=$false;fullR4PassClaimed=$false;nextRoundAllowed=$false;functionalAcceptance=$false;formalAcceptance=$false;distributionAllowed=$false;productionReady=$false}
$result.launchLineage=$(if($finalRecorder){@($finalRecorder.nodes)}else{@()})
if(!$firstError-and$laterErrors-is[array]-and$laterErrors.Count-eq0-and$observation-and(Test-P2CloseProof $close)-and$after.protectionUnchanged-eq$true-and$finalRecorder.cleanup.verified-eq$true-and$callerCleanup.verified-eq$true){$result.status='DIAGNOSTIC_COMPLETED'}
if($canWriteResult){Write-P2NewJson (Join-Path $Root 'result.json') $result}
$result
