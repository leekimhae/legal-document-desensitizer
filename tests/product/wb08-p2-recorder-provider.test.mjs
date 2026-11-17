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

test('snapshot primary native diagnostics survive recorder projection and retained cleanup projection',()=>{
 const r=run(create+`$snapshot.FirstOk=$false;$snapshot.CloseOk=$false;$c=$config.Clone();$c.pollMs=20;$c.maxGapMs=100;$c.maxCaptureMs=1500;$c.maxFrames=50;$c.maxPins=32;$c.maxRecords=200;$state=New-P2RecorderState $c;Initialize-P2Recorder $state $p;$first=Get-P2RecorderReport $state;$remaining=& $p.Remaining;$snapshot.CloseOk=$true;Stop-P2Recorder $state $p;@{failure=$first.failure;remaining=$remaining;cleanup=(Get-P2RecorderReport $state).cleanup}|ConvertTo-Json -Depth 8`);
 assert.equal(r.failure.errorType,'System.ComponentModel.Win32Exception');assert.equal(r.failure.nativeErrorCode,5);assert.equal(r.remaining.errors[0].nativeErrorCode,5);assert.equal(r.remaining.errors[0].errorType,'System.ComponentModel.Win32Exception');assert.equal(r.cleanup.verified,true);safe(r);
});

test('provider detaches a transferred pin without disposing the worker-owned handle',()=>{
 const r=run(create+`if($p.Detach-isnot[scriptblock]){throw 'P2_PROVIDER_DETACH_NOT_IMPLEMENTED'};$pin=& $p.Pin ([pscustomobject]@{pid=71});$ok=& $p.Detach $pin;$first=& $p.Remaining;$before=$query.Closes;$pin.Dispose();@{ok=$ok;first=$first;before=$before;closes=$query.Closes}|ConvertTo-Json -Depth 6`);
 assert.equal(r.ok,true);assert.deepEqual(r.first.remaining,[]);assert.equal(r.before,0);assert.equal(r.closes,1);safe(r);
});

for(const mode of ['empty','multiple','wrong-pid','bad-owner','owner-string','bad-field','missing-command'])test('native CIM mapping rejects '+mode+' before returning metadata',()=>{
 const mutate={empty:'$rows=@()',multiple:'$rows=@($c,$c)','wrong-pid':'$c.ProcessId=[uint32]72','bad-owner':'$owner.ReturnValue=[uint32]5','owner-string':"$owner.ReturnValue='0'",'bad-field':'$c.ParentProcessId=[int]90','missing-command':'$c.CommandLine=$null'}[mode];
 const r=run(`$c=[pscustomobject]@{ProcessId=[uint32]71;ParentProcessId=[uint32]90;CreationDate=$t0;SessionId=[uint32]1;ExecutablePath=$raw.exe;CommandLine=$raw.commandLine};$owner=[pscustomobject]@{ReturnValue=[uint32]0;Domain='fixture';User='user'};$rows=@($c);${mutate};$api=@{Query={param($id,$properties)$rows}.GetNewClosure();Owner={param($c)$owner}.GetNewClosure();WindowApi=[ProviderWindowFake]::new()};$failed=$false;try{$null=Read-P2NativeMetadata 71 $api}catch{$failed=$true};@{failed=$failed}|ConvertTo-Json`);
 assert.equal(r.failed,true);
});

test('real provider registry and capability contract work inside the single-owner background runspace with Fake APIs',()=>{
 const setup=`$query=[ProviderQueryFake]::new();$snapshot=[ProviderSnapshotFake]::new();$watch=[Diagnostics.Stopwatch]::StartNew();$deps=@{QueryApi=$query;SnapshotApi=$snapshot;CurrentPid=[int]71;Clock={$watch.ElapsedMilliseconds}.GetNewClosure();UtcNow={[DateTime]::UtcNow};ReadMetadata={throw 'UNEXPECTED_METADATA'}}`;
 const r=run(`. ([scriptblock]::Create([IO.File]::ReadAllText(${q(path.join(dir,'runner.ps1'))})));$c=$config.Clone();$c.pollMs=20;$c.maxGapMs=1000;$c.maxCallMs=1000;$c.maxCaptureMs=1500;$c.maxFrames=50;$c.maxPins=32;$c.maxRecords=200;$setup=[IO.File]::ReadAllText(${q(path.join(dir,'provider.ps1'))})+[Environment]::NewLine+${q(setup)};$runner=Start-P2RecorderRunner -Config $c -ModuleRoot ${q(dir)} -SetupScript $setup -ProviderFactory {param($c)New-P2NativeProvider $c $deps};$first=Get-P2RecorderRunnerReport $runner;$last=Stop-P2RecorderRunner $runner;@{first=$first;last=$last}|ConvertTo-Json -Depth 12`);
 assert.equal(r.first.status,'READY',JSON.stringify(r.first.failure));assert.equal(r.last.cleanup.verified,true);safe(r);
});
