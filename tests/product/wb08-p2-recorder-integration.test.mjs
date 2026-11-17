import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const dir=path.resolve('tools/wb08/p2-recorder');
const q=s=>"'"+s.replaceAll("'","''")+"'";
// All OS-facing calls are injected implementations. The concrete ownership,
// metadata classification, provider, worker, and old-entry adapter remain real.
const fake=String.raw`
public sealed class P2IntegrationRaw {
 public int pid,parentPid,session,windowPid; public long handle; public bool visible;
 public string startedUtc,account,exe,commandLine;
}
public sealed class P2IntegrationControl {
 public volatile bool Active; public int Starts,WrappersDisposed,WorkerCmdOpened;
 public readonly System.DateTime Epoch=System.DateTime.UtcNow.AddSeconds(-5);
 public System.DateTime Born(int pid){return Epoch.AddMilliseconds(pid==71?10:pid==72?20:0);}
 public P2IntegrationRaw Raw(int pid){
  bool cmd=pid==90,gui=pid==72;string exe=cmd?System.IO.Path.Combine(System.Environment.GetEnvironmentVariable("SystemRoot"),"System32","cmd.exe"):@"C:\fixture\runtime\electron\electron.exe";
  string args=cmd?"/d /c start-portable.cmd":pid==71?"\"C:\\fixture\\tools\\portable-start.mjs\"":"\"C:\\fixture\"";
  return new P2IntegrationRaw{pid=pid,parentPid=cmd?80:pid==71?90:71,session=1,windowPid=gui?72:0,handle=gui?444L:0L,visible=gui,startedUtc=Born(pid).ToString("o",System.Globalization.CultureInfo.InvariantCulture),account=@"fixture\user",exe=exe,commandLine="\""+exe+"\" "+args};
 }
}
public sealed class P2IntegrationQuery : Wb08.P2Recorder.IQueryApi {
 private readonly object sync=new object(); private readonly System.Collections.Generic.Dictionary<long,int> handles=new System.Collections.Generic.Dictionary<long,int>();
 private readonly P2IntegrationControl control; private readonly bool worker; private long sequence=1000;
 public int Opened,Closed,DuplicateClose; public P2IntegrationQuery(P2IntegrationControl c,bool w){control=c;worker=w;}
 public System.IntPtr Open(uint access,bool inherit,int pid){lock(sync){if(access!=0x00101000||inherit)throw new System.InvalidOperationException("FAKE_QUERY_ACCESS");long h=++sequence;handles.Add(h,pid);Opened++;if(worker&&pid==90)System.Threading.Interlocked.Increment(ref control.WorkerCmdOpened);return new System.IntPtr(h);}}
 public bool Times(System.IntPtr h,out long born,out long exit){lock(sync){born=control.Born(handles[h.ToInt64()]).ToFileTimeUtc();exit=0;return true;}}
 public uint Pid(System.IntPtr h){lock(sync){return (uint)handles[h.ToInt64()];}}
 public uint Wait(System.IntPtr h){lock(sync){if(!handles.ContainsKey(h.ToInt64()))throw new System.InvalidOperationException("FAKE_CLOSED_WAIT");return 258;}}
 public bool Close(System.IntPtr h){lock(sync){if(!handles.Remove(h.ToInt64())){DuplicateClose++;return false;}Closed++;return true;}}
 public int Remaining{get{lock(sync){return handles.Count;}}}public int LastError{get{return 6;}}
}
public sealed class P2IntegrationSnapshot : Wb08.P2Recorder.IProcessSnapshotApi {
 private readonly P2IntegrationControl control; private readonly object sync=new object(); private long sequence=2000;
 private readonly System.Collections.Generic.Dictionary<long,bool> active=new System.Collections.Generic.Dictionary<long,bool>();
 private readonly System.Collections.Generic.Dictionary<long,int> indexes=new System.Collections.Generic.Dictionary<long,int>();public int Created,Closed,DuplicateClose;
 public P2IntegrationSnapshot(P2IntegrationControl c){control=c;}
 public System.IntPtr Create(uint flags,uint pid){lock(sync){long h=++sequence;active.Add(h,control.Active);indexes.Add(h,0);Created++;return new System.IntPtr(h);}}
 public bool First(System.IntPtr h,out Wb08.P2Recorder.ProcessRow row){row=new Wb08.P2Recorder.ProcessRow(4,0,"System");return true;}
 public bool Next(System.IntPtr h,out Wb08.P2Recorder.ProcessRow row){lock(sync){int i=++indexes[h.ToInt64()];row=null;if(!active[h.ToInt64()]||i>3)return false;row=i==1?new Wb08.P2Recorder.ProcessRow(90,80,"cmd.exe"):i==2?new Wb08.P2Recorder.ProcessRow(71,90,"electron.exe"):new Wb08.P2Recorder.ProcessRow(72,71,"electron.exe");return true;}}
 public bool Close(System.IntPtr h){lock(sync){if(!active.Remove(h.ToInt64())){DuplicateClose++;return false;}indexes.Remove(h.ToInt64());Closed++;return true;}}
 public int Remaining{get{lock(sync){return active.Count;}}}public int LastError{get{return 18;}}
}
`;
const setup=String.raw`
$source=[IO.File]::ReadAllText((Join-Path $Config.fixture.Root 'provider.ps1'),[Text.UTF8Encoding]::new($false,$true))
. ([scriptblock]::Create($source))
function New-IntegrationProvider($Config){
 $fixture=$Config.fixture;$control=$fixture.Control;$watch=[Diagnostics.Stopwatch]::StartNew()
 $dependencies=@{QueryApi=$fixture.WorkerQuery;SnapshotApi=$fixture.Snapshot;CurrentPid=[int]4;Clock={$watch.ElapsedMilliseconds}.GetNewClosure();UtcNow={[DateTime]::UtcNow};ReadMetadata={param($id)$control.Raw($id)}.GetNewClosure()}
 New-P2NativeProvider $Config $dependencies -ModuleRoot $fixture.Root
}
`;
function run(forceWorkerFirst){
 const sources=['query-pin.cs','process-snapshot.cs','window-metadata.cs'].map(n=>q(path.join(dir,n))).join(',');
 const load=['recorder.ps1','provider.ps1','runner.ps1','entry.ps1','native-entry.ps1'].map(n=>q(path.join(dir,n))).join(',');
 const code=String.raw`
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
function Start-Process {throw 'FORBIDDEN_REAL_START'};function Get-CimInstance {throw 'FORBIDDEN_REAL_CIM'};function Invoke-CimMethod {throw 'FORBIDDEN_REAL_OWNER'}
$source=(@(${sources})|ForEach-Object{[IO.File]::ReadAllText($_,[Text.UTF8Encoding]::new($false,$true))})-join [Environment]::NewLine
$imports=([regex]::Matches($source,'(?m)^using [^;]+;')|ForEach-Object{$_.Value}|Select-Object -Unique)-join [Environment]::NewLine
Add-Type -TypeDefinition ($imports+[Environment]::NewLine+[regex]::Replace($source,'(?m)^using [^;]+;','')+${q(fake)})
foreach($file in @(${load})){. ([scriptblock]::Create([IO.File]::ReadAllText($file,[Text.UTF8Encoding]::new($false,$true))))}
$control=[P2IntegrationControl]::new();$workerQuery=[P2IntegrationQuery]::new($control,$true);$callerQuery=[P2IntegrationQuery]::new($control,$false);$snapshot=[P2IntegrationSnapshot]::new($control)
$fixture=@{Control=$control;WorkerQuery=$workerQuery;Snapshot=$snapshot;Root=${q(dir)}}
$config=@{install='C:\fixture';account='fixture\user';session=1;pollMs=10;maxGapMs=1000;maxCallMs=1000;maxCaptureMs=5000;maxFrames=150;maxPins=32;maxRecords=1000;fixture=$fixture}
$watch=[Diagnostics.Stopwatch]::StartNew();$callerDependencies=@{QueryApi=$callerQuery;SnapshotApi=$snapshot;CurrentPid=[int]4;Clock={$watch.ElapsedMilliseconds}.GetNewClosure();UtcNow={[DateTime]::UtcNow};ReadMetadata={param($id)$control.Raw($id)}.GetNewClosure()}
$callerProvider=New-P2NativeProvider $config $callerDependencies -ModuleRoot ${q(dir)}
$forceWorkerFirst=$${forceWorkerFirst};$fakeStart={param($Install)
 $control.Starts++;$control.Active=$true
 if($forceWorkerFirst){$wait=[Diagnostics.Stopwatch]::StartNew();while($control.WorkerCmdOpened-lt1){if($wait.ElapsedMilliseconds-gt2500){throw 'FIXTURE_WORKER_NOT_POLLING'};Start-Sleep -Milliseconds 5}}
 $process=[pscustomobject]@{Id=[int]90;control=$control};$process|Add-Member ScriptMethod Dispose {$this.control.WrappersDisposed++};$process
}.GetNewClosure()
$callbacks=New-P2RecorderNativeEntryCallbacks $config $callerProvider $fakeStart -ModuleRoot ${q(dir)}
$runner=Start-P2RecorderRunner -Config $config -ModuleRoot ${q(dir)} -SetupScript ${q(setup)} -ProviderFactory {param($Config)New-IntegrationProvider $Config}
$before=Get-P2RecorderRunnerReport $runner;$failure=$null;$result=$null
try {$result=Invoke-P2RecorderLegacyEntry $runner $config 'p2-readiness-diag-20990101-99' $callbacks -ModuleRoot ${q(dir)}}catch{$failure=$_.Exception.Message}
$callerClosedBeforeStop=$callerQuery.Closed;$callerRemainingBeforeStop=$callerQuery.Remaining
$stop=Stop-P2RecorderRunner $runner;$callerCleanup=& $callbacks.CleanupCaller
@{before=$before;result=$result;failure=$failure;stop=$stop;callerCleanup=$callerCleanup;starts=$control.Starts;wrappersDisposed=$control.WrappersDisposed;callerClosedBeforeStop=$callerClosedBeforeStop;callerRemainingBeforeStop=$callerRemainingBeforeStop;queryOpened=($workerQuery.Opened+$callerQuery.Opened);queryClosed=($workerQuery.Closed+$callerQuery.Closed);queryRemaining=($workerQuery.Remaining+$callerQuery.Remaining);queryDuplicateClose=($workerQuery.DuplicateClose+$callerQuery.DuplicateClose);snapshotCreated=$snapshot.Created;snapshotClosed=$snapshot.Closed;snapshotRemaining=$snapshot.Remaining;snapshotDuplicateClose=$snapshot.DuplicateClose;workerCmdOpened=$control.WorkerCmdOpened}|ConvertTo-Json -Depth 24
`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:20000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}
for(const forceWorkerFirst of [false,true])test('all concrete layers capture a synthetic old-entry anchor with '+(forceWorkerFirst?'worker-first CMD pin':'immediate caller pin')+' and close every fake handle normally',()=>{
 const r=run(forceWorkerFirst);
 assert.equal(r.before.status,'READY',JSON.stringify(r.before.failure));assert.equal(r.failure,null);
 assert.equal(r.result.report.status,'CAPTURED',JSON.stringify(r.result));assert.equal(r.result.report.lastHandoffAccepted,true);
 assert.equal(r.result.anchor.mainPid,72);assert.equal(r.result.anchor.handle,444);assert.equal(r.result.anchor.launcherPid,90);assert.equal(r.result.anchor.parameters,'/d /c start-portable.cmd');
 assert.equal(r.result.entryCleanup.verified,true);assert.equal(r.result.callerCleanup.verified,true);assert.equal(r.callerCleanup.verified,true);
 assert.equal(r.starts,1);assert.equal(r.wrappersDisposed,1);assert.equal(r.callerClosedBeforeStop,0);assert.equal(r.callerRemainingBeforeStop,1);
 assert.equal(r.stop.cleanup.verified,true);assert.equal(r.queryOpened,r.queryClosed);assert.equal(r.queryRemaining,0);assert.equal(r.queryDuplicateClose,0);
 assert.equal(r.snapshotCreated,r.snapshotClosed);assert.equal(r.snapshotRemaining,0);assert.equal(r.snapshotDuplicateClose,0);
 if(forceWorkerFirst)assert.equal(r.workerCmdOpened,1);
 assert.equal(r.result.report.productStarts,0);assert.equal(r.result.report.uiaSamples,0);assert.equal(r.result.report.fullBirthProof,'UNKNOWN');assert.equal(r.result.report.nextStageAllowed,false);
 assert.doesNotMatch(JSON.stringify(r),/commandLine|PRIVATE_|nativeHandle|queryHandle|appName|FORBIDDEN_REAL/iu);
});
