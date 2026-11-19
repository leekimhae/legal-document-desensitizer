import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const dir=path.resolve('tools/wb08/p2-recorder');
const q=s=>"'"+s.replaceAll("'","''")+"'";
const fake=`
public sealed class ProviderQueryFake : Wb08.P2Recorder.IQueryApi {
 public bool CloseOk=true,TimesOk=true; public int ActualPid=71,Closes,WaitDelay,Error=6;public uint WaitResult=258;
 public long Born=System.DateTime.Parse("2026-11-17T00:00:00Z").ToUniversalTime().ToFileTimeUtc();
 public long Exit=System.DateTime.Parse("2026-11-17T00:00:00.150Z").ToUniversalTime().ToFileTimeUtc();
 public System.IntPtr Open(uint access,bool inherit,int pid){return new System.IntPtr(12345);}
 public bool Times(System.IntPtr h,out long born,out long exit){born=Born;exit=Exit;return TimesOk;}
 public uint Pid(System.IntPtr h){return (uint)ActualPid;}
 public uint Wait(System.IntPtr h){if(WaitDelay>0)System.Threading.Thread.Sleep(WaitDelay);return WaitResult;}
 public bool Close(System.IntPtr h){Closes++;return CloseOk;}public int LastError{get{return Error;}}
}
public sealed class ProviderSnapshotFake : Wb08.P2Recorder.IProcessSnapshotApi {
 public bool CloseOk=true,FirstOk=true;public int Closes;public int LastError{get{return FirstOk?18:5;}}
 public System.IntPtr Create(uint f,uint p){return new System.IntPtr(54321);}
 public bool First(System.IntPtr h,out Wb08.P2Recorder.ProcessRow row){row=new Wb08.P2Recorder.ProcessRow(4,0,"System");return FirstOk;}
 public bool Next(System.IntPtr h,out Wb08.P2Recorder.ProcessRow row){row=null;return false;}
 public bool Close(System.IntPtr h){Closes++;return CloseOk;}
}
public sealed class ProviderWindowFake : Wb08.P2Recorder.IWindowMetadataApi {
 public long[] Handles(){return new long[0];}public int OwnerPid(long h){return 71;}
 public bool Visible(long h){return true;}public string ClassName(long h){return "Chrome_WidgetWin_1";}
}`;
const seed=`
$query=[ProviderQueryFake]::new();$snapshot=[ProviderSnapshotFake]::new();$watch=[Diagnostics.Stopwatch]::StartNew()
$t0=[DateTime]::Parse('2026-11-17T00:00:00Z').ToUniversalTime();$clock=@{ms=[long]100;utcCalls=0;mode='normal'}
$raw=[pscustomobject]@{pid=[int]71;parentPid=[int]90;startedUtc=$t0.ToString('o');session=[int]1;account='fixture\\user';exe='C:\\fixture\\runtime\\electron\\electron.exe';commandLine='"C:\\fixture\\runtime\\electron\\electron.exe" "C:\\fixture\\tools\\portable-start.mjs"';handle=[long]0;visible=$false;windowPid=[int]0}
$config=@{install='C:\\fixture';account='fixture\\user';session=1;maxCallMs=100}
$deps=@{QueryApi=$query;SnapshotApi=$snapshot;CurrentPid=[int]71;Clock={$clock.ms}.GetNewClosure();UtcNow={
 $clock.utcCalls++;if($clock.mode-ceq'advance'){$clock.ms+=20};if($clock.mode-ceq'backwards'){$clock.ms-=20};$t0.AddMilliseconds($clock.ms)
}.GetNewClosure();ReadMetadata={param($id)$raw}.GetNewClosure()}
`;
function run(body){
 assert.ok(fs.existsSync(path.join(dir,'provider.ps1')),'P2_REAL_PROVIDER_NOT_IMPLEMENTED');
 const code=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$parts=@(${q(path.join(dir,'query-pin.cs'))},${q(path.join(dir,'process-snapshot.cs'))},${q(path.join(dir,'window-metadata.cs'))});$src=($parts|ForEach-Object{[IO.File]::ReadAllText($_)})-join [Environment]::NewLine;$imports=([regex]::Matches($src,'(?m)^using [^;]+;')|ForEach-Object{$_.Value}|Select-Object -Unique)-join [Environment]::NewLine;Add-Type -TypeDefinition ($imports+[Environment]::NewLine+[regex]::Replace($src,'(?m)^using [^;]+;','')+${q(fake)});foreach($f in @(${q(path.join(dir,'recorder.ps1'))},${q(path.join(dir,'provider.ps1'))})){. ([scriptblock]::Create([IO.File]::ReadAllText($f)))};${seed}${body}`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:20000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}
const create=`$p=New-P2NativeProvider $config $deps;`;
const safe=r=>assert.doesNotMatch(JSON.stringify(r),/PRIVATE|commandLine|registry|12345|54321|windowTitle/iu);

test('provider projects full snapshot and capability probe while normal release leaves no own resources',()=>{
 const r=run(create+`$probe=& $p.Probe;$frame=& $p.Snapshot;$remaining=& $p.Remaining;@{probe=$probe;frame=$frame;remaining=$remaining;closes=$query.Closes}|ConvertTo-Json -Depth 8`);
 assert.equal(r.probe.queryHandles,true);assert.deepEqual(r.frame.rows,[{pid:4,parentPid:0,name:'System'}]);assert.equal(r.remaining.complete,true);assert.deepEqual(r.remaining.remaining,[]);assert.equal(r.closes,1);safe(r);
});

test('failed acquire plus close is privately retained until cleanup retry succeeds',()=>{
 const r=run(create+`$query.ActualPid=72;$query.CloseOk=$false;$failed=$false;try{$null=& $p.Pin ([pscustomobject]@{pid=71})}catch{$failed=$true};$first=& $p.Remaining;$query.CloseOk=$true;$last=& $p.Remaining;@{failed=$failed;first=$first;last=$last;closes=$query.Closes}|ConvertTo-Json -Depth 8`);
 assert.equal(r.failed,true);assert.equal(r.first.complete,false);assert.equal(r.last.complete,true);assert.deepEqual(r.last.remaining,[]);assert.equal(r.closes,3);safe(r);
});

test('probe close failure retains its private pin for later normal cleanup',()=>{
 const r=run(create+`$query.CloseOk=$false;$failed=$false;try{$null=& $p.Probe}catch{$failed=$true};$first=& $p.Remaining;$query.CloseOk=$true;$last=& $p.Remaining;@{failed=$failed;first=$first;last=$last;closes=$query.Closes}|ConvertTo-Json -Depth 8`);
 assert.equal(r.failed,true);assert.equal(r.first.complete,false);assert.equal(r.last.complete,true);assert.deepEqual(r.last.remaining,[]);assert.equal(r.closes,3);safe(r);
});

for(const firstOk of [true,false])test('snapshot '+(firstOk?'close':'read plus close')+' failure stays in registry until normal cleanup succeeds',()=>{
 const r=run(create+`$snapshot.FirstOk=$${firstOk};$snapshot.CloseOk=$false;$failed=$false;try{$null=& $p.Snapshot}catch{$failed=$true};$first=& $p.Remaining;$snapshot.CloseOk=$true;$last=& $p.Remaining;@{failed=$failed;first=$first;last=$last;closes=$snapshot.Closes}|ConvertTo-Json -Depth 8`);
 assert.equal(r.failed,true);assert.equal(r.first.complete,false);assert.equal(r.last.complete,true);assert.deepEqual(r.last.remaining,[]);assert.equal(r.closes,3);safe(r);
});

test('cleanup continues after one recovery resource refuses close',()=>{
 const r=run(create+`$snapshot.CloseOk=$false;try{$null=& $p.Snapshot}catch{};$query.ActualPid=72;$query.CloseOk=$false;try{$null=& $p.Pin ([pscustomobject]@{pid=71})}catch{};$snapshot.CloseOk=$true;$first=& $p.Remaining;$query.CloseOk=$true;$last=& $p.Remaining;@{first=$first;last=$last;snapshotCloses=$snapshot.Closes;queryCloses=$query.Closes}|ConvertTo-Json -Depth 8`);
 assert.equal(r.first.complete,false);assert.equal(r.snapshotCloses,2);assert.equal(r.queryCloses,3);assert.equal(r.last.complete,true);safe(r);
});

test('active proof keeps the UTC lower bound from before Wait rather than a post-call stamp',()=>{
 const r=run(create+`$pin=& $p.Pin ([pscustomobject]@{pid=71});$clock.mode='advance';$proof=& $p.Exit $pin;$null=& $p.Release $pin;@{proof=$proof;utcCalls=$clock.utcCalls}|ConvertTo-Json -Depth 6`);
 assert.equal(r.proof.exited,false);assert.equal(r.proof.checkedUtc,'2026-11-17T00:00:00.1200000Z');assert.equal(r.proof.exitUtc,null);assert.equal(r.utcCalls,2);safe(r);
});

test('signaled proof uses same-handle exit time even when exit occurs during the check',()=>{
 const r=run(create+`$pin=& $p.Pin ([pscustomobject]@{pid=71});$clock.mode='advance';$query.WaitResult=0;$query.Exit=$t0.AddMilliseconds(130).ToFileTimeUtc();$proof=& $p.Exit $pin;$null=& $p.Release $pin;$proof|ConvertTo-Json`);
 assert.equal(r.exited,true);assert.equal(r.exitUtc,'2026-11-17T00:00:00.1300000Z');assert.equal(r.checkedUtc,'2026-11-17T00:00:00.1400000Z');safe(r);
});

for(const mode of ['backwards','slow'])test('exit '+mode+' cannot return a usable life proof',()=>{
 const r=run(`${mode==='slow'?'$config.maxCallMs=1;':''}`+create+`$pin=& $p.Pin ([pscustomobject]@{pid=71});$clock.mode='${mode==='slow'?'advance':mode}';$failed=$false;try{$null=& $p.Exit $pin}catch{$failed=$true};$null=& $p.Release $pin;@{failed=$failed}|ConvertTo-Json`);
 assert.equal(r.failed,true);
});

test('metadata classifies the old bootstrap whitelist and projects only safe bound scalars',()=>{
 const r=run(create+`$pin=& $p.Pin ([pscustomobject]@{pid=71});$meta=& $p.Metadata $pin ([pscustomobject]@{pid=71;parentPid=90;name='electron.exe'});$null=& $p.Release $pin;$meta|ConvertTo-Json -Depth 6`);
 assert.equal(r.role,'BOOTSTRAP');assert.equal(r.argumentKind,'PORTABLE_START');assert.equal(r.startedUtc,'2026-11-17T00:00:00.0000000Z');safe(r);
});

for(const mode of ['pid','birth','parent','account','session','exe','window','argument','scalar'])test('metadata rejects '+mode+' drift without returning raw metadata',()=>{
 const change={pid:'$raw.pid=72',birth:"$raw.startedUtc=$t0.AddSeconds(1).ToString('o')",parent:'$raw.parentPid=91',account:"$raw.account='foreign'",session:'$raw.session=2',exe:"$raw.exe='C:\\foreign\\electron.exe'",window:'$raw.handle=[long]444;$raw.visible=$true;$raw.windowPid=72',argument:"$raw.commandLine='PRIVATE_UNAPPROVED'",scalar:"$raw.pid='71'"}[mode];
 const r=run(create+`$pin=& $p.Pin ([pscustomobject]@{pid=71});${change};$failed=$false;try{$null=& $p.Metadata $pin ([pscustomobject]@{pid=71;parentPid=90;name='electron.exe'})}catch{$failed=$true};$null=& $p.Release $pin;@{failed=$failed}|ConvertTo-Json`);assert.equal(r.failed,true);safe(r);
});

test('remaining distinguishes unclosed own pins from failed recovery snapshots',()=>{
 const r=run(create+`$pin=& $p.Pin ([pscustomobject]@{pid=71});$first=& $p.Remaining;$null=& $p.Release $pin;$last=& $p.Remaining;@{first=$first;last=$last}|ConvertTo-Json -Depth 6`);
 assert.equal(r.first.complete,true);assert.deepEqual(r.first.remaining,[71]);assert.deepEqual(r.last.remaining,[]);safe(r);
});

test('native metadata wrapper queries exactly one PID and selected CIM fields without reading window titles',()=>{
 const r=run(`if(!(Get-Command Read-P2NativeMetadata).Parameters.ContainsKey('Dependencies')){throw 'P2_NATIVE_METADATA_BOUNDARY_MISSING'};
 $seen=@{filter=$null;properties=@();ownerCalls=0};$native=[pscustomobject]@{ProcessId=[uint32]71;ParentProcessId=[uint32]90;CreationDate=$t0;SessionId=[uint32]1;ExecutablePath=$raw.exe;CommandLine=$raw.commandLine};$native|Add-Member ScriptProperty MainWindowTitle {throw 'PRIVATE_TITLE_READ'}
 $api=@{Query={param($id,$properties)$seen.filter=$id;$seen.properties=$properties;,$native}.GetNewClosure();Owner={param($c)$seen.ownerCalls++;[pscustomobject]@{ReturnValue=[uint32]0;Domain='fixture';User='user'}}.GetNewClosure();WindowApi=[ProviderWindowFake]::new()}
 $actual=Read-P2NativeMetadata 71 $api;@{pid=$actual.pid;account=$actual.account;handle=$actual.handle;seen=$seen}|ConvertTo-Json -Depth 6`);
 assert.equal(r.pid,71);assert.equal(r.account,'fixture\\user');assert.equal(r.handle,0);assert.equal(r.seen.filter,71);assert.deepEqual(r.seen.properties,['ProcessId','ParentProcessId','CreationDate','SessionId','ExecutablePath','CommandLine']);assert.equal(r.seen.ownerCalls,1);safe({pid:r.pid,account:r.account,handle:r.handle});
});

const cimFixture=String.raw`
Import-Module CimCmdlets -ErrorAction Stop
$fakeCim=@{session=$null;opened=0;closeAttempts=0;closed=0;queryIds=[Collections.Generic.List[string]]::new();ownerCalls=0;mode='ok';failClose=$false;row=$null}
$ctor=[Microsoft.Management.Infrastructure.CimException].GetConstructors('NonPublic,Instance') | Where-Object {$_.GetParameters().Count-eq3} | Select-Object -First 1
$fakeCim.notFound=$ctor.Invoke(@([Enum]::ToObject($ctor.GetParameters()[0].ParameterType,6),'PRIVATE_EXITED_PROCESS',$null))
function New-CimSession {
 [CmdletBinding()]param()
 if($null-ne$fakeCim.session){throw 'PRIVATE_DUPLICATE_SESSION'}
 $fakeCim.opened++;$fakeCim.session=[object]::new();$fakeCim.session
}
function Get-CimInstance {
 [CmdletBinding()]param($InputObject,$CimSession)
 if($null-eq$CimSession-or![object]::ReferenceEquals($CimSession,$fakeCim.session)){throw 'PRIVATE_WRONG_QUERY_SESSION'}
 $keys=@($InputObject.CimInstanceProperties)
 if($InputObject.CimSystemProperties.Namespace-cne'root/cimv2'-or$InputObject.CimSystemProperties.ClassName-cne'Win32_Process'-or$keys.Count-ne1-or$keys[0].Name-cne'Handle'-or$keys[0].Value-isnot[string]-or!($keys[0].Flags-band[Microsoft.Management.Infrastructure.CimFlags]::Key)){throw 'PRIVATE_NOT_KEY_LOOKUP'}
 $id=[int]$keys[0].Value;$fakeCim.queryIds.Add($keys[0].Value)
 if($fakeCim.mode-ceq'missing'){throw $fakeCim.notFound}
 $fakeCim.row=[pscustomobject]@{ProcessId=[uint32]$id;ParentProcessId=[uint32]90;CreationDate=$t0;SessionId=[uint32]1;ExecutablePath=$raw.exe;CommandLine=$raw.commandLine}
 $fakeCim.row
}
function Invoke-CimMethod {
 [CmdletBinding()]param($InputObject,[string]$MethodName,$CimSession)
 if($null-eq$CimSession-or![object]::ReferenceEquals($CimSession,$fakeCim.session)-or![object]::ReferenceEquals($InputObject,$fakeCim.row)-or$MethodName-cne'GetOwner'){throw 'PRIVATE_WRONG_OWNER_SOURCE'}
 $fakeCim.ownerCalls++
 if($fakeCim.mode-ceq'exited'){throw $fakeCim.notFound}
 [pscustomobject]@{ReturnValue=[uint32]0;Domain='fixture';User='user'}
}
function Remove-CimSession {
 [CmdletBinding()]param($CimSession)
 if($null-eq$CimSession-or![object]::ReferenceEquals($CimSession,$fakeCim.session)){throw 'PRIVATE_WRONG_SESSION_REMOVAL'}
 $fakeCim.closeAttempts++
 if($fakeCim.failClose){throw 'PRIVATE_SESSION_UNRELEASED'}
 $fakeCim.closed++;$fakeCim.session=$null
}
$p=New-P2NativeProvider $config
$context=$p.MetadataWarmup.Module.SessionState.PSVariable.GetValue('context')
$read=$context.dependencies.ReadMetadata
$sources=$read.Module.SessionState.PSVariable.GetValue('metadataSources')
$sources.WindowApi=[ProviderWindowFake]::new()
`;

test('native metadata reuses one local session and Remaining retries removal then prevents reopening',()=>{
 const r=run(cimFixture+String.raw`
$openedAtFactory=$fakeCim.opened;$a=& $read 71;$b=& $read 72
$fakeCim.failClose=$true;$first=& $p.Remaining;$retained=$null-ne$fakeCim.session
$fakeCim.failClose=$false;$last=& $p.Remaining;$again=& $p.Remaining
$reopenBlocked=$false;try{$null=& $read 73}catch{$reopenBlocked=$true}
@{openedAtFactory=$openedAtFactory;pids=@($a.pid,$b.pid);queryIds=$fakeCim.queryIds;ownerCalls=$fakeCim.ownerCalls;opened=$fakeCim.opened;attempts=$fakeCim.closeAttempts;closed=$fakeCim.closed;retained=$retained;reopenBlocked=$reopenBlocked;first=$first;last=$last;again=$again}|ConvertTo-Json -Depth 8`);
 assert.equal(r.openedAtFactory,0);assert.deepEqual(r.pids,[71,72]);assert.deepEqual(r.queryIds,['71','72']);assert.equal(r.ownerCalls,2);
 assert.equal(r.first.complete,false);assert.equal(r.first.errors[0].code,'RECOVERY_CIM_SESSION_UNRELEASED');assert.equal(r.retained,true);
 assert.equal(r.last.complete,true);assert.deepEqual(r.last.remaining,[]);assert.deepEqual(r.again,r.last);assert.equal(r.reopenBlocked,true);
 assert.deepEqual([r.opened,r.attempts,r.closed],[1,2,1]);safe(r);
});

test('key NotFound maps to zero rows while GetOwner NotFound keeps the original CIM exception projection',()=>{
 const r=run(cimFixture+String.raw`
$results=@(foreach($mode in 'missing','exited'){
 $fakeCim.mode=$mode
 try{$null=& $read 71;throw 'PRIVATE_METADATA_UNEXPECTEDLY_RETURNED'}catch{
  $note=& $p.MetadataFailureLookup $_
  @{note=$note;errorType=$_.Exception.GetType().FullName;nativeErrorCode=$_.Exception.NativeErrorCode}
 }
})
$cleanup=& $p.Remaining
@{results=$results;queryIds=$fakeCim.queryIds;ownerCalls=$fakeCim.ownerCalls;opened=$fakeCim.opened;closed=$fakeCim.closed;cleanup=$cleanup}|ConvertTo-Json -Depth 8`);
 const [missing,exited]=r.results;
 assert.deepEqual(missing.note,{metadataSubstage:'SOURCE_QUERY',reasonCode:'P2_PROVIDER_METADATA_UNAVAILABLE',fieldCode:'QUERY_ROWS',observedClrType:'System.Object[]'});
 assert.deepEqual(exited.note,{metadataSubstage:'SOURCE_OWNER',reasonCode:'SOURCE_EXCEPTION',fieldCode:'OWNER_STATUS',observedClrType:null});
 assert.equal(exited.errorType,'Microsoft.Management.Infrastructure.CimException');assert.equal(exited.nativeErrorCode,6);
 assert.deepEqual(r.queryIds,['71','71']);assert.equal(r.ownerCalls,1);assert.equal(r.cleanup.complete,true);
 assert.deepEqual([r.opened,r.closed],[1,1]);safe(r);
});

test('injected CIM and window properties are read once and only validated values are projected',()=>{
 const r=run(String.raw`
$calls=@{}
$c=[pscustomobject]@{};$owner=[pscustomobject]@{};$api=[pscustomobject]@{}
$ci=@{ProcessId=[uint32]71;ParentProcessId=[uint32]90;SessionId=[uint32]1;CreationDate=$t0;ExecutablePath=$raw.exe;CommandLine=$raw.commandLine}
$oi=@{ReturnValue=[uint32]0;Domain='fixture';User='user'}
$di=@{Query={,$c}.GetNewClosure();Owner={$owner}.GetNewClosure();WindowApi=[ProviderWindowFake]::new()}
foreach($pair in @(@($c,$ci),@($owner,$oi),@($api,$di))){
 foreach($key in $pair[1].Keys){
  $calls[$key]=0;$value=$pair[1][$key]
  $getter={$calls[$key]++;if($calls[$key]-ne1){throw 'PRIVATE_REPEATED_GETTER'};,$value}.GetNewClosure()
  $pair[0]|Add-Member ScriptProperty $key $getter
 }
}
$result=Read-P2NativeMetadata 71 $api
@{calls=$calls;pid=$result.pid;parent=$result.parentPid;account=$result.account;birth=$result.startedUtc;session=$result.session;handle=$result.handle;visible=$result.visible;windowPid=$result.windowPid}|ConvertTo-Json -Depth 5`);
 assert.deepEqual(r.calls,Object.fromEntries(['Query','Owner','WindowApi','ProcessId','ParentProcessId','SessionId','CreationDate','ExecutablePath','CommandLine','ReturnValue','Domain','User'].map(key=>[key,1])));
 const {calls,...output}=r;assert.deepEqual(output,{pid:71,parent:90,account:'fixture\\user',birth:'2026-11-17T00:00:00.0000000Z',session:1,handle:0,visible:false,windowPid:0});safe(output);
});

test('snapshot primary native diagnostics survive recorder projection and retained cleanup projection',()=>{
 const r=run(create+`$snapshot.FirstOk=$false;$snapshot.CloseOk=$false;$c=$config.Clone();$c.pollMs=20;$c.maxGapMs=100;$c.maxCaptureMs=1500;$c.maxFrames=50;$c.maxPins=32;$c.maxRecords=200;$state=New-P2RecorderState $c;Initialize-P2Recorder $state $p;$first=Get-P2RecorderReport $state;$remaining=& $p.Remaining;$snapshot.CloseOk=$true;Stop-P2Recorder $state $p;@{failure=$first.failure;remaining=$remaining;cleanup=(Get-P2RecorderReport $state).cleanup}|ConvertTo-Json -Depth 8`);
 assert.equal(r.failure.errorType,'System.ComponentModel.Win32Exception');assert.equal(r.failure.nativeErrorCode,5);assert.equal(r.remaining.errors[0].nativeErrorCode,5);assert.equal(r.remaining.errors[0].errorType,'System.ComponentModel.Win32Exception');assert.equal(r.cleanup.verified,true);safe(r);
});

test('provider detaches a transferred pin without disposing the worker-owned handle',()=>{
 const r=run(create+`if($p.Detach-isnot[scriptblock]){throw 'P2_PROVIDER_DETACH_NOT_IMPLEMENTED'};$pin=& $p.Pin ([pscustomobject]@{pid=71});$ok=& $p.Detach $pin;$first=& $p.Remaining;$before=$query.Closes;$pin.Dispose();@{ok=$ok;first=$first;before=$before;closes=$query.Closes}|ConvertTo-Json -Depth 6`);
 assert.equal(r.ok,true);assert.deepEqual(r.first.remaining,[]);assert.equal(r.before,0);assert.equal(r.closes,1);safe(r);
});

for(const [mode,mutate,metadataSubstage,reasonCode,fieldCode,observedClrType] of [
 ['empty','$rows=@()','SOURCE_QUERY','P2_PROVIDER_METADATA_UNAVAILABLE','QUERY_ROWS','System.Object[]'],
 ['multiple','$rows=@($c,$c)','SOURCE_QUERY','P2_PROVIDER_METADATA_UNAVAILABLE','QUERY_ROWS','System.Object[]'],
 ['wrong-pid','$c.ProcessId=[uint32]72','SOURCE_SCHEMA','P2_PROVIDER_METADATA_PID_RACED','PID','System.UInt32'],
 ['bad-owner','$owner.ReturnValue=[uint32]5','SOURCE_OWNER','P2_PROVIDER_OWNER_UNAVAILABLE','OWNER_STATUS','System.UInt32'],
 ['owner-string',"$owner.ReturnValue='0'",'SOURCE_OWNER','P2_PROVIDER_OWNER_UNAVAILABLE','OWNER_STATUS','System.String'],
 ['bad-field','$c.ParentProcessId=[int]90','SOURCE_SCHEMA','P2_PROVIDER_METADATA_TYPE','PARENT_PID','System.Int32'],
 ['wide-session','$c.SessionId=[uint32]::MaxValue','SOURCE_SCHEMA','P2_PROVIDER_METADATA_TYPE','SESSION','System.UInt32'],
 ['missing-command','$c.CommandLine=$null','SOURCE_SCHEMA','P2_PROVIDER_METADATA_TYPE','ARGUMENT_TEXT',null],
])test('native CIM mapping rejects '+mode+' and preserves its exact source projection',()=>{
 const r=run(`$c=[pscustomobject]@{ProcessId=[uint32]71;ParentProcessId=[uint32]90;CreationDate=$t0;SessionId=[uint32]1;ExecutablePath=$raw.exe;CommandLine=$raw.commandLine};$owner=[pscustomobject]@{ReturnValue=[uint32]0;Domain='fixture';User='user'};$rows=@($c);${mutate};$api=@{Query={param($id,$properties)$rows}.GetNewClosure();Owner={param($c)$owner}.GetNewClosure();WindowApi=[ProviderWindowFake]::new()};$projection=@{TypeOf=\${function:Get-P2MetadataClrType};Annotate=\${function:Add-P2MetadataFailure};Store=@{}};$note=$null;try{$null=Read-P2NativeMetadata 71 $api $projection}catch{$note=Get-P2MetadataFailure $_ $projection.Store};@{note=$note}|ConvertTo-Json`);
 assert.deepEqual(r.note,{metadataSubstage,reasonCode,fieldCode,observedClrType});
});

test('real provider registry and capability contract work inside the single-owner background runspace with Fake APIs',()=>{
 const setup=`$query=[ProviderQueryFake]::new();$snapshot=[ProviderSnapshotFake]::new();$watch=[Diagnostics.Stopwatch]::StartNew();$deps=@{QueryApi=$query;SnapshotApi=$snapshot;CurrentPid=[int]71;Clock={$watch.ElapsedMilliseconds}.GetNewClosure();UtcNow={[DateTime]::UtcNow};ReadMetadata={throw 'UNEXPECTED_METADATA'}}`;
 const r=run(`. ([scriptblock]::Create([IO.File]::ReadAllText(${q(path.join(dir,'runner.ps1'))})));$c=$config.Clone();$c.pollMs=20;$c.maxGapMs=1000;$c.maxCallMs=1000;$c.maxCaptureMs=1500;$c.maxFrames=50;$c.maxPins=32;$c.maxRecords=200;$setup=[IO.File]::ReadAllText(${q(path.join(dir,'provider.ps1'))})+[Environment]::NewLine+${q(setup)};$runner=Start-P2RecorderRunner -Config $c -ModuleRoot ${q(dir)} -SetupScript $setup -ProviderFactory {param($c)New-P2NativeProvider $c $deps};$first=Get-P2RecorderRunnerReport $runner;$last=Stop-P2RecorderRunner $runner;@{first=$first;last=$last}|ConvertTo-Json -Depth 12`);
 assert.equal(r.first.status,'READY',JSON.stringify(r.first.failure));assert.equal(r.last.cleanup.verified,true);safe(r);
});
