import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const source=path.resolve('tools/wb08/p2-recorder/query-pin.cs');
const q=s=>"'"+s.replaceAll("'","''")+"'";
const fake=`
using System;
using Wb08.P2Recorder;
public sealed class FixtureQueryApi : IQueryApi {
 public IntPtr OpenResult=new IntPtr(1193046);public int Opens,Closes,TimesCalls,WaitCalls;public uint Access;public bool Inherit;public uint ActualPid=71;public int Error=5;public bool TimesOk=true,CloseOk=true,ThrowTimes=false,ThrowError=false;public uint WaitResult=258;
 public long Born=DateTime.Parse("2026-11-17T00:00:00Z").ToUniversalTime().ToFileTimeUtc();public long Exit=DateTime.Parse("2026-11-17T00:00:01Z").ToUniversalTime().ToFileTimeUtc();
 public IntPtr Open(uint access,bool inherit,int pid){Opens++;Access=access;Inherit=inherit;return OpenResult;}
 public bool Times(IntPtr h,out long born,out long exit){TimesCalls++;if(ThrowTimes)throw new InvalidOperationException("PRIVATE_NATIVE_GETTER");born=Born;exit=Exit;return TimesOk;}
 public uint Pid(IntPtr h){return ActualPid;}
 public uint Wait(IntPtr h){WaitCalls++;return WaitResult;}
 public bool Close(IntPtr h){Closes++;return CloseOk;}
 public int LastError{get{if(ThrowError)throw new InvalidOperationException("PRIVATE_ERROR_GETTER");return Error;}}
}
`;
function run(body){
 assert.ok(fs.existsSync(source),'P2_QUERY_PIN_NOT_IMPLEMENTED');
 const code=`$ErrorActionPreference='Stop';[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$f=[Console]::In.ReadToEnd();$s=[IO.File]::ReadAllText(${q(source)},[Text.UTF8Encoding]::new($false,$true));Add-Type -TypeDefinition ($f+[Environment]::NewLine+$s) -Language CSharp;${body}`;
 // Fake API is the only instantiated implementation; compiling P/Invoke declarations performs no source query.
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{input:fake,encoding:'utf8',windowsHide:true,timeout:20000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);
 return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}
const errorProjection=`function Error-Projection($r){$e=$r.Exception;while($null-ne$e.InnerException){$e=$e.InnerException};[ordered]@{type=$e.GetType().FullName;nativeErrorCode=$e.NativeErrorCode;safeCode=$e.Message;causeType=$e.CauseType;causeHResult=$e.CauseHResult;cleanupErrorCode=$e.CleanupErrorCode}}`;

test('query pin is acquired with minimum read and synchronize rights and never exports its raw handle',()=>{
 const r=run(`$a=[FixtureQueryApi]::new();$p=[Wb08.P2Recorder.QueryPin]::Acquire($a,71);$view=$p|ConvertTo-Json -Compress;$p.Dispose();$p.Dispose();@{pid=$p.Pid;startedUtc=$p.StartedUtc;access=$a.Access;inherit=$a.Inherit;opens=$a.Opens;closes=$a.Closes;isClosed=$p.IsClosed;view=$view}|ConvertTo-Json -Depth 6`);
 assert.equal(r.pid,71);assert.equal(r.startedUtc,'2026-11-17T00:00:00.0000000Z');assert.equal(r.access,0x101000);assert.equal(r.inherit,false);assert.equal(r.opens,1);assert.equal(r.closes,1);assert.equal(r.isClosed,true);assert.doesNotMatch(r.view,/1193046|handle|api|PRIVATE/iu);
});

test('open permission denial preserves native code without manufacturing a retained pin',()=>{
 const r=run(errorProjection+`$a=[FixtureQueryApi]::new();$a.OpenResult=[IntPtr]::Zero;$errorView=$null;try{$null=[Wb08.P2Recorder.QueryPin]::Acquire($a,71)}catch{$errorView=Error-Projection $_};@{error=$errorView;closes=$a.Closes;times=$a.TimesCalls}|ConvertTo-Json -Depth 6`);
 assert.equal(r.error.nativeErrorCode,5);assert.equal(r.error.safeCode,'P2_QUERY_PIN_OPEN_FAILED');assert.equal(r.closes,0);assert.equal(r.times,0);
});

for(const [mode,code,native] of [['pid','P2_QUERY_PIN_PID_MISMATCH',13],['times','P2_QUERY_PIN_TIMES_FAILED',6],['born','P2_QUERY_PIN_CREATION_INVALID',13],['getter','P2_QUERY_PIN_API_FAILED',13]])test('acquisition '+mode+' failure releases its newly opened pin',()=>{
 const change={pid:'$a.ActualPid=72;',times:'$a.TimesOk=$false;$a.Error=6;',born:'$a.Born=-1;',getter:'$a.ThrowTimes=$true;'}[mode];
 const r=run(errorProjection+`$a=[FixtureQueryApi]::new();${change}$errorView=$null;try{$null=[Wb08.P2Recorder.QueryPin]::Acquire($a,71)}catch{$errorView=Error-Projection $_};@{error=$errorView;closes=$a.Closes}|ConvertTo-Json -Depth 6`);
 assert.equal(r.error.safeCode,code);assert.equal(r.error.nativeErrorCode,native);assert.equal(r.closes,1);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/u);if(mode==='getter'){assert.equal(r.error.causeType,'System.InvalidOperationException');assert.equal(r.error.causeHResult,-2146233079);}
});

test('active exit proof never interprets undefined exit FILETIME as an actual exit',()=>{
 const r=run(`$a=[FixtureQueryApi]::new();$a.Exit=-1;$p=[Wb08.P2Recorder.QueryPin]::Acquire($a,71);$proof=$p.ExitProof();$p.Dispose();@{proof=$proof;times=$a.TimesCalls;waits=$a.WaitCalls;closes=$a.Closes}|ConvertTo-Json -Depth 6`);
 assert.equal(r.proof.Checked,true);assert.equal(r.proof.Exited,false);assert.equal(r.proof.ExitUtc,null);assert.equal(r.proof.Source,'WAIT_FOR_SINGLE_OBJECT_ZERO_TIMEOUT');assert.equal(r.times,1);assert.equal(r.waits,1);assert.equal(r.closes,1);
});

test('actual exit proof comes from the retained handle and validates creation identity',()=>{
 const r=run(`$a=[FixtureQueryApi]::new();$p=[Wb08.P2Recorder.QueryPin]::Acquire($a,71);$a.WaitResult=0;$proof=$p.ExitProof();$p.Dispose();@{proof=$proof;times=$a.TimesCalls;closes=$a.Closes}|ConvertTo-Json -Depth 6`);
 assert.equal(r.proof.Checked,true);assert.equal(r.proof.Exited,true);assert.equal(r.proof.ExitUtc,'2026-11-17T00:00:01.0000000Z');assert.equal(r.proof.Source,'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE');assert.equal(r.times,2);assert.equal(r.closes,1);
});

for(const mode of ['wait-failed','wait-unexpected','creation-drift','exit-before-birth','times-failed'])test('exit '+mode+' is unavailable rather than fabricated completion',()=>{
 const change={'wait-failed':'$a.WaitResult=[uint32]::MaxValue;$a.Error=6;','wait-unexpected':'$a.WaitResult=128;','creation-drift':'$a.WaitResult=0;$a.Born+=10;','exit-before-birth':'$a.WaitResult=0;$a.Exit=$a.Born-1;','times-failed':'$a.WaitResult=0;$a.TimesOk=$false;$a.Error=6;'}[mode];
 const r=run(errorProjection+`$a=[FixtureQueryApi]::new();$p=[Wb08.P2Recorder.QueryPin]::Acquire($a,71);${change}$errorView=$null;try{$null=$p.ExitProof()}catch{$errorView=Error-Projection $_};$p.Dispose();@{error=$errorView;closes=$a.Closes}|ConvertTo-Json -Depth 6`);
 assert.ok(r.error);assert.equal(r.closes,1);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/u);
});

test('a failed close remains owned and uncertain until a later successful normal release',()=>{
 const r=run(errorProjection+`$a=[FixtureQueryApi]::new();$p=[Wb08.P2Recorder.QueryPin]::Acquire($a,71);$a.CloseOk=$false;$a.Error=6;$errorView=$null;try{$p.Dispose()}catch{$errorView=Error-Projection $_};$before=$p.IsClosed;$a.CloseOk=$true;$p.Dispose();$p.Dispose();@{error=$errorView;closedBeforeRetry=$before;closedAfterRetry=$p.IsClosed;closes=$a.Closes}|ConvertTo-Json -Depth 6`);
 assert.equal(r.error.safeCode,'P2_QUERY_PIN_CLOSE_FAILED');assert.equal(r.error.nativeErrorCode,6);assert.equal(r.closedBeforeRetry,false);assert.equal(r.closedAfterRetry,true);assert.equal(r.closes,2);
});

test('failed acquisition cleanup retains a recovery pin instead of dropping ownership',()=>{
 const r=run(errorProjection+`$a=[FixtureQueryApi]::new();$a.ActualPid=72;$a.CloseOk=$false;$a.Error=6;$errorView=$null;$recovery=$null;try{$null=[Wb08.P2Recorder.QueryPin]::Acquire($a,71)}catch{$errorView=Error-Projection $_;$e=$_.Exception;while($null-ne$e.InnerException){$e=$e.InnerException};$recovery=$e.TakeRecoveryPin()};$before=$recovery.IsClosed;$a.CloseOk=$true;$recovery.Dispose();@{error=$errorView;recoveryBefore=$before;recoveryAfter=$recovery.IsClosed;closes=$a.Closes}|ConvertTo-Json -Depth 6`);
 assert.equal(r.error.safeCode,'P2_QUERY_PIN_PID_MISMATCH');assert.equal(r.error.nativeErrorCode,13);assert.equal(r.error.cleanupErrorCode,6);assert.equal(r.recoveryBefore,false);assert.equal(r.recoveryAfter,true);assert.equal(r.closes,2);
});

test('native declarations are limited to the documented read-only handle and clock API surface',()=>{
 assert.ok(fs.existsSync(source),'P2_QUERY_PIN_NOT_IMPLEMENTED');
 const text=fs.readFileSync(source,'utf8');
 const entries=[...text.matchAll(/extern\s+\w+\s+(\w+)\(/gu)].map(x=>x[1]).sort();
 assert.deepEqual(entries,[
  'CloseHandle','CloseHandle','GetProcessId','GetProcessTimes','GetSystemTimePreciseAsFileTime','GetTokenInformation','IsValidSid','LookupAccountSidW',
  'NtQueryInformationProcess','OpenProcess','OpenProcessToken','ProcessIdToSessionId','QueryBasicInformation',
  'QueryFullProcessImageNameW','WaitForSingleObject',
 ]);
 assert.doesNotMatch(text,/TerminateProcess|CreateProcess|AdjustTokenPrivileges|PROCESS_ALL_ACCESS|ProcessStartTrace|GetWinEvent|Sysmon|Security\/4688/u);
 assert.match(text,/internal T WithMetadataHandle/u);
 assert.doesNotMatch(text,/public IntPtr (?:Handle|WithMetadataHandle)\b/u);
 assert.match(text,/WaitForSingleObject\(handle,\s*0\)/u);
});
