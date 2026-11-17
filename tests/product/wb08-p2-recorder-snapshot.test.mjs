import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const source=path.resolve('tools/wb08/p2-recorder/process-snapshot.cs');
const q=s=>"'"+s.replaceAll("'","''")+"'";
const fake=`
public sealed class SnapshotFake : Wb08.P2Recorder.IProcessSnapshotApi {
 public int Error; public int CloseCalls; public int FirstError; public int NextError=18; public bool CloseFails;
 public bool ThrowFirst; public System.IntPtr Handle=new System.IntPtr(41); public uint Flags; public uint Target;
 public Wb08.P2Recorder.ProcessRow[] Rows=new[]{new Wb08.P2Recorder.ProcessRow(0,0,"System Idle Process"),new Wb08.P2Recorder.ProcessRow(90,80,"cmd.exe")};
 private int index; public int LastError {get{return Error;}}
 public System.IntPtr Create(uint flags,uint pid){Flags=flags;Target=pid;Error=5;return Handle;}
 public bool First(System.IntPtr handle,out Wb08.P2Recorder.ProcessRow row){index=0;row=null;if(ThrowFirst)throw new System.UnauthorizedAccessException("PRIVATE_SNAPSHOT_BODY");if(FirstError!=0){Error=FirstError;return false;}row=Rows[0];return true;}
 public bool Next(System.IntPtr handle,out Wb08.P2Recorder.ProcessRow row){row=null;index++;if(index>=Rows.Length){Error=NextError;return false;}row=Rows[index];return true;}
 public bool Close(System.IntPtr handle){CloseCalls++;Error=6;return !CloseFails;}
}`;
function run(body){
 assert.ok(fs.existsSync(source),'P2_RECORDER_PROCESS_SNAPSHOT_NOT_IMPLEMENTED');
 const code=`$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$code=[IO.File]::ReadAllText(${q(source)},[Text.UTF8Encoding]::new($false,$true));Add-Type -TypeDefinition ($code+[Environment]::NewLine+${q(fake)});$fake=[SnapshotFake]::new();${body}`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:20000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);
 return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}
const catchSafe=`catch{$e=$_.Exception;while($e.InnerException){$e=$e.InnerException};@{stage=$e.Stage;code=$e.NativeErrorCode;type=$e.OriginalErrorType;hr=$e.OriginalHResult;cleanup=$e.CleanupVerified;cleanupCode=$e.CleanupNativeErrorCode;retained=$e.HasRetainedSnapshot;safeText=$e.Message;closed=$fake.CloseCalls}|ConvertTo-Json -Depth 5}`;

test('Toolhelp snapshot completes only after the normal no-more-files terminator and closes its handle',()=>{
 const r=run(`$r=[Wb08.P2Recorder.SnapshotReader]::Read($fake);@{complete=$r.Complete;rows=$r.Rows;flags=$fake.Flags;target=$fake.Target;closed=$fake.CloseCalls}|ConvertTo-Json -Depth 5`);
 assert.equal(r.complete,true);assert.deepEqual(r.rows,[{Pid:0,ParentPid:0,Name:'System Idle Process'},{Pid:90,ParentPid:80,Name:'cmd.exe'}]);assert.equal(r.flags,2);assert.equal(r.target,0);assert.equal(r.closed,1);
});

for(const handle of ['Zero','Invalid'])test('Toolhelp rejects '+handle+' snapshot handles before enumeration',()=>{
 const set=handle==='Zero'?'[IntPtr]::Zero':'[IntPtr]::new(-1)';
 const r=run(`$fake.Handle=${set};try{$null=[Wb08.P2Recorder.SnapshotReader]::Read($fake);throw 'FIXTURE_EXPECTED_FAILURE'}${catchSafe}`);
 assert.equal(r.stage,'CREATE');assert.equal(r.code,5);assert.equal(r.closed,0);assert.equal(r.cleanup,true);assert.equal(r.retained,false);assert.equal(r.type,'System.ComponentModel.Win32Exception');
});

for(const code of [5,18])test('Toolhelp First failure '+code+' never becomes a complete empty snapshot',()=>{
 const r=run(`$fake.FirstError=${code};try{$null=[Wb08.P2Recorder.SnapshotReader]::Read($fake);throw 'FIXTURE_EXPECTED_FAILURE'}${catchSafe}`);
 assert.equal(r.stage,'FIRST');assert.equal(r.code,code);assert.equal(r.closed,1);assert.equal(r.cleanup,true);assert.equal(r.retained,false);
});

test('Toolhelp Next access failure preserves native error and cannot look like clean enumeration end',()=>{
 const r=run(`$fake.NextError=5;try{$null=[Wb08.P2Recorder.SnapshotReader]::Read($fake);throw 'FIXTURE_EXPECTED_FAILURE'}${catchSafe}`);
 assert.equal(r.stage,'NEXT');assert.equal(r.code,5);assert.equal(r.closed,1);assert.equal(r.cleanup,true);assert.equal(r.type,'System.ComponentModel.Win32Exception');
});

test('duplicate process identifiers cannot be published as a complete snapshot',()=>{
 const r=run(`$fake.Rows[1]=[Wb08.P2Recorder.ProcessRow]::new(0,0,'cmd.exe');try{$null=[Wb08.P2Recorder.SnapshotReader]::Read($fake);throw 'FIXTURE_EXPECTED_FAILURE'}${catchSafe}`);
 assert.equal(r.stage,'VALIDATE');assert.equal(r.closed,1);assert.equal(r.cleanup,true);
});

test('row limits stop enumeration and close the source instead of allocating unbounded results',()=>{
 const r=run(`try{$null=[Wb08.P2Recorder.SnapshotReader]::Read($fake,1);throw 'FIXTURE_EXPECTED_FAILURE'}${catchSafe}`);
 assert.equal(r.stage,'LIMIT');assert.equal(r.closed,1);assert.equal(r.cleanup,true);
});

test('invalid row metadata cannot become a complete source',()=>{
 const r=run(`$fake.Rows[1]=[Wb08.P2Recorder.ProcessRow]::new(-1,0,'PRIVATE_BAD_ROW');try{$null=[Wb08.P2Recorder.SnapshotReader]::Read($fake);throw 'FIXTURE_EXPECTED_FAILURE'}${catchSafe}`);
 assert.equal(r.stage,'VALIDATE');assert.equal(r.closed,1);assert.doesNotMatch(JSON.stringify(r),/PRIVATE_BAD_ROW/u);
});

test('a source CLR exception retains type and hresult without its raw message',()=>{
 const r=run(`$fake.ThrowFirst=$true;try{$null=[Wb08.P2Recorder.SnapshotReader]::Read($fake);throw 'FIXTURE_EXPECTED_FAILURE'}${catchSafe}`);
 assert.equal(r.stage,'FIRST');assert.equal(r.type,'System.UnauthorizedAccessException');assert.equal(r.hr,-2147024891);assert.equal(r.closed,1);assert.doesNotMatch(JSON.stringify(r),/PRIVATE_SNAPSHOT_BODY/u);
});

test('a Close failure remains uncertain and retains private ownership for a normal retry',()=>{
 const r=run(`$fake.CloseFails=$true;$saved=$null;try{$null=[Wb08.P2Recorder.SnapshotReader]::Read($fake)}catch{$saved=$_.Exception;while($saved.InnerException){$saved=$saved.InnerException}};if($null-eq$saved){throw 'FIXTURE_EXPECTED_FAILURE'};$before=@{stage=$saved.Stage;cleanup=$saved.CleanupVerified;retained=$saved.HasRetainedSnapshot;cleanupCode=$saved.CleanupNativeErrorCode;closed=$fake.CloseCalls};$fake.CloseFails=$false;$retried=$saved.RetryCleanup();$again=$saved.RetryCleanup();@{before=$before;retried=$retried;again=$again;verified=$saved.CleanupVerified;retained=$saved.HasRetainedSnapshot;closed=$fake.CloseCalls;publicHandle=@($saved.GetType().GetProperties()|Where-Object{$_.PropertyType-eq[IntPtr]}).Count}|ConvertTo-Json -Depth 5`);
 assert.equal(r.before.stage,'CLOSE');assert.equal(r.before.cleanup,false);assert.equal(r.before.retained,true);assert.equal(r.before.cleanupCode,6);assert.equal(r.before.closed,1);assert.equal(r.retried,true);assert.equal(r.again,true);assert.equal(r.verified,true);assert.equal(r.retained,false);assert.equal(r.closed,2);assert.equal(r.publicHandle,0);
});

test('a primary enumeration failure is not replaced by a later close failure',()=>{
 const r=run(`$fake.FirstError=5;$fake.CloseFails=$true;try{$null=[Wb08.P2Recorder.SnapshotReader]::Read($fake)}${catchSafe}`);
 assert.equal(r.stage,'FIRST');assert.equal(r.code,5);assert.equal(r.cleanup,false);assert.equal(r.cleanupCode,6);assert.equal(r.retained,true);assert.equal(r.closed,1);
});

test('the native adapter declares only read-only Toolhelp APIs and correct Unicode struct size setup',()=>{
 assert.ok(fs.existsSync(source),'P2_RECORDER_PROCESS_SNAPSHOT_NOT_IMPLEMENTED');
 const text=fs.readFileSync(source,'utf8');
 const imported=[...text.matchAll(/\[DllImport\([\s\S]*?\)\]\s*(?:\[[^\]]+\]\s*)*private static extern \w+ (\w+)\(/gu)].map(m=>m[1]);
 assert.deepEqual(imported.sort(),['CloseHandle','CreateToolhelp32Snapshot','Process32FirstW','Process32NextW'].sort());
 assert.match(text,/CharSet\s*=\s*CharSet\.Unicode/u);assert.match(text,/SizeConst\s*=\s*260/u);assert.match(text,/Marshal\.SizeOf\(typeof\(ProcessEntry\)\)/u);
 assert.doesNotMatch(text,/Start-Process|TerminateProcess|OpenProcess|AdjustTokenPrivileges|RegisterCim|Get-WinEvent|Win32_ProcessStartTrace/u);
});

test('the Unicode PROCESSENTRY32 layout preserves pointer alignment and MAX_PATH capacity',()=>{
 const r=run(`$entry=[Wb08.P2Recorder.NativeProcessSnapshotApi].GetNestedType('ProcessEntry',[Reflection.BindingFlags]::NonPublic);@{pointerBytes=[IntPtr]::Size;bytes=[Runtime.InteropServices.Marshal]::SizeOf([Activator]::CreateInstance($entry));pidOffset=[Runtime.InteropServices.Marshal]::OffsetOf($entry,'th32ProcessID').ToInt64();parentOffset=[Runtime.InteropServices.Marshal]::OffsetOf($entry,'th32ParentProcessID').ToInt64();nameOffset=[Runtime.InteropServices.Marshal]::OffsetOf($entry,'szExeFile').ToInt64()}|ConvertTo-Json`);
 assert.equal(r.pidOffset,8);assert.equal(r.bytes,r.pointerBytes===8?568:556);assert.equal(r.parentOffset,r.pointerBytes===8?32:24);assert.equal(r.nameOffset,r.pointerBytes===8?44:36);
});
