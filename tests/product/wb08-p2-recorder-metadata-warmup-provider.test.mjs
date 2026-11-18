import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const dir=path.resolve('tools/wb08/p2-recorder');
const q=s=>"'"+s.replaceAll("'","''")+"'";
const fakeWindow=`
public sealed class BudgetWindowFake : Wb08.P2Recorder.IWindowMetadataApi {
 public int Calls;
 public long[] Handles(){Calls++; return new long[0];}
 public int OwnerPid(long h){throw new InvalidOperationException("PRIVATE_PID");}
 public bool Visible(long h){throw new InvalidOperationException("PRIVATE_VISIBLE");}
 public string ClassName(long h){throw new InvalidOperationException("PRIVATE_CLASS");}
}`;
const fixture=String.raw`$spec=SPEC
$c=[pscustomobject]@{ProcessId=[uint32]71;ParentProcessId=[uint32]90;CreationDate=[DateTime]::UtcNow;SessionId=[uint32]1;ExecutablePath='C:\fixture\powershell.exe';CommandLine='PRIVATE_CMD_LINE'}
$o=[pscustomobject]@{ReturnValue=[uint32]0;Domain='fixture';User='user'}
if($spec.mode-ceq'identity'){$o.User='different'}
$window=[BudgetWindowFake]::new()
$track=@{ms=[long]0;query=0;owner=0;reads=0;lastWindow=0;pid=$null}
$native=@{
 Query={param($id,$columns)$track.query++;$track.pid=$id;$track.ms+=$spec.query;if($spec.mode-ceq'query-throw'){throw [InvalidOperationException]::new('PRIVATE_SOURCE_FAILURE')};$c}.GetNewClosure()
 Owner={param($row)$track.owner++;$track.ms+=$spec.owner;if($spec.mode-ceq'clock-backwards'){$track.ms=[long]0};$o}.GetNewClosure()
 WindowApi=$window
}
$clock={if($window.Calls-gt$track.lastWindow){$track.lastWindow=$window.Calls;$track.ms+=$spec.window};$track.ms}.GetNewClosure()
$nativeRead=(Get-Command Read-P2NativeMetadata).ScriptBlock
$read={param($id,$warmup)$track.reads++;$track.ms+=$spec.front;$raw=& $nativeRead $id $native $null $warmup;$track.ms+=$spec.other;$raw}.GetNewClosure()
$context=@{maxCallMs=$spec.limit;account='fixture\user';session=1;metadataWarmupUsed=$false;dependencies=@{CurrentPid=[int]71;Clock=$clock;ReadMetadata=$read}}
$failure=$null;$ok=$null;$retryRejected=$false
try{$ok=Invoke-P2NativeMetadataWarmup $context}catch{
 if($_.Exception.Message-cmatch'^P2_PROVIDER_WARMUP_[A-Z_]+$'){$failure=$_.Exception.Message}
 else{$failure=(Get-P2RecorderError $_ 'WARMUP_SOURCE' 'METADATA_WARMUP').errorType}
}
if($spec.mode-in@('once','query-throw')){try{$null=Invoke-P2NativeMetadataWarmup $context}catch{$retryRejected=$_.Exception.Message-ceq'P2_PROVIDER_WARMUP_ALREADY_USED'}}
[ordered]@{ok=$ok;failure=$failure;retryRejected=$retryRejected;query=$track.query;owner=$track.owner;window=$window.Calls;reads=$track.reads;pid=$track.pid;ms=$track.ms}|ConvertTo-Json -Compress`;

function verify({query=94,owner=20,window=16,other=150,front=0,mode='normal',limit=100}={}){
 const seed=fixture.replace('SPEC',"('"+JSON.stringify({query,owner,window,other,front,mode,limit})+"'|ConvertFrom-Json)");
 const code="$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);"+
  "Add-Type -TypeDefinition ([IO.File]::ReadAllText("+q(path.join(dir,'window-metadata.cs'))+")+"+q(fakeWindow)+");"+
  ['recorder.ps1','provider.ps1'].map(name=>". ([scriptblock]::Create([IO.File]::ReadAllText("+q(path.join(dir,name))+")));").join('')+seed;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:20000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);
 assert.doesNotMatch(r.stdout,/PRIVATE_|commandLine|fixture\\user/iu);
 return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}
const counts=result=>[result.query,result.owner,result.window];

test('one bounded warmup targets the own PID and handles the measured 280 ms case once',()=>{
 const r=verify({mode:'once'});
 assert.equal(r.ok,true,JSON.stringify(r));
 assert.equal(r.ms,280);
 assert.equal(r.pid,71);
 assert.equal(r.reads,1);
 assert.deepEqual(counts(r),[1,1,1]);
 assert.equal(r.retryRejected,true);
});

test('exact 100 ms per source and 300 ms total are permitted',()=>{
 const r=verify({query:100,owner:100,window:100,other:0});
 assert.equal(r.ok,true,JSON.stringify(r));
 assert.equal(r.ms,300);
 assert.deepEqual(counts(r),[1,1,1]);
});

for(const [source,after] of [['query',[1,0,0]],['owner',[1,1,0]],['window',[1,1,1]]]){
 test(source+' at 101 ms is rejected before any later source, even if maxCallMs is 1000',()=>{
  const r=verify({[source]:101,other:0,limit:1000});
  assert.equal(r.failure,'P2_PROVIDER_WARMUP_SOURCE_LAGGED');
  assert.deepEqual(counts(r),after);
 });
}

test('warmup total cap rejects 301 ms with individually valid sources',()=>{
 const r=verify({other:171});
 assert.equal(r.failure,'P2_PROVIDER_WARMUP_TOTAL_LAGGED');
 assert.equal(r.ms,301);
 assert.deepEqual(counts(r),[1,1,1]);
});

test('an exhausted total blocks the next source and a bad clock blocks further reads',()=>{
 const total=verify({front:301,other:0});
 assert.equal(total.failure,'P2_PROVIDER_WARMUP_TOTAL_LAGGED');
 assert.deepEqual(counts(total),[0,0,0]);
 const clock=verify({mode:'clock-backwards'});
 assert.equal(clock.failure,'P2_PROVIDER_WARMUP_CLOCK_INVALID');
 assert.deepEqual(counts(clock),[1,1,0]);
});

test('source exception remains the first error with no retry, and returned self identity must match',()=>{
 const first=verify({mode:'query-throw',query:301});
 assert.equal(first.failure,'System.InvalidOperationException');
 assert.deepEqual(counts(first),[1,0,0]);
 assert.equal(first.retryRejected,true);
 const identity=verify({mode:'identity'});
 assert.equal(identity.failure,'P2_PROVIDER_WARMUP_IDENTITY_UNPROVEN');
 assert.deepEqual(counts(identity),[1,1,1]);
});
