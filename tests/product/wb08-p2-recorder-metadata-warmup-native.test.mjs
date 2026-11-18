import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';

const directory=path.resolve('tools/wb08/p2-recorder');
const q=s=>"'"+s.replaceAll("'","''")+"'";
const fake=String.raw`
public sealed class P2WarmupDefaultClock { public long ElapsedMilliseconds { get { return 0L; } } }
public static class P2WarmupDefaultControl {
 public static int SelfPid,QueryCalls,OwnerCalls,WindowCalls,QueryConstructed,SnapshotConstructed,WindowConstructed,Opened,Closed,TimesCalls,QueryRemaining,SnapshotCreated,SnapshotClosed,SnapshotRemaining,DuplicateClose,LastQueryPid,LastProbePid;
 public static readonly System.DateTime Born=System.DateTime.Parse("2026-11-18T00:00:00Z").ToUniversalTime();
 public static readonly System.Collections.Concurrent.ConcurrentQueue<string> Events=new System.Collections.Concurrent.ConcurrentQueue<string>();
}
namespace Wb08.P2Recorder {
 public sealed class NativeQueryApi : IQueryApi {
  private readonly System.Collections.Generic.Dictionary<long,int> held=new System.Collections.Generic.Dictionary<long,int>();private long sequence=4000;
  public NativeQueryApi(){P2WarmupDefaultControl.QueryConstructed++;}
  public System.IntPtr Open(uint access,bool inherit,int pid){if(access!=0x00101000||inherit||pid!=P2WarmupDefaultControl.SelfPid)throw new System.InvalidOperationException("FORBIDDEN_QUERY_TARGET");P2WarmupDefaultControl.Events.Enqueue("PROBE_OPEN");long handle=++sequence;held.Add(handle,pid);P2WarmupDefaultControl.Opened++;P2WarmupDefaultControl.QueryRemaining++;P2WarmupDefaultControl.LastProbePid=pid;return new System.IntPtr(handle);}
  public uint Pid(System.IntPtr handle){return (uint)held[handle.ToInt64()];}
  public bool Times(System.IntPtr handle,out long born,out long exit){if(!held.ContainsKey(handle.ToInt64()))throw new System.InvalidOperationException("FORBIDDEN_CLOSED_QUERY");P2WarmupDefaultControl.TimesCalls++;born=P2WarmupDefaultControl.Born.ToFileTimeUtc();exit=0;return true;}
  public uint Wait(System.IntPtr handle){if(!held.ContainsKey(handle.ToInt64()))throw new System.InvalidOperationException("FORBIDDEN_CLOSED_WAIT");return 258;}
  public bool Close(System.IntPtr handle){if(!held.Remove(handle.ToInt64())){P2WarmupDefaultControl.DuplicateClose++;return false;}P2WarmupDefaultControl.Events.Enqueue("PROBE_CLOSE");P2WarmupDefaultControl.Closed++;P2WarmupDefaultControl.QueryRemaining--;return true;}
  public int LastError { get { return 6; } }
 }
 public sealed class NativeProcessSnapshotApi : IProcessSnapshotApi {
  private readonly System.Collections.Generic.HashSet<long> held=new System.Collections.Generic.HashSet<long>();private long sequence=8000;
  public NativeProcessSnapshotApi(){P2WarmupDefaultControl.SnapshotConstructed++;}
  public System.IntPtr Create(uint flags,uint pid){if(flags!=2||pid!=0)throw new System.InvalidOperationException("FORBIDDEN_SNAPSHOT_FLAGS");long handle=++sequence;held.Add(handle);P2WarmupDefaultControl.Events.Enqueue("SNAPSHOT");P2WarmupDefaultControl.SnapshotCreated++;P2WarmupDefaultControl.SnapshotRemaining++;return new System.IntPtr(handle);}
  public bool First(System.IntPtr handle,out ProcessRow row){if(!held.Contains(handle.ToInt64()))throw new System.InvalidOperationException("FORBIDDEN_CLOSED_SNAPSHOT");row=new ProcessRow(4,0,"System");return true;}
  public bool Next(System.IntPtr handle,out ProcessRow row){row=null;return false;}
  public bool Close(System.IntPtr handle){if(!held.Remove(handle.ToInt64())){P2WarmupDefaultControl.DuplicateClose++;return false;}P2WarmupDefaultControl.SnapshotClosed++;P2WarmupDefaultControl.SnapshotRemaining--;return true;}
  public int LastError { get { return 18; } }
 }
 public sealed class NativeWindowMetadataApi : IWindowMetadataApi {
  public NativeWindowMetadataApi(){P2WarmupDefaultControl.WindowConstructed++;}
  public long[] Handles(){P2WarmupDefaultControl.Events.Enqueue("WINDOW");P2WarmupDefaultControl.WindowCalls++;return new long[0];}
  public int OwnerPid(long handle){throw new System.InvalidOperationException("FORBIDDEN_WINDOW_OWNER");}
  public bool Visible(long handle){throw new System.InvalidOperationException("FORBIDDEN_WINDOW_VISIBILITY");}
  public string ClassName(long handle){throw new System.InvalidOperationException("FORBIDDEN_WINDOW_CLASS");}
 }
}
`;
const setup=String.raw`
$global:PSModuleAutoLoadingPreference='None'
function global:Start-Process {throw 'FORBIDDEN_REAL_START'}
function global:Get-Process {throw 'FORBIDDEN_REAL_PROCESS'}
function global:Get-CimInstance {
 [CmdletBinding()]param([string]$ClassName,[string]$Filter,[string[]]$Property)
 if($ClassName-cne'Win32_Process'-or$Filter-cnotmatch'^ProcessId = ([1-9][0-9]*)$'-or($Property-join'|')-cne'ProcessId|ParentProcessId|CreationDate|SessionId|ExecutablePath|CommandLine'){throw 'FORBIDDEN_QUERY_FORM'}
 $requested=[int]$Matches[1];if($requested-ne$PID-or$requested-ne[P2WarmupDefaultControl]::SelfPid){throw 'FORBIDDEN_QUERY_PID'}
 [P2WarmupDefaultControl]::QueryCalls++;[P2WarmupDefaultControl]::LastQueryPid=$requested;[P2WarmupDefaultControl]::Events.Enqueue('QUERY')
 [pscustomobject]@{ProcessId=[uint32]$requested;ParentProcessId=[uint32]1;CreationDate=[P2WarmupDefaultControl]::Born;SessionId=[uint32]1;ExecutablePath='C:\fixture\powershell.exe';CommandLine='PRIVATE_WARMUP_COMMAND'}
}
function global:Invoke-CimMethod {
 [CmdletBinding()]param($InputObject,[string]$MethodName)
 if($MethodName-cne'GetOwner'-or$InputObject.ProcessId-ne$PID){throw 'FORBIDDEN_OWNER_TARGET'}
 [P2WarmupDefaultControl]::OwnerCalls++;[P2WarmupDefaultControl]::Events.Enqueue('OWNER')
 [pscustomobject]@{ReturnValue=[uint32]0;Domain='fixture';User='user'}
}
`;

test('the default runner native factory performs exactly one self metadata warmup before its probe and baselines with all sources replaced by Fake',t=>{
 const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-warmup-native-default-'));
 t.after(()=>{const real=fs.realpathSync(temporary);assert.equal(path.dirname(real),fs.realpathSync(os.tmpdir()));assert.ok(path.basename(real).startsWith('wb08-warmup-native-default-'));fs.rmSync(real,{recursive:true,force:true});});
 const revision=process.env.WB08_WARMUP_NATIVE_FIXTURE_REVISION;
 if(revision)assert.equal(revision,'f12fe62b','only the reviewed pre-warmup revision is permitted for the RED fixture');
 for(const name of ['recorder.ps1','provider.ps1','runner.ps1']){
  let text;
  if(revision){const r=spawnSync('git',['show',revision+':tools/wb08/p2-recorder/'+name],{encoding:'utf8',windowsHide:true,timeout:10000});assert.equal(r.status,0,r.stderr);text=r.stdout;}else text=fs.readFileSync(path.join(directory,name),'utf8');
  if(name==='provider.ps1'){
   const clock='$watch=[Diagnostics.Stopwatch]::StartNew()';assert.equal(text.split(clock).length-1,1,'only the default native factory clock is replaced in the temporary fixture');text=text.replace(clock,'$watch=[P2WarmupDefaultClock]::new()');
  }
  fs.writeFileSync(path.join(temporary,name),text,{flag:'wx'});
 }
 const units=[['query-pin.cs','NativeQueryApi'],['process-snapshot.cs','NativeProcessSnapshotApi'],['window-metadata.cs','NativeWindowMetadataApi']].map(([name,native])=>{
  const text=fs.readFileSync(path.join(directory,name),'utf8');assert.equal((text.match(new RegExp('class '+native+'\\b','gu'))??[]).length,1);return text.replaceAll(native,'UnusedProduction'+native);
 }).join('\n');
 const imports=[...new Set([...units.matchAll(/^using [^;]+;/gmu)].map(m=>m[0]))].join('\n');const compilation=imports+'\n'+units.replace(/^using [^;]+;/gmu,'')+'\n'+fake;
 const code=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);Add-Type -TypeDefinition ([Console]::In.ReadToEnd()) -Language CSharp;[P2WarmupDefaultControl]::SelfPid=[int]$PID;$source=[IO.File]::ReadAllText(${q(path.join(temporary,'runner.ps1'))},[Text.UTF8Encoding]::new($false,$true));$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput($source,[ref]$t,[ref]$e);if($e.Count){throw 'DEFAULT_FIXTURE_PARSE'};foreach($f in $a.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true)){. ([scriptblock]::Create($f.Extent.Text))};$config=@{install='C:\\fixture';account='fixture\\user';session=[int]1;pollMs=20;maxGapMs=100;maxCallMs=100;maxCaptureMs=1500;maxFrames=50;maxPins=32;maxRecords=200};$runner=Start-P2RecorderRunner -Config $config -SetupScript ${q(setup)} -ModuleRoot ${q(temporary)};$ready=$null;$stop=$null;try{$ready=Get-P2RecorderRunnerReport $runner}finally{$stop=Stop-P2RecorderRunner $runner};@{ready=$ready;stop=$stop;selfPid=[int]$PID;queryPid=[P2WarmupDefaultControl]::LastQueryPid;probePid=[P2WarmupDefaultControl]::LastProbePid;query=[P2WarmupDefaultControl]::QueryCalls;owner=[P2WarmupDefaultControl]::OwnerCalls;window=[P2WarmupDefaultControl]::WindowCalls;queryConstructed=[P2WarmupDefaultControl]::QueryConstructed;snapshotConstructed=[P2WarmupDefaultControl]::SnapshotConstructed;windowConstructed=[P2WarmupDefaultControl]::WindowConstructed;opened=[P2WarmupDefaultControl]::Opened;closed=[P2WarmupDefaultControl]::Closed;times=[P2WarmupDefaultControl]::TimesCalls;queryRemaining=[P2WarmupDefaultControl]::QueryRemaining;snapCreated=[P2WarmupDefaultControl]::SnapshotCreated;snapClosed=[P2WarmupDefaultControl]::SnapshotClosed;snapRemaining=[P2WarmupDefaultControl]::SnapshotRemaining;doubleClose=[P2WarmupDefaultControl]::DuplicateClose;events=@([P2WarmupDefaultControl]::Events.ToArray())}|ConvertTo-Json -Depth 20`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{input:compilation,encoding:'utf8',windowsHide:true,timeout:20000});assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);const result=JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
 assert.equal(result.ready.status,'READY',JSON.stringify(result.ready));assert.equal(result.stop.cleanup.verified,true);assert.equal(result.stop.productStarts,0);assert.equal(result.stop.uiaSamples,0);assert.deepEqual(result.stop.failure,null);assert.equal(result.snapCreated,result.snapClosed);assert.equal(result.queryRemaining,0);assert.equal(result.snapRemaining,0);assert.equal(result.doubleClose,0);
 if(revision)assert.deepEqual([result.query,result.owner,result.window],[0,0,0],'the reviewed old default factory never invokes metadata warmup');
 assert.deepEqual([result.query,result.owner,result.window],[1,1,1]);assert.equal(result.queryPid,result.selfPid);assert.equal(result.probePid,result.selfPid);assert.deepEqual(result.events.slice(0,7),['QUERY','OWNER','WINDOW','PROBE_OPEN','PROBE_CLOSE','SNAPSHOT','SNAPSHOT']);assert.equal(result.queryConstructed,1);assert.equal(result.snapshotConstructed,1);assert.equal(result.windowConstructed,1);assert.equal(result.opened,1);assert.equal(result.closed,1);assert.equal(result.times,1);assert.ok(result.snapCreated>=2);assert.doesNotMatch(JSON.stringify(result),/PRIVATE_|FORBIDDEN_|commandLine|nativeHandle/iu);
});
