import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const source=path.resolve('tools/wb08/p2-metadata-timing/timing.ps1');
const archivedTools=path.resolve('artifacts/WB-08/p2-metadata-timing-20261118-01/tools');
const provider=path.join(archivedTools,'provider.ps1');
const archivedTiming=path.join(archivedTools,'timing.ps1');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const q=s=>"'"+s.replaceAll("'","''")+"'";
const seed=String.raw`
$state=@{ms=[long]0;query=0;owner=0;window=0;mode='normal';properties=@();sameOwner=$false;sameWindow=$false}
$clock={$state.ms}.GetNewClosure()
$query={param($Id,$Properties)$state.query++;$state.properties=@($Properties);$state.ms+=35;if($state.mode-ceq'query-error'){throw 'PRIVATE_QUERY'};[pscustomobject]@{safe='PRIVATE_RAW'}}.GetNewClosure()
$owner={param($Row)$state.owner++;$state.ms+=40;if($state.mode-ceq'owner-error'){throw 'PRIVATE_OWNER'};[pscustomobject]@{safe='PRIVATE_OWNER_RAW'}}.GetNewClosure()
$window={param($Api,$Id)$state.window++;$state.ms+=30;if($state.mode-ceq'window-error'){throw 'PRIVATE_WINDOW'};[pscustomobject]@{safe='PRIVATE_WINDOW_RAW'}}.GetNewClosure()
$reader={param($Id,$Dependencies,$Projection)$state.ms+=7;$row=& $Dependencies.Query $Id @('fixed');$null=& $Dependencies.Owner $row;$null=& $Dependencies.TimingWindow $Dependencies.WindowApi $Id;$state.ms+=8;$raw=[pscustomobject]@{};foreach($key in @('CommandLine','Title','Value','Handle')){$raw|Add-Member ScriptProperty $key {throw 'PRIVATE_RESULT_GETTER'}};$raw}.GetNewClosure()
`;
function ps(body,script=source){
 assert.ok(fs.existsSync(script),'P2_TIMING_CORE_NOT_IMPLEMENTED');
 const code=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);. ([scriptblock]::Create([IO.File]::ReadAllText(${q(script)},[Text.UTF8Encoding]::new($false,$true))));${seed}${body}`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:20000,maxBuffer:1024*1024});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}
const attempt=`Invoke-P2TimingAttempt -ProcessId 71 -Query $query -Owner $owner -Window $window -Clock $clock -NativeReader $reader`;
const safe=value=>assert.doesNotMatch(JSON.stringify(value),/PRIVATE|commandLine|title|"value"|handle|Exception|message/iu);
test('one native invocation measures three injected segments and residual using integer milliseconds only',()=>{
 const r=ps(`$r=${attempt};@{r=$r;actual=@{query=$state.query;owner=$state.owner;window=$state.window}}|ConvertTo-Json -Depth 8`);
 assert.equal(r.r.schemaVersion,1);assert.equal(r.r.scope,'READ_P2_NATIVE_METADATA_ONLY');assert.equal(r.r.status,'METADATA_TIMEOUT');assert.deepEqual(r.r.timing,{totalMs:120,queryMs:35,ownerMs:40,windowMs:30,otherMs:15});assert.deepEqual(r.r.calls,{nativeReader:1,query:1,owner:1,window:1});assert.deepEqual(r.actual,{query:1,owner:1,window:1});assert.equal(r.r.errorCode,null);safe(r);
});
test('exactly100ms normal return remains OK rather than qualifying for another attempt',()=>{
 const r=ps(`$window={param($Api,$Id)$state.window++;$state.ms+=10}.GetNewClosure();${attempt}|ConvertTo-Json -Depth 8`);
 assert.equal(r.status,'OK');assert.equal(r.timing.totalMs,100);assert.equal(r.timing.otherMs,15);safe(r);
});
test('every source failure remains ERROR even above100ms and later sources are never called',()=>{
 for(const mode of ['query-error','owner-error','window-error']){const r=ps(`$state.mode=${q(mode)};$query={param($Id,$Properties)$state.query++;$state.ms+=135;if($state.mode-ceq'query-error'){throw 'PRIVATE_QUERY'};[pscustomobject]@{safe='PRIVATE_RAW'}}.GetNewClosure();$r=${attempt};@{r=$r;actual=@{query=$state.query;owner=$state.owner;window=$state.window}}|ConvertTo-Json -Depth 8`);assert.equal(r.r.status,'ERROR');assert.ok(r.r.timing.totalMs>100);assert.match(r.r.errorCode,/^P2_TIMING_(QUERY|OWNER|WINDOW)_ERROR$/u);if(mode==='query-error')assert.deepEqual(r.actual,{query:1,owner:0,window:0});if(mode==='owner-error')assert.deepEqual(r.actual,{query:1,owner:1,window:0});safe(r);}
});
test('a repeated source request is rejected before executing the second callback',()=>{
 const r=ps(`$reader={param($Id,$Dependencies,$Projection)$null=& $Dependencies.Query $Id @();$null=& $Dependencies.Query $Id @();$null=& $Dependencies.Owner $null;$null=& $Dependencies.TimingWindow $null $Id};$r=${attempt};@{r=$r;actual=$state.query}|ConvertTo-Json -Depth 8`);
 assert.equal(r.r.status,'ERROR');assert.equal(r.r.errorCode,'P2_TIMING_REPEATED_SOURCE');assert.equal(r.actual,1);assert.equal(r.r.calls.query,1);safe(r);
});
test('noninteger or backward clocks cannot produce eligible timeout results',()=>{
 const invalid=ps(`$clock={[double]1.5};${attempt}|ConvertTo-Json -Depth 8`);assert.equal(invalid.status,'ERROR');assert.equal(invalid.errorCode,'P2_TIMING_CLOCK_INVALID');assert.equal(invalid.calls.nativeReader,0);
 const backward=ps(`$owner={param($Row)$state.owner++;$state.ms=[long]0}.GetNewClosure();${attempt}|ConvertTo-Json -Depth 8`);assert.equal(backward.status,'ERROR');assert.equal(backward.errorCode,'P2_TIMING_CLOCK_INVALID');assert.equal(backward.calls.window,0);safe(invalid);safe(backward);
});
const fakeApi=String.raw`
Add-Type -TypeDefinition 'namespace Wb08.P2Recorder { public interface IWindowMetadataApi { long[] Handles(); int OwnerPid(long h); bool Visible(long h); string ClassName(long h); } public sealed class TimingFakeWindowApi : IWindowMetadataApi { public int Calls; public long[] Handles(){Calls++;throw new System.InvalidOperationException("PRIVATE_NO_REAL_WINDOW_CALL");} public int OwnerPid(long h){Calls++;return 0;} public bool Visible(long h){Calls++;return false;} public string ClassName(long h){Calls++;return "PRIVATE";} } }'
$api=[Wb08.P2Recorder.TimingFakeWindowApi]::new();$born=[DateTime]::Parse('2026-11-18T00:00:00.0000000Z').ToUniversalTime()
$raw=[pscustomobject]@{ProcessId=[uint32]71;ParentProcessId=[uint32]90;CreationDate=$born;SessionId=[uint32]1;ExecutablePath='C:\fixture\cmd.exe';CommandLine='PRIVATE_ARGUMENTS'}
$query={param($Id,$Properties)$state.query++;$state.properties=@($Properties);$state.ms+=35;$raw}.GetNewClosure()
$owner={param($Row)$state.owner++;$state.sameOwner=[object]::ReferenceEquals($Row,$raw);$state.ms+=40;[pscustomobject]@{ReturnValue=[uint32]0;Domain='fixture';User='user'}}.GetNewClosure()
$window={param($WindowApi,$Id)$state.window++;$state.sameWindow=([object]::ReferenceEquals($WindowApi,$api)-and$Id-eq71);$state.ms+=30;[pscustomobject]@{Handle=[long]0;Visible=$false}}.GetNewClosure()
`;
test('default reader reuses the exact pinned native definition with one window-line substitution',()=>{
 const manifestBytes=fs.readFileSync(path.join(archivedTools,'manifest.json'));
 assert.equal(sha(manifestBytes),'53b82370efce1e33508324b4424b2b737fd0cb69a881137c33ed9673ed386956');
 const manifest=JSON.parse(manifestBytes);
 for(const name of ['provider.ps1','recorder.ps1','timing.ps1'])assert.equal(sha(fs.readFileSync(path.join(archivedTools,name))),manifest.files.find(row=>row.name===name).sha256,name);
 const r=ps(fakeApi+`$r=Invoke-P2TimingAttempt -ProcessId 71 -Query $query -Owner $owner -Window $window -Clock $clock -WindowApi $api -ProviderPath ${q(provider)};@{r=$r;properties=$state.properties;ownerSame=$state.sameOwner;windowSame=$state.sameWindow;apiCalls=$api.Calls}|ConvertTo-Json -Depth 8`,archivedTiming);
 assert.equal(r.r.status,'METADATA_TIMEOUT');assert.deepEqual(r.r.timing,{totalMs:105,queryMs:35,ownerMs:40,windowMs:30,otherMs:0});assert.deepEqual(r.properties,['ProcessId','ParentProcessId','CreationDate','SessionId','ExecutablePath','CommandLine']);assert.equal(r.ownerSame,true);assert.equal(r.windowSame,true);assert.equal(r.apiCalls,0);safe(r.r);
});
test('a zero-row query retains native cardinality rejection with no owner or window call',()=>{
 const r=ps(fakeApi+`$query={param($Id,$Properties)$state.query++;$state.ms+=125;return @()}.GetNewClosure();Invoke-P2TimingAttempt -ProcessId 71 -Query $query -Owner $owner -Window $window -Clock $clock -WindowApi $api -ProviderPath ${q(provider)}|ConvertTo-Json -Depth 8`,archivedTiming);
 assert.equal(r.status,'ERROR');assert.equal(r.errorCode,'P2_PROVIDER_METADATA_UNAVAILABLE');assert.deepEqual(r.calls,{nativeReader:1,query:1,owner:0,window:0});assert.equal(r.timing.totalMs,125);safe(r);
});
test('current timing core can instrument the active reader using its validated window API',()=>{
 const activeProvider=path.resolve('tools/wb08/p2-recorder/provider.ps1');
 const r=ps(fakeApi+`$r=Invoke-P2TimingAttempt -ProcessId 71 -Query $query -Owner $owner -Window $window -Clock $clock -WindowApi $api -ProviderPath ${q(activeProvider)};@{r=$r;ownerSame=$state.sameOwner;windowSame=$state.sameWindow;apiCalls=$api.Calls}|ConvertTo-Json -Depth 8`);
 assert.equal(r.r.status,'METADATA_TIMEOUT');assert.deepEqual(r.r.timing,{totalMs:105,queryMs:35,ownerMs:40,windowMs:30,otherMs:0});assert.equal(r.ownerSame,true);assert.equal(r.windowSame,true);assert.equal(r.apiCalls,0);safe(r.r);
});
test('normal return missing a stage is an error and the core never retries a native reader',()=>{
 const r=ps(`$reader={param($Id,$Dependencies,$Projection)$null=& $Dependencies.Query $Id @();$null=& $Dependencies.Owner $null};${attempt}|ConvertTo-Json -Depth 8`);
 assert.equal(r.status,'ERROR');assert.equal(r.errorCode,'P2_TIMING_CALL_COUNTS');assert.equal(r.calls.nativeReader,1);assert.equal(r.calls.window,0);safe(r);
});
