import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const dir=path.resolve('tools/wb08/p2-recorder');
const q=s=>"'"+s.replaceAll("'","''")+"'";
const fake=`
public sealed class ProviderQueryFake : Wb08.P2Recorder.IQueryApi {
 public bool CloseOk=true,TimesOk=true,ThrowWait; public int ActualPid=71,Closes,WaitDelay,Error=6;public uint WaitResult=258;
 public long Born=System.DateTime.Parse("2026-11-17T00:00:00Z").ToUniversalTime().ToFileTimeUtc();
 public long Exit=System.DateTime.Parse("2026-11-17T00:00:00.150Z").ToUniversalTime().ToFileTimeUtc();
 public System.IntPtr Open(uint access,bool inherit,int pid){return new System.IntPtr(12345);}
 public bool Times(System.IntPtr h,out long born,out long exit){born=Born;exit=Exit;return TimesOk;}
 public uint Pid(System.IntPtr h){return (uint)ActualPid;}
 public uint Wait(System.IntPtr h){if(ThrowWait)throw new System.InvalidOperationException("PRIVATE_WAIT_ERROR");if(WaitDelay>0)System.Threading.Thread.Sleep(WaitDelay);return WaitResult;}
 public bool Close(System.IntPtr h){Closes++;return CloseOk;}public int LastError{get{return Error;}}
}
public sealed class ProviderPrivateException : System.Exception {
 public int MessageReads,DataReads;
 public override string Message {get{MessageReads++;return "PRIVATE_EXCEPTION_TEXT";}}
 public override System.Collections.IDictionary Data {get{DataReads++;return base.Data;}}
}
public sealed class ProviderSnapshotFake : Wb08.P2Recorder.IProcessSnapshotApi {
 public bool CloseOk=true,FirstOk=true;public int Closes;public int LastError{get{return FirstOk?18:5;}}
 public System.IntPtr Create(uint f,uint p){return new System.IntPtr(54321);}
 public bool First(System.IntPtr h,out Wb08.P2Recorder.ProcessRow row){row=new Wb08.P2Recorder.ProcessRow(4,0,"System");return FirstOk;}
 public bool Next(System.IntPtr h,out Wb08.P2Recorder.ProcessRow row){row=null;return false;}
 public bool Close(System.IntPtr h){Closes++;return CloseOk;}
}
public sealed class ProviderWindowFake : Wb08.P2Recorder.IWindowMetadataApi {
 public ProviderQueryFake ExitsDuringRead;
 public int Reads;
 public long[] Handles(){Reads++;if(ExitsDuringRead!=null)ExitsDuringRead.WaitResult=0;return new long[0];}public int OwnerPid(long h){return 71;}
 public bool Visible(long h){return true;}public string ClassName(long h){return "Chrome_WidgetWin_1";}
}
public sealed class ProviderMetadataFake : Wb08.P2Recorder.IProcessMetadataApi {
 public string ImageValue=@"C:\\fixture\\runtime\\electron\\electron.exe", CommandValue="\\"C:\\\\fixture\\\\runtime\\\\electron\\\\electron.exe\\" \\"C:\\\\fixture\\\\tools\\\\portable-start.mjs\\"";
 public uint SessionValue=1;
 public int Images, Opens, Closes, Outstanding, OpenError, ReadError, CloseError;
 public string Domain="fixture", User="user";
 private void Held(System.IntPtr handle){if(handle.ToInt64()!=12345)throw new System.InvalidOperationException("PRIVATE_WRONG_PIN");}
 public string Image(System.IntPtr handle){Held(handle);Images++;return ImageValue;}
 public uint Session(int pid){if(pid!=71)throw new System.InvalidOperationException("PRIVATE_WRONG_PID");return SessionValue;}
 public int ParentPid(System.IntPtr handle,int pid){Held(handle);return 90;}
 public string CommandLine(System.IntPtr handle){Held(handle);return CommandValue;}
 public Wb08.P2Recorder.IProcessMetadataToken OpenToken(System.IntPtr handle){
  Held(handle); Opens++;
  if(OpenError!=0)throw new System.ComponentModel.Win32Exception(OpenError,"PRIVATE_ACCESS_DENIED");
  Outstanding++;
  return new Token(this);
 }
 private sealed class Token : Wb08.P2Recorder.IProcessMetadataToken {
  private readonly ProviderMetadataFake api;
  private bool closed;
  public Token(ProviderMetadataFake api){this.api=api;}
  public Wb08.P2Recorder.ProcessMetadataAccount ReadAccount(){
   if(closed||api.ReadError!=0)throw new System.ComponentModel.Win32Exception(api.ReadError,"PRIVATE_TOKEN_INFO");
   return new Wb08.P2Recorder.ProcessMetadataAccount(api.Domain,api.User);
  }
  public void Dispose(){
   api.Closes++;
   if(closed||api.CloseError!=0)throw new System.ComponentModel.Win32Exception(api.CloseError,"PRIVATE_CLOSE");
   closed=true;api.Outstanding--;
  }
 }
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
 const bootstrap='[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);& ([scriptblock]::Create([Console]::In.ReadToEnd()))';
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(bootstrap,'utf16le').toString('base64')],{input:code,encoding:'utf8',windowsHide:true,timeout:20000});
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

test('compiled EXIT checks preserve both brackets and reject mismatches for existing diagnostics',()=>{
 const result=run(create+String.raw`
$pin=& $p.Pin @{pid=71}
$projection=[Wb08.P2Recorder.NativeRecorderProjection]
try{
 $before=$t0.AddMilliseconds(110);$after=$t0.AddMilliseconds(130)
 $raw=$pin.ExitProof()
 $live=$projection::TryReadNativeExit([long]110,$before,$pin,$raw,$after,[long]130,100)
 $badClock=$projection::TryReadNativeExit('110',$before,$pin,$raw,$after,[long]130,100)
 $badDuration=$projection::TryReadNativeExit([long]0,$before,$pin,$raw,$before,[long]100,99)
 $query.WaitResult=0;$query.Exit=$t0.AddMilliseconds(120).ToFileTimeUtc();$raw=$pin.ExitProof()
 $exited=$projection::TryReadNativeExit([long]110,$before,$pin,$raw,$after,[long]130,100)
 $future=$projection::TryReadNativeExit([long]110,$before,$pin,$raw,$before,[long]110,100)
 $liveView=$projection::TryReadExitProof($live);$exitView=$projection::TryReadExitProof($exited)
 $proven=$projection::TryVerifyExitProof($exitView.CheckedAt,$pin.StartedUtc,$after,$exitView.Exited,$exitView.ExitUtc)
 $unproven=$projection::TryVerifyExitProof($exitView.CheckedAt,$pin.StartedUtc,$before,$exitView.Exited,$exitView.ExitUtc)
 $liveWithExit=$projection::TryVerifyExitProof($liveView.CheckedAt,$pin.StartedUtc,$after,$false,$exited.exitUtc)
 $wrongShape=$projection::TryReadExitProof(@{checked='true';exited=$false;exitUtc=$null;checkedUtc=$live.checkedUtc})
 @{live=$live;exited=$exited;accepted=$proven;refused=@($badClock,$badDuration,$future,$unproven,$liveWithExit,$wrongShape)} | ConvertTo-Json -Depth 7
}finally{$null=& $p.Release $pin}
`);
 assert.deepEqual(result.live,{checked:true,exited:false,exitUtc:null,checkedUtc:'2026-11-17T00:00:00.1100000Z'});
 assert.deepEqual(result.exited,{checked:true,exited:true,exitUtc:'2026-11-17T00:00:00.1200000Z',checkedUtc:'2026-11-17T00:00:00.1300000Z'});
 assert.equal(result.accepted,true);
 assert.deepEqual(result.refused,[null,null,null,false,false,null]);
});

test('compiled recorder preserves the EXIT first error and never repeats a provider observation',()=>{
 const result=run(create+String.raw`
$config+=@{pollMs=20;maxGapMs=100;maxCaptureMs=1500;maxFrames=3;maxPins=1;maxRecords=4}
$p.NativeCapture=$true
$rows=@(foreach($mode in @('lag','shape','order')){
 $state=New-P2RecorderState $config;$state.captureStart=[long]0;$state.lastFrame=[long]0
 $node=[pscustomobject]@{mainPid=[int]71;startedUtc=$t0.ToString('o');exited=$null;exitUtc=$null;exitCheckedUtc=$null;exitSource='NOT_CHECKED'}
 $state.nodes.Add($node);$state.pins['71']=@{pin='unused'}
 $track=@{ms=[long]81;exit=0;utc=0}
 $p.Clock={$track.ms}.GetNewClosure()
 $p.Exit={
  $track.exit++
  $checked=if($mode-ceq'shape'){'true'}else{$true}
  @{checked=$checked;exited=$false;exitUtc=$null;checkedUtc=$t0.AddMilliseconds(1).ToString('o')}
 }.GetNewClosure()
 $p.UtcNow={
  $track.utc++
  if($mode-ceq'lag'){$track.ms+=20}
  if($mode-ceq'order'){$t0}else{$t0.AddMilliseconds(2)}
 }.GetNewClosure()
 try{Update-P2RecorderExits $state $p}catch{Set-P2RecorderFailure $state 'CAPTURE_UNPROVEN' $state.stage $_ $state.activePid}
 @{failure=$state.failure;source=$node.exitSource;records=$state.records.Count;exit=$track.exit;utc=$track.utc}
})
$rows | ConvertTo-Json -Depth 7
`);
 assert.deepEqual(result.map(row=>[row.failure.stage,row.failure.exitSubstage,row.failure.exitOperation,row.failure.fieldCode,row.failure.reasonCode]),[
   ['EXIT','CALL_POSTCHECK','UTC_NOW','CAPTURE_BUDGET','P2_RECORDER_POLL_LAGGED'],
   ['EXIT','PROOF_VALIDATE','EXIT_PROOF','CHECKED','P2_RECORDER_EXIT_UNAVAILABLE'],
   ['EXIT','PROOF_VALIDATE','EXIT_PROOF','CHECKED_AFTER_NOW','P2_RECORDER_EXIT_UNAVAILABLE'],
 ]);
 assert.deepEqual(result.map(row=>[row.records,row.exit,row.utc,row.source]),[
   [0,1,1,'NOT_CHECKED'],[0,1,0,'NOT_CHECKED'],[0,1,1,'NOT_CHECKED'],
 ]);
});

test('compiled candidate path owns a late pin before its guard and releases it exactly once',()=>{
 const result=run(create+String.raw`
$config+=@{pollMs=20;maxGapMs=100;maxCaptureMs=1500;maxFrames=3;maxPins=1;maxRecords=4}
$p.NativeCapture=$true
$state=New-P2RecorderState $config;$state.captureStart=[long]0;$state.lastFrame=[long]0
$rows=[Collections.Generic.List[object]]::new();$rows.Add(@{pid=[int]71;parentPid=[int]90;name='cmd.exe'})
$source=$p.Pin;$track=@{ms=[long]0;pin=0;metadata=0}
$p.Clock={$track.ms}.GetNewClosure()
$p.Pin={param($row);$track.pin++;$pin=& $source $row;$track.ms=[long]101;$pin}.GetNewClosure()
$p.Metadata={$track.metadata++;throw 'PRIVATE_UNEXPECTED'}.GetNewClosure()
$failure=$null
try{Read-P2RecorderCandidates $state $p $rows $false}catch{$failure=$_.Exception.InnerException.Message}
$owned=$state.pins.Count
Stop-P2Recorder $state $p
@{failure=$failure;owned=$owned;pin=$track.pin;metadata=$track.metadata;records=$state.records.Count;cleanup=$state.cleanup;closed=$query.Closes} | ConvertTo-Json -Depth 7
`);
 assert.equal(result.failure,'P2_RECORDER_CALL_LAGGED');
 assert.deepEqual([result.owned,result.pin,result.metadata,result.records,result.closed],[1,1,0,0,1]);
 assert.equal(result.cleanup.verified,true);
 assert.deepEqual(result.cleanup.remaining,[]);
});

test('compiled window refresh records a bound GUI and preserves the first diagnostic without rereading metadata',()=>{
 const result=run(create+String.raw`
$config+=@{pollMs=20;maxGapMs=100;maxCaptureMs=1500;maxFrames=3;maxPins=1;maxRecords=4}
$p.NativeCapture=$true
$row=@{pid=[int]71;parentPid=[int]90;name='electron.exe'}
$pin=& $p.Pin $row
$metadata=@{mainPid=[int]71;parentPid=[int]90;startedUtc=$pin.StartedUtc;account=$config.account;session=[int]1
 exe=$raw.exe;role='GUI';argumentKind='INSTALL_ROOT';handle=[long]0;visible=$false}
$legacyNode=(Get-Command ConvertTo-P2RecorderNodeWithDiagnostics -CommandType Function).ScriptBlock
$legacyRecord=(Get-Command Add-P2RecorderRecord -CommandType Function).ScriptBlock
function ConvertTo-P2RecorderNodeWithDiagnostics($State,$Metadata,$Pin,$Row){
 $track.fallback++; & $legacyNode $State $Metadata $Pin $Row
}
function Add-P2RecorderRecord($State,$Kind,$ProcessId){
 if($Kind-ceq'WINDOW_REFRESH'){$track.psRecord++}
 & $legacyRecord $State $Kind $ProcessId
}
$results=@(foreach($mode in @('valid','identity','shape','lag')){
 $state=New-P2RecorderState $config
 $state.captureStart=[long]0;$state.lastClock=[long]70;$state.lastFrame=[long]70
 $node=ConvertTo-P2RecorderNode $state $metadata $pin $row
 $node.exited=$false;$node.exitCheckedUtc=$t0.AddMilliseconds(70).ToString('o');$node.exitSource='RETAINED_QUERY_PIN_EXIT_CONTRACT'
 $state.nodes.Add($node);$state.pins['71']=@{pin=$pin;row=$row;node=$node;released=$false}
 $track=@{ms=[long]80;metadata=0;fallback=0;psRecord=0}
 $p.Clock={$track.ms}.GetNewClosure()
 $p.Snapshot={@{complete=$true;error=$null;errors=@();rows=@($row)}}.GetNewClosure()
 $p.Metadata={
  param($held,$observed)
  $track.metadata++
  if(![object]::ReferenceEquals($held,$pin)-or$observed.pid-ne71-or$observed.parentPid-ne90-or$observed.name-cne'electron.exe'){
   throw 'FIXTURE_REFRESH_BINDING'
  }
  $track.ms=if($mode-ceq'lag'){[long]181}else{[long]81}
  $fresh=$metadata.Clone();$fresh.handle=[long]444;$fresh.visible=$true
  if($mode-ceq'identity'){$fresh.exe=$fresh.exe.ToUpperInvariant()}
  if($mode-ceq'shape'){$fresh.handle='444'}
  $fresh
 }.GetNewClosure()
 try{Read-P2RecorderFrame $state $p}catch{Set-P2RecorderFailure $state 'CAPTURE_UNPROVEN' $state.stage $_ $state.activePid}
 @{mode=$mode;track=$track;failure=$state.failure;activePid=$state.activePid;records=@($state.records.ToArray())
  window=@($node.handle,$node.visible,$node.observedMs);exit=@($node.exited,$node.exitCheckedUtc,$node.exitSource)}
})
$null=& $p.Release $pin
$results | ConvertTo-Json -Depth 8
`);
 assert.deepEqual(result.map(row=>[row.mode,row.track.metadata,row.track.fallback,row.track.psRecord]),[
  ['valid',1,0,0],['identity',1,1,0],['shape',1,1,0],['lag',1,0,0],
 ]);
 const [valid,identity,shape,lag]=result;
 assert.equal(valid.failure,null);
 assert.equal(valid.activePid,null);
 assert.deepEqual(valid.window,[444,true,81]);
 assert.deepEqual(valid.records,[{sequence:1,kind:'SNAPSHOT',pid:null,atMs:80},{sequence:2,kind:'WINDOW_REFRESH',pid:71,atMs:81}]);
 assert.deepEqual([identity,shape,lag].map(row=>[row.failure.stage,row.failure.pid,row.failure.metadataSubstage,
  row.failure.fieldCode,row.failure.reasonCode]),[
  ['METADATA',71,'NODE_VALIDATE','EXE','P2_RECORDER_REFRESH_IDENTITY_DRIFT'],
  ['METADATA',71,'NODE_VALIDATE','HWND','P2_RECORDER_IDENTITY_INVALID'],
  ['METADATA',71,'CALL_POSTCHECK','CALL_DURATION','P2_RECORDER_CALL_LAGGED'],
 ]);
 for(const row of [identity,shape,lag]){
  assert.deepEqual(row.window,[0,false,70]);
  assert.deepEqual(row.records,valid.records.slice(0,1));
 }
 for(const row of result)assert.deepEqual(row.exit,[false,'2026-11-17T00:00:00.0700000Z','RETAINED_QUERY_PIN_EXIT_CONTRACT']);
 safe(result);
});

for(const mode of ['backwards','slow'])test('exit '+mode+' cannot return a usable life proof',()=>{
 const r=run(`${mode==='slow'?'$config.maxCallMs=1;':''}`+create+`$pin=& $p.Pin ([pscustomobject]@{pid=71});$clock.mode='${mode==='slow'?'advance':mode}';$failed=$false;try{$null=& $p.Exit $pin}catch{$failed=$true};$null=& $p.Release $pin;@{failed=$failed}|ConvertTo-Json`);
 assert.equal(r.failed,true);
});

test('native EXIT distinguishes retained-handle refusals and UTC bracket failures', () => {
 const result=run(String.raw`
 $config+=@{pollMs=20;maxGapMs=100;maxCaptureMs=1500;maxFrames=50;maxPins=32;maxRecords=200}
 $cases=@(foreach($mode in @('before-ms','after-ms','reverse-ms','slow-ms','before-utc','after-utc','reverse-utc','slow-utc','birth','future','clock-throw','utc-throw','after-clock-throw','after-utc-throw','invalid-pin','closed-pin','wait-fails','wait-unexpected','times-fail','drift','early-exit','api-fault')){
  $query=[ProviderQueryFake]::new();$deps.QueryApi=$query;$track=@{ms=0;utc=0}
  $deps.Clock={
   $track.ms++
   if($track.ms-eq2){
    if($mode-ceq'before-ms'){return 'PRIVATE_BAD_CLOCK'}
    if($mode-ceq'clock-throw'){throw [InvalidOperationException]::new('PRIVATE_CLOCK_FAILURE')}
   }
   if($track.ms-eq3){switch($mode){'after-ms'{return 'PRIVATE_BAD_CLOCK'} 'reverse-ms'{return [long]99} 'slow-ms'{return [long]201} 'after-clock-throw'{throw 'PRIVATE_AFTER_CLOCK'}}}
   [long]100
  }.GetNewClosure()
  $deps.UtcNow={
   $track.utc++
   if($mode-ceq'utc-throw'){throw [InvalidOperationException]::new('PRIVATE_UTC_FAILURE')}
   if($mode-ceq'birth'){return $t0.AddTicks(-1)}
   if($track.utc-eq1-and$mode-ceq'before-utc'){return 'PRIVATE_BAD_UTC'}
   if($track.utc-eq2){
    switch($mode){'after-utc'{return $t0.ToLocalTime()} 'reverse-utc'{return $t0.AddMilliseconds(99)} 'slow-utc'{return $t0.AddMilliseconds(201)} 'after-utc-throw'{throw 'PRIVATE_AFTER_UTC'}}
   }
   $t0.AddMilliseconds(100)
  }.GetNewClosure()
  $p=New-P2NativeProvider $config $deps
  $pin=& $p.Pin @{pid=71};$inputPin=$pin
  switch($mode){
   'future'{$query.WaitResult=0;$query.Exit=$t0.AddMilliseconds(100).AddTicks(1).ToFileTimeUtc()}
   'invalid-pin'{$inputPin='PRIVATE_PIN'}
   'closed-pin'{$pin.Dispose()}
   'wait-fails'{$query.WaitResult=[uint32]::MaxValue}
   'wait-unexpected'{$query.WaitResult=128}
   'times-fail'{$query.WaitResult=0;$query.TimesOk=$false}
   'drift'{$query.WaitResult=0;$query.Born++}
   'early-exit'{$query.WaitResult=0;$query.Exit=$query.Born-1}
   'api-fault'{$query.ThrowWait=$true}
  }
  $s=New-P2RecorderState $config
  try{$null=Invoke-P2RecorderProvider $s $p 'Exit' @($inputPin)}
  catch{Set-P2RecorderFailure $s 'CAPTURE_UNPROVEN' $s.stage $_ 71}
  finally{$null=& $p.Release $pin}
  $remaining=& $p.Remaining
  @{failure=$s.failure;remaining=$remaining.remaining.Count;complete=$remaining.complete;closed=$query.Closes}
 })
 $cases | ConvertTo-Json -Depth 8
 `);
 const clock='P2_PROVIDER_EXIT_CLOCK_INVALID', unavailable='P2_PROVIDER_EXIT_UNAVAILABLE';
 const expected=[
  ['WALL_BRACKET',clock,'BEFORE_CLOCK','System.String'],['WALL_BRACKET',clock,'AFTER_CLOCK','System.String'],
  ['WALL_BRACKET',clock,'CLOCK_REVERSED','System.Int64'],['WALL_BRACKET',clock,'CALL_DURATION','System.Int64'],
  ['WALL_BRACKET',clock,'BEFORE_UTC','System.String'],['WALL_BRACKET',clock,'AFTER_UTC','System.DateTime'],
  ['WALL_BRACKET',clock,'UTC_REVERSED','System.DateTime'],['WALL_BRACKET',clock,'UTC_DURATION','System.Double'],
  ['WALL_BRACKET',clock,'BIRTH_UTC','System.DateTime'],['PIN_PROOF','P2_PROVIDER_EXIT_FUTURE','EXIT_UTC','System.DateTime'],
  ['WALL_BRACKET','SOURCE_EXCEPTION','BEFORE_CLOCK',null],['WALL_BRACKET','SOURCE_EXCEPTION','BEFORE_UTC',null],
  ['WALL_BRACKET','SOURCE_EXCEPTION','AFTER_CLOCK',null],['WALL_BRACKET','SOURCE_EXCEPTION','AFTER_UTC',null],
  ['PIN_PROOF',unavailable,'PIN','System.String'],
  ...['NOT_HELD','WAIT_FAILED','WAIT_UNEXPECTED','TIMES_FAILED','IDENTITY_CHANGED','EXIT_INVALID','API_FAILED']
    .map(code=>['PIN_PROOF',unavailable,'PIN',null,'P2_QUERY_PIN_'+code]),
 ];
 assert.deepEqual(result.map(({failure})=>failure&&[
  failure.exitSubstage,failure.reasonCode,failure.fieldCode,failure.observedClrType,
  ...(failure.nativeReasonCode?[failure.nativeReasonCode]:[]),
 ]),expected);
 for(const {failure,remaining,complete,closed} of result){
  assert.equal(failure.exitOperation,'EXIT_PROOF');
  assert.equal(failure.stage,'EXIT');
  assert.deepEqual([remaining,complete,closed],[0,true,1]);
 }
 safe(result);
});

test('EXIT projection only outputs closed scalars and skips exception message, data and ETS lookup', () => {
 const result=run(String.raw`
 $config+=@{pollMs=20;maxGapMs=100;maxCaptureMs=1500;maxFrames=50;maxPins=32;maxRecords=200}
 $poison=[ProviderPrivateException]::new()
 $context=@{exitSubstage='PROVIDER_CALL';exitOperation='EXIT_PROOF';reasonCode='SOURCE_EXCEPTION';fieldCode='PROVIDER'}
 $note=@{exitSubstage='PIN_PROOF';reasonCode='PRIVATE_CODE';fieldCode='PIN';observedClrType='System.String';private='PRIVATE_NOTE'}
 $projected=Get-P2RecorderError $poison 'CAPTURE_UNPROVEN' 'EXIT' 71 $context $note
 $track=@{lookup=0};$s=New-P2RecorderState $config
 $p=@{Clock={[long]0};Exit={throw [UnauthorizedAccessException]::new('PRIVATE_SOURCE')}}
 $p|Add-Member ScriptProperty ExitFailureLookup {$track.lookup++;throw 'PRIVATE_LOOKUP'}
 try{$null=Invoke-P2RecorderProvider $s $p 'Exit'}catch{Set-P2RecorderFailure $s 'CAPTURE_UNPROVEN' $s.stage $_ 71}
 @{projected=$projected;actual=$s.failure;reads=@($poison.MessageReads,$poison.DataReads,$track.lookup)}|ConvertTo-Json -Depth 8
 `);
 assert.deepEqual(result.reads,[0,0,0]);
 for(const failure of [result.projected,result.actual]){
  assert.deepEqual(Object.keys(failure).sort(),[
   'code','stage','pid','errorType','hresult','nativeErrorCode','exitSubstage','exitOperation',
   'reasonCode','fieldCode','observedClrType','nativeReasonCode',
  ].sort());
  assert.equal(failure.reasonCode,'SOURCE_EXCEPTION');
  assert.equal(failure.exitSubstage,'PROVIDER_CALL');
 }
 assert.equal(result.projected.errorType,'OTHER');
 assert.equal(result.actual.errorType,'System.UnauthorizedAccessException');
 safe(result);
});

test('warmup uses its existing self pin for EXIT and retains only a failed close for cleanup', () => {
 const result=run(String.raw`
 $cases=@(foreach($closeOk in @($true,$false)){
  $query=[ProviderQueryFake]::new();$query.CloseOk=$closeOk
  $metadata=[ProviderMetadataFake]::new();$window=[ProviderWindowFake]::new()
  $deps.QueryApi=$query;$deps.Remove('ReadMetadata');$deps.ProcessMetadataApi=$metadata;$deps.WindowApi=$window
  $counts=@{utc=0};$deps.UtcNow={$counts.utc++;throw [InvalidOperationException]::new('PRIVATE_EXIT_WARMUP')}.GetNewClosure()
  $p=New-P2NativeProvider $config $deps
  $failure=$null
  try{$null=& $p.MetadataWarmup}catch{$failure=(Get-P2RecorderError $_ 'WARMUP_UNPROVEN' 'METADATA_WARMUP').errorType}
  $first=& $p.Remaining
  $query.CloseOk=$true;$last=& $p.Remaining
  @{failure=$failure;utc=$counts.utc;firstComplete=$first.complete;lastComplete=$last.complete;remaining=$last.remaining.Count;closes=$query.Closes;tokens=$metadata.Outstanding;tokenCloses=$metadata.Closes}
 })
 $cases|ConvertTo-Json -Depth 8
 `);
 const common={failure:'System.InvalidOperationException',utc:1,lastComplete:true,remaining:0,tokens:0,tokenCloses:1};
 assert.deepEqual(result,[{...common,firstComplete:true,closes:1},{...common,firstComplete:false,closes:3}]);
 safe(result);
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


const retainedFixture=String.raw`
$api=[ProviderMetadataFake]::new();$deps.Remove('ReadMetadata')
$deps.ProcessMetadataApi=$api;$deps.WindowApi=[ProviderWindowFake]::new()
$p=New-P2NativeProvider $config $deps
$row=@{pid=[int]71;parentPid=[int]90;name='electron.exe'}
$pin=& $p.Pin $row
`;

test('retained metadata projects a bound row and Remaining retries a failed token close',()=>{
 const r=run(retainedFixture+String.raw`
$metadata=& $p.Metadata $pin $row
$api.CloseError=6
$note=$null;try{$null=& $p.Metadata $pin $row}catch{$note=& $p.MetadataFailureLookup $_}
$released=& $p.Release $pin
$first=& $p.Remaining;$held=$api.Outstanding
$api.CloseError=0
$last=& $p.Remaining;$again=& $p.Remaining
@{metadata=$metadata;note=$note;released=$released;images=$api.Images;opens=$api.Opens;closes=$api.Closes;held=$held;tokens=$api.Outstanding;first=$first;last=$last;again=$again}|ConvertTo-Json -Depth 8
`);
 assert.equal(r.metadata.role,'BOOTSTRAP');
 assert.equal(r.metadata.startedUtc,'2026-11-17T00:00:00.0000000Z');
 assert.deepEqual(r.note,{metadataSubstage:'SOURCE_OWNER',reasonCode:'P2_PROVIDER_OWNER_UNAVAILABLE',fieldCode:'OWNER_STATUS',observedClrType:null,cachedPinStartedUtc:r.metadata.startedUtc});
 assert.equal(r.released,true);
 assert.equal(r.first.complete,false);
 assert.equal(r.first.errors[0].code,'RECOVERY_TOKEN_UNRELEASED');
 assert.equal(r.first.errors[0].nativeErrorCode,6);
 assert.equal(r.last.complete,true);
 assert.deepEqual(r.last.remaining,[]);
 assert.deepEqual(r.again,r.last);
 assert.deepEqual([r.images,r.opens,r.closes,r.held,r.tokens],[2,2,4,1,0]);
 safe(r);
});

test('native CMD metadata uses the fast path with or without a snapshot row and keeps the invocation bound',()=>{
 const result=run(String.raw`
$originalProjection=(Get-Command ConvertTo-P2ProviderMetadataReceipt -CommandType Function).ScriptBlock
$calls=@{fallback=0}
function ConvertTo-P2ProviderMetadataReceipt($context,$held,$observation,$safe,$birth,$detail){
 $calls.fallback++
 & $originalProjection $context $held $observation $safe $birth $detail
}
`+retainedFixture+String.raw`
$cmd=[IO.Path]::Combine($env:SystemRoot,'System32\cmd.exe')
$api.ImageValue=$cmd;$api.CommandValue='"'+$cmd+'" /d /c start-portable.cmd';$row.name='cmd.exe'
try{
 $accepted=& $p.Metadata $pin $row
 $caller=& $p.Metadata $pin $null
 $successFallbacks=$calls.fallback
 $failures=@(foreach($mode in @('parent','argument')){
  $candidate=$row.Clone()
  if($mode-ceq'parent'){$candidate.parentPid++}else{$api.CommandValue+=' PRIVATE_UNAPPROVED';$candidate=$null}
  try{$null=& $p.Metadata $pin $candidate;throw 'FIXTURE_ACCEPTED_DRIFT'}
  catch{& $p.MetadataFailureLookup $_}
 })
}finally{$null=& $p.Release $pin}
@{accepted=$accepted;caller=$caller;successFallbacks=$successFallbacks;failures=$failures;remaining=(&$p.Remaining)}|ConvertTo-Json -Depth 8
`);
 assert.deepEqual(result.caller,result.accepted);
 assert.equal(result.successFallbacks,0);
 assert.deepEqual(Object.keys(result.accepted).sort(),
   ['account','argumentKind','exe','handle','mainPid','parentPid','role','session','startedUtc','visible']);
 assert.deepEqual([result.accepted.role,result.accepted.argumentKind,result.accepted.parentPid],['CMD','START_PORTABLE',90]);
 assert.deepEqual(result.failures.map(note=>[note.fieldCode,note.reasonCode]),[
   ['ROW_BINDING','P2_PROVIDER_ROW_RACED'],['ARGUMENT_TEXT','P2_PROVIDER_ROLE_UNAPPROVED'],
 ]);
 assert.deepEqual(result.remaining,{complete:true,remaining:[],error:null,errors:[]});
 safe(result);
});

test('native Electron metadata and nodes cover all approved roles while rejected input keeps diagnostics',()=>{
 const result=run(String.raw`
$legacyMetadata=(Get-Command ConvertTo-P2ProviderMetadataReceipt -CommandType Function).ScriptBlock
$legacyNode=(Get-Command ConvertTo-P2RecorderNodeWithDiagnostics -CommandType Function).ScriptBlock
$calls=@{metadata=0;node=0}
function ConvertTo-P2ProviderMetadataReceipt($context,$held,$row,$safe,$birth,$detail){
 $calls.metadata++; & $legacyMetadata $context $held $row $safe $birth $detail
}
function ConvertTo-P2RecorderNodeWithDiagnostics($state,$value,$held,$row){
 $calls.node++; & $legacyNode $state $value $held $row
}
`+retainedFixture+String.raw`
$config.pollMs=20;$config.maxGapMs=100;$config.maxCaptureMs=1500;$config.maxFrames=50;$config.maxPins=32;$config.maxRecords=200
$state=New-P2RecorderState $config;$state.lastClock=[long]14;$state.stage='METADATA';$state.metadataDiagnostic=@{}
$p.NativeCapture=$true
$cases=@(
 ('"'+$api.ImageValue+'" "'+(Join-Path $config.install 'tools\portable-start.mjs')+'"')
 ($api.ImageValue+' '+$config.install)
 ($api.ImageValue+' --type=renderer')
 ($api.ImageValue+' --type gpu-process --another-flag')
 ($api.ImageValue+' --TYPE=UTILITY')
 ($api.ImageValue+' --type=crashpad-handler')
)
$roles=@(foreach($line in $cases){
 $api.CommandValue=$line
 $state.pins.Clear();$state.nodes.Clear()
 # Keep the real compiled candidate loop. Its pin callback returns the fixture's held query pin.
 $candidateProvider=$p.Clone();$candidateProvider.Pin={$pin}.GetNewClosure()
 $rows=[Collections.Generic.List[object]]::new();$rows.Add($row)
 Read-P2RecorderCandidates $state $candidateProvider $rows $false
 $n=$state.nodes[0];@($n.role,$n.argumentKind) -join '/'
})
$fast=$calls.Clone()
$rejects=@(foreach($mode in @('wrong-parent','unknown-type','case-drift')){
 $candidate=$row.Clone()
 if($mode-ceq'wrong-parent'){$candidate.parentPid++}
 elseif($mode-ceq'unknown-type'){$api.CommandValue=$api.ImageValue+' --type=browser'}
 else{$api.CommandValue=$api.ImageValue.ToUpperInvariant()+' '+$config.install}
 try{$null=& $p.Metadata $pin $candidate;throw 'FIXTURE_ACCEPTED_DRIFT'}catch{(& $p.MetadataFailureLookup $_).reasonCode}
})
$api.CommandValue=$api.ImageValue+' '+$config.install
$metadata=& $p.Metadata $pin $row;$metadata.argumentKind='CHROMIUM_CHILD'
$reason=$null;try{$null=ConvertTo-P2RecorderNode $state $metadata $pin $row}catch{$reason=$_.Exception.Message}
$null=& $p.Release $pin
@{roles=$roles;fast=$fast;rejects=$rejects;reason=$reason;fallbacks=$calls;remaining=(&$p.Remaining)}|ConvertTo-Json -Depth 6
`);
 assert.deepEqual(result.roles,['BOOTSTRAP/PORTABLE_START','GUI/INSTALL_ROOT',
  ...Array(4).fill('IGNORE/CHROMIUM_CHILD')]);
 assert.deepEqual(result.fast,{metadata:0,node:0});
 assert.deepEqual(result.rejects,['P2_PROVIDER_ROW_RACED','P2_PROVIDER_ROLE_UNAPPROVED','P2_PROVIDER_ROLE_UNAPPROVED']);
 assert.equal(result.reason,'P2_RECORDER_ROLE_INVALID');
 assert.deepEqual(result.fallbacks,{metadata:3,node:1});
 assert.deepEqual(result.remaining,{complete:true,remaining:[],error:null,errors:[]});
 safe(result);
});

test('compiled Electron chain handles pending and visible GUI states and delegates all rejected chains',()=>{
 const result=run(String.raw`
$fallbackCommand=Get-Command Resolve-P2RecorderChainWithDiagnostics -CommandType Function -ErrorAction SilentlyContinue
if($null-eq$fallbackCommand){$fallbackCommand=Get-Command Resolve-P2RecorderChain -CommandType Function}
$legacy=$fallbackCommand.ScriptBlock
$calls=@{fallback=0}
function Resolve-P2RecorderChainWithDiagnostics($state){$calls.fallback++; & $legacy $state}
function Node([int]$id,[int]$parent,$role,[int]$after){
 [pscustomobject]@{mainPid=$id;parentPid=$parent;role=$role;startedUtc=$t0.AddMilliseconds($after).ToString('o');
  exitUtc=$null;exitCheckedUtc=$t0.AddMilliseconds(40).ToString('o');exited=$false;handle=[long]0;visible=$false}
}
$cases=@(foreach($mode in @('pending','captured','exited-parent','absent-launcher','duplicate','missing-parent','late-birth','early-birth','no-proof')){
 $cmd=Node 71 1 CMD 5;$bootstrap=Node 72 71 BOOTSTRAP 10;$gui=Node 73 72 GUI 12;$child=Node 74 73 IGNORE 13
 $items=[Collections.Generic.List[object]]::new();foreach($n in @($cmd,$bootstrap,$gui,$child)){$items.Add($n)}
 $state=[ordered]@{launcher=$cmd;nodes=$items;status='CAPTURING';stage='EXIT';guiCandidate=$null;failure=$null}
 if($mode-cne'pending'){$gui.handle=[long]456;$gui.visible=$true}
 switch($mode){
  'exited-parent'{$bootstrap.exited=$true;$bootstrap.exitUtc=$t0.AddMilliseconds(12).ToString('o')}
  'absent-launcher'{$state.launcher=$null}
  'duplicate'{$items.Add((Node 75 72 GUI 14))}
  'missing-parent'{$gui.parentPid=90}
  'late-birth'{$bootstrap.exited=$true;$bootstrap.exitUtc=$t0.AddMilliseconds(11).ToString('o')}
  'early-birth'{$cmd.startedUtc=$t0.AddMilliseconds(11).ToString('o')}
  'no-proof'{$bootstrap.exited=$null}
 }
 $before=$calls.fallback;$reason=$null
 try{Resolve-P2RecorderChain $state}catch{$reason=$_.Exception.Message}
 if($null-ne$state.failure){$reason=$state.failure.code}
 @{mode=$mode;fallback=$calls.fallback-$before;status=$state.status;pid=$state.guiCandidate.mainPid;reason=$reason;stage=$state.stage}
})
@{cases=$cases}|ConvertTo-Json -Depth 6
`);
 const byMode=Object.fromEntries(result.cases.map(({mode,...facts})=>[mode,facts]));
 assert.deepEqual(byMode.pending,{fallback:0,status:'CAPTURING',pid:null,reason:null,stage:'CHAIN'});
 for(const mode of ['captured','exited-parent']) {
  assert.deepEqual(byMode[mode],{fallback:0,status:'CAPTURED',pid:73,reason:null,stage:'CHAIN'});
 }
 for(const [mode,reason] of Object.entries({
  'absent-launcher':'P2_RECORDER_LAUNCHER_REQUIRED',duplicate:'P2_RECORDER_ROLE_NOT_UNIQUE',
  'missing-parent':'PARENT_UNOBSERVED','late-birth':'P2_RECORDER_PARENT_TEMPORAL_UNPROVEN',
  'early-birth':'P2_RECORDER_PARENT_TEMPORAL_UNPROVEN','no-proof':'P2_RECORDER_PARENT_TEMPORAL_UNPROVEN',
 })) {
  assert.deepEqual(byMode[mode],{fallback:1,status:mode==='missing-parent'?'BLOCKED':'CAPTURING',pid:null,reason,stage:'CHAIN'});
 }
});

test('retained metadata denies unsafe query and owner fields and releases a token on read failure',()=>{
 const r=run(retainedFixture+String.raw`
$results=@(foreach($case in @(
 @{field='PIN';code=1067;command=$api.CommandValue;wait=[uint32]0},@{field='EXE';code=13;command=$api.CommandValue;image=''},
 @{field='ARGUMENT_TEXT';code=13;command="abc$([char]0)def"},@{field='SESSION';code=13;command=$api.CommandValue;session=[uint32]::MaxValue},
 @{field='OWNER_STATUS';code=5;command=$api.CommandValue;open=5},@{field='OWNER_STATUS';code=5;command=$api.CommandValue;read=5},
 @{field='OWNER_DOMAIN';code=13;command=$api.CommandValue;domain=''},@{field='OWNER_USER';code=13;command=$api.CommandValue;user=''}
)){
 $query.WaitResult=if($case.ContainsKey('wait')){$case.wait}else{[uint32]258}
 $api.ImageValue=if($case.ContainsKey('image')){$case.image}else{'C:\fixture\runtime\electron\electron.exe'}
 $api.SessionValue=if($case.ContainsKey('session')){$case.session}else{[uint32]1}
 $api.CommandValue=$case.command;$api.OpenError=[int]$case.open;$api.ReadError=[int]$case.read
 $api.Domain=if($case.ContainsKey('domain')){$case.domain}else{'fixture'}
 $api.User=if($case.ContainsKey('user')){$case.user}else{'user'}
 $failure=$null;$opens=$api.Opens;$images=$api.Images;$closes=$api.Closes
 try{$null=& $p.Metadata $pin $row}catch{
  $note=& $p.MetadataFailureLookup $_
  $failure=Get-P2RecorderError $_ 'P2_RECORDER_PROVIDER_FAILED' 'METADATA' $pin.Pid $null $note
 }
 @{expected=$case.field;code=$case.code;failure=$failure;opens=$api.Opens-$opens;images=$api.Images-$images;closes=$api.Closes-$closes;tokens=$api.Outstanding}
})
$null=& $p.Release $pin
@{results=$results;remaining=(&$p.Remaining)}|ConvertTo-Json -Depth 8
`);
 for(const item of r.results){
  const error=item.failure;
  assert.equal(error.fieldCode,item.expected);
  assert.equal(error.nativeErrorCode,item.code);
  assert.equal(error.cachedPinStartedUtc,'2026-11-17T00:00:00.0000000Z');
  assert.equal(item.tokens,0);
 }
 assert.deepEqual(r.results.map(x=>[x.failure.metadataSubstage,x.failure.reasonCode,x.failure.observedClrType]),[
  ['SOURCE_QUERY','P2_PROVIDER_METADATA_UNAVAILABLE',null],
  ['SOURCE_SCHEMA','P2_PROVIDER_METADATA_TYPE','System.String'],
  ['SOURCE_SCHEMA','P2_PROVIDER_METADATA_TYPE','System.String'],
  ['SOURCE_SCHEMA','P2_PROVIDER_METADATA_TYPE','System.UInt32'],
  ['SOURCE_OWNER','P2_PROVIDER_OWNER_UNAVAILABLE',null],
  ['SOURCE_OWNER','P2_PROVIDER_OWNER_UNAVAILABLE',null],
  ['SOURCE_OWNER','P2_PROVIDER_OWNER_UNAVAILABLE','System.String'],
  ['SOURCE_OWNER','P2_PROVIDER_OWNER_UNAVAILABLE','System.String'],
 ]);
 assert.deepEqual(r.results.map(x=>[x.images,x.opens,x.closes]),[[0,0,0],[1,0,0],[1,0,0],[1,0,0],[1,1,0],[1,1,1],[1,1,1],[1,1,1]]);
 assert.equal(r.remaining.complete,true);
 safe(r);
});

test('the retained life proof rejects exit during PID-based window enumeration',()=>{
 const r=run(retainedFixture+String.raw`
$deps.WindowApi.ExitsDuringRead=$query
$note=$null;try{$null=& $p.Metadata $pin $row}catch{$note=& $p.MetadataFailureLookup $_}
$null=& $p.Release $pin
@{note=$note;window=$deps.WindowApi.Reads;tokens=$api.Outstanding;remaining=(&$p.Remaining)}|ConvertTo-Json -Depth 8
`);
 assert.deepEqual(r.note,{metadataSubstage:'SOURCE_QUERY',reasonCode:'P2_PROVIDER_METADATA_UNAVAILABLE',fieldCode:'PIN',observedClrType:null,cachedPinStartedUtc:'2026-11-17T00:00:00.0000000Z'});
 assert.equal(r.window,1);assert.equal(r.tokens,0);assert.equal(r.remaining.complete,true);safe(r);
});

test('retained warmup preserves the 100 ms source limit and closes its temporary pin even on failure',()=>{
 const r=run(String.raw`
$api=[ProviderMetadataFake]::new();$window=[ProviderWindowFake]::new()
$deps.Remove('ReadMetadata');$deps.ProcessMetadataApi=$api;$deps.WindowApi=$window
$deps.Clock={if($api.Images-gt0){[long]101}else{[long]0}}.GetNewClosure()
$p=New-P2NativeProvider $config $deps
$timing=$null;$errorCode=$null;try{$null=& $p.MetadataWarmup ([ref]$timing)}catch{$errorCode=$_.Exception.Message}
$again=$null;try{$null=& $p.MetadataWarmup}catch{$again=$_.Exception.Message}
@{errorCode=$errorCode;again=$again;query=$api.Images;owner=$api.Opens;window=$window.Reads;pinCloses=$query.Closes;remaining=(&$p.Remaining);timing=$timing}|ConvertTo-Json -Depth 8
`);
 assert.equal(r.errorCode,'P2_PROVIDER_WARMUP_SOURCE_LAGGED');
 assert.equal(r.again,'P2_PROVIDER_WARMUP_ALREADY_USED');
 assert.deepEqual([r.query,r.owner,r.window,r.pinCloses],[1,0,0,1]);
 assert.deepEqual(Object.keys(r.timing),['AcquirePin','Query','Owner','WindowApi','ProviderMetadata','ExitProof','ReleaseTemporaryPin','Total']);
 for (const key of ['AcquirePin','Query','ReleaseTemporaryPin','Total']) assert.ok(Number.isFinite(r.timing[key]));
 for (const key of ['Owner','WindowApi','ProviderMetadata','ExitProof']) assert.equal(r.timing[key],null);
 assert.deepEqual(r.remaining,{complete:true,remaining:[],error:null,errors:[]});safe(r);
});

test('late total warmup limit preserves all eight measured segments after releasing the self pin', () => {
 const result=run(String.raw`
$api=[ProviderMetadataFake]::new();$window=[ProviderWindowFake]::new()
$deps.Remove('ReadMetadata');$deps.ProcessMetadataApi=$api;$deps.WindowApi=$window
$deps.Clock={if($query.Closes-gt0){[long]301}else{[long]0}}.GetNewClosure()
$p=New-P2NativeProvider $config $deps
$timing=$null;$errorCode=$null;try{$null=& $p.MetadataWarmup ([ref]$timing)}catch{$errorCode=$_.Exception.Message}
@{errorCode=$errorCode;timing=$timing;pinCloses=$query.Closes;remaining=(&$p.Remaining)}|ConvertTo-Json -Depth 8
`);
 assert.equal(result.errorCode,'P2_PROVIDER_WARMUP_TOTAL_LAGGED');
 assert.deepEqual(Object.keys(result.timing),['AcquirePin','Query','Owner','WindowApi','ProviderMetadata','ExitProof','ReleaseTemporaryPin','Total']);
 for (const value of Object.values(result.timing)) assert.ok(Number.isFinite(value) && value>=0);
 assert.equal(result.pinCloses,1);
 assert.deepEqual(result.remaining,{complete:true,remaining:[],error:null,errors:[]});safe(result);
});

test('retained warmup rejects a different account or session before EXIT and releases the pin', () => {
 const result=run(String.raw`
$cases=@(foreach($wrong in @('ACCOUNT','SESSION')){
 $query=[ProviderQueryFake]::new();$api=[ProviderMetadataFake]::new()
 if($wrong-ceq'ACCOUNT'){$api.User='PRIVATE_OTHER_USER'}else{$api.SessionValue=2}
 $deps.QueryApi=$query;$deps.Remove('ReadMetadata');$deps.ProcessMetadataApi=$api;$deps.WindowApi=[ProviderWindowFake]::new()
 $p=New-P2NativeProvider $config $deps
 $note=$null;$timing=$null;$utcBefore=$clock.utcCalls
 try{$null=& $p.MetadataWarmup ([ref]$timing)}catch{$note=& $p.MetadataFailureLookup $_}
 @{note=$note;exit=$timing.ExitProof;utcCalls=($clock.utcCalls-$utcBefore);closed=$query.Closes;tokens=$api.Outstanding;remaining=(&$p.Remaining)}
})
$cases | ConvertTo-Json -Depth 8
`);
 for(const [index,item] of result.entries()){
  assert.equal(item.note.metadataSubstage,'IDENTITY_BIND');
  assert.equal(item.note.reasonCode,'P2_PROVIDER_METADATA_INVALID');
  assert.equal(item.note.fieldCode,['ACCOUNT','SESSION'][index]);
  assert.equal(item.exit,null);
  assert.deepEqual([item.utcCalls,item.closed,item.tokens],[0,1,0]);
  assert.deepEqual(item.remaining,{complete:true,remaining:[],error:null,errors:[]});
 }
 safe(result);
});

test('native CMD node projection binds the snapshot and seven-digit birth, with diagnostics on drift', () => {
 const result=run(String.raw`
$p=New-P2NativeProvider $config $deps
$pin=& $p.Pin @{pid=71}
$config.pollMs=20;$config.maxGapMs=100;$config.maxCaptureMs=1500;$config.maxFrames=1;$config.maxPins=1;$config.maxRecords=4
$s=New-P2RecorderState $config;$s.stage='METADATA';$s.lastClock=[long]14;$s.metadataDiagnostic=@{}
$cmd=[IO.Path]::Combine($env:SystemRoot,'System32\cmd.exe')
$meta=@{mainPid=71;startedUtc=$pin.StartedUtc;parentPid=90;account=$config.account;session=1;exe=$cmd;role='CMD';argumentKind='START_PORTABLE';handle=[long]0;visible=$false}
$row=@{pid=71;parentPid=90;name='cmd.exe'}
try{
 $node=ConvertTo-P2RecorderNode $s $meta $pin $row
 $cases=@(foreach($broken in @('parent','birth','kind')){
  $data=$meta.Clone();$item=$row.Clone()
  switch($broken){'parent'{$item.parentPid=91};'birth'{$data.startedUtc='2026-11-17T00:00:00.0000001Z'};'kind'{$data.argumentKind='OTHER'}}
  try{$null=ConvertTo-P2RecorderNode $s $data $pin $item;throw 'FIXTURE_ACCEPTED_DRIFT'}
  catch{@{reason=$_.Exception.Message;field=$s.metadataDiagnostic.fieldCode}}
 })
 @{role=$node.role;observed=$node.observedMs;birth=$node.startedUtc;failures=$cases} | ConvertTo-Json -Depth 8
}finally{$null=& $p.Release $pin}
`);
 assert.equal(result.role,'CMD');
 assert.equal(result.observed,14);
 assert.equal(result.birth,'2026-11-17T00:00:00.0000000Z');
 assert.deepEqual(result.failures,[
  {reason:'P2_RECORDER_SNAPSHOT_IDENTITY_RACED',field:'ROW_BINDING'},
  {reason:'P2_RECORDER_IDENTITY_INVALID',field:'BIRTH_UTC'},
  {reason:'P2_RECORDER_ROLE_INVALID',field:'ARGUMENT_KIND'},
 ]);
});

test('native CMD handoff uses the compiled projection and rejects invalid metadata without a row',()=>{
 const result=run(create+String.raw`
$pin=& $p.Pin @{pid=71}
$s=@{config=$config;stage='HANDOFF';lastClock=[long]19}
$cmd=[IO.Path]::Combine($env:SystemRoot,'System32\cmd.exe')
$meta=@{mainPid=71;startedUtc=$pin.StartedUtc;parentPid=90;account=$config.account;session=1;exe=$cmd;role='CMD';argumentKind='START_PORTABLE';handle=[long]0;visible=$false}
$fallback=(Get-Command ConvertTo-P2RecorderNodeWithDiagnostics -CommandType Function).ScriptBlock
$calls=@{fallback=0}
function ConvertTo-P2RecorderNodeWithDiagnostics($state,$value,$held,$row){
 $calls.fallback++
 & $fallback $state $value $held $row
}
try {
 $node=ConvertTo-P2RecorderNode $s $meta $pin $null
 $successFallbacks=$calls.fallback
 $failures=@(foreach($field in @('mainPid','parentPid','startedUtc','account','session','exe','argumentKind','handle','visible')){
  $invalid=$meta.Clone();$invalid[$field]=$null
  try{$null=ConvertTo-P2RecorderNode $s $invalid $pin $null; 'ACCEPTED'}catch{$_.Exception.Message}
 })
 @{node=$node;successFallbacks=$successFallbacks;failures=$failures}|ConvertTo-Json -Depth 7
}finally{$null=& $p.Release $pin}
`);
 assert.equal(result.successFallbacks,0);
 assert.deepEqual([result.node.role,result.node.mainPid,result.node.observedMs,result.node.exitSource],['CMD',71,19,'NOT_CHECKED']);
 assert.deepEqual(result.failures,['P2_RECORDER_IDENTITY_INVALID','P2_RECORDER_IDENTITY_INVALID','P2_RECORDER_IDENTITY_INVALID',
  'P2_RECORDER_IDENTITY_INVALID','P2_RECORDER_IDENTITY_INVALID','P2_RECORDER_IDENTITY_INVALID','P2_RECORDER_IDENTITY_INVALID',
  'P2_RECORDER_IDENTITY_INVALID','P2_RECORDER_IDENTITY_INVALID']);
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
