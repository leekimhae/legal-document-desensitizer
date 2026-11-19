import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fake,legacyCimSetup} from './fixtures/wb08-p2-native-warmup.mjs';

const directory=path.resolve('tools/wb08/p2-recorder');
const q=s=>"'"+s.replaceAll("'","''")+"'";
const setup=String.raw`
Import-Module CimCmdlets -ErrorAction Stop
$global:PSModuleAutoLoadingPreference='None'
function global:Start-Process {throw 'FORBIDDEN_REAL_START'}
function global:Get-Process {throw 'FORBIDDEN_REAL_PROCESS'}
function global:New-CimSession {
 [CmdletBinding()]param()
 [P2WarmupDefaultControl]::SessionCreated++;[P2WarmupDefaultControl]::Events.Enqueue('SESSION_OPEN')
 $global:P2WarmupCimSession=[object]::new();$global:P2WarmupCimSession
}
function global:Remove-CimSession {
 [CmdletBinding()]param($CimSession)
 if($null-eq$CimSession-or![object]::ReferenceEquals($CimSession,$global:P2WarmupCimSession)){throw 'FORBIDDEN_SESSION_CLOSE'}
 [P2WarmupDefaultControl]::SessionRemoved++;[P2WarmupDefaultControl]::Events.Enqueue('SESSION_CLOSE');$global:P2WarmupCimSession=$null
}
function global:Get-CimInstance {
 [CmdletBinding()]param($InputObject,$CimSession)
 if($null-eq$CimSession-or![object]::ReferenceEquals($CimSession,$global:P2WarmupCimSession)){throw 'FORBIDDEN_QUERY_SESSION'}
 $properties=@($InputObject.CimInstanceProperties)
 if($InputObject.CimSystemProperties.ClassName-cne'Win32_Process'-or$properties.Count-ne1-or$properties[0].Name-cne'Handle'-or$properties[0].Value-isnot[string]-or!($properties[0].Flags-band[Microsoft.Management.Infrastructure.CimFlags]::Key)){throw 'FORBIDDEN_QUERY_FORM'}
 $requested=[int]$properties[0].Value;if($requested-ne$PID-or$requested-ne[P2WarmupDefaultControl]::SelfPid){throw 'FORBIDDEN_QUERY_PID'}
 [P2WarmupDefaultControl]::QueryCalls++;[P2WarmupDefaultControl]::LastQueryPid=$requested;[P2WarmupDefaultControl]::Events.Enqueue('QUERY')
 [pscustomobject]@{ProcessId=[uint32]$requested;ParentProcessId=[uint32]1;CreationDate=[P2WarmupDefaultControl]::Born;SessionId=[uint32]1;ExecutablePath='C:\fixture\powershell.exe';CommandLine='PRIVATE_WARMUP_COMMAND'}
}
function global:Invoke-CimMethod {
 [CmdletBinding()]param($InputObject,[string]$MethodName,$CimSession)
 if($null-eq$CimSession-or![object]::ReferenceEquals($CimSession,$global:P2WarmupCimSession)-or$MethodName-cne'GetOwner'-or$InputObject.ProcessId-ne$PID){throw 'FORBIDDEN_OWNER_TARGET'}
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
 const code=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);Add-Type -TypeDefinition ([Console]::In.ReadToEnd()) -Language CSharp;[P2WarmupDefaultControl]::SelfPid=[int]$PID;$source=[IO.File]::ReadAllText(${q(path.join(temporary,'runner.ps1'))},[Text.UTF8Encoding]::new($false,$true));$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput($source,[ref]$t,[ref]$e);if($e.Count){throw 'DEFAULT_FIXTURE_PARSE'};foreach($f in $a.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true)){. ([scriptblock]::Create($f.Extent.Text))};$config=@{install='C:\\fixture';account='fixture\\user';session=[int]1;pollMs=20;maxGapMs=100;maxCallMs=100;maxCaptureMs=1500;maxFrames=50;maxPins=32;maxRecords=200};$runner=Start-P2RecorderRunner -Config $config -SetupScript ${q(revision?legacyCimSetup:setup)} -ModuleRoot ${q(temporary)};$ready=$null;$stop=$null;try{$ready=Get-P2RecorderRunnerReport $runner}finally{$stop=Stop-P2RecorderRunner $runner};@{ready=$ready;stop=$stop;selfPid=[int]$PID;queryPid=[P2WarmupDefaultControl]::LastQueryPid;probePid=[P2WarmupDefaultControl]::LastProbePid;query=[P2WarmupDefaultControl]::QueryCalls;owner=[P2WarmupDefaultControl]::OwnerCalls;window=[P2WarmupDefaultControl]::WindowCalls;queryConstructed=[P2WarmupDefaultControl]::QueryConstructed;snapshotConstructed=[P2WarmupDefaultControl]::SnapshotConstructed;windowConstructed=[P2WarmupDefaultControl]::WindowConstructed;sessionCreated=[P2WarmupDefaultControl]::SessionCreated;sessionRemoved=[P2WarmupDefaultControl]::SessionRemoved;opened=[P2WarmupDefaultControl]::Opened;closed=[P2WarmupDefaultControl]::Closed;times=[P2WarmupDefaultControl]::TimesCalls;queryRemaining=[P2WarmupDefaultControl]::QueryRemaining;snapCreated=[P2WarmupDefaultControl]::SnapshotCreated;snapClosed=[P2WarmupDefaultControl]::SnapshotClosed;snapRemaining=[P2WarmupDefaultControl]::SnapshotRemaining;doubleClose=[P2WarmupDefaultControl]::DuplicateClose;events=@([P2WarmupDefaultControl]::Events.ToArray())}|ConvertTo-Json -Depth 20`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{input:compilation,encoding:'utf8',windowsHide:true,timeout:20000});assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);const result=JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
 assert.equal(result.ready.status,'READY',JSON.stringify(result.ready));assert.equal(result.stop.cleanup.verified,true);assert.equal(result.stop.productStarts,0);assert.equal(result.stop.uiaSamples,0);assert.deepEqual(result.stop.failure,null);assert.equal(result.snapCreated,result.snapClosed);assert.equal(result.queryRemaining,0);assert.equal(result.snapRemaining,0);assert.equal(result.doubleClose,0);
 if(revision)assert.deepEqual([result.query,result.owner,result.window],[0,0,0],'the reviewed old default factory never invokes metadata warmup');
 assert.deepEqual([result.query,result.owner,result.window],[1,1,1]);assert.equal(result.queryPid,result.selfPid);assert.equal(result.probePid,result.selfPid);assert.deepEqual(result.events.slice(0,8),['SESSION_OPEN','QUERY','OWNER','WINDOW','PROBE_OPEN','PROBE_CLOSE','SNAPSHOT','SNAPSHOT']);assert.equal(result.events.at(-1),'SESSION_CLOSE');assert.deepEqual([result.sessionCreated,result.sessionRemoved],[1,1]);assert.equal(result.queryConstructed,1);assert.equal(result.snapshotConstructed,1);assert.equal(result.windowConstructed,1);assert.equal(result.opened,1);assert.equal(result.closed,1);assert.equal(result.times,1);assert.ok(result.snapCreated>=2);assert.doesNotMatch(JSON.stringify(result),/PRIVATE_|FORBIDDEN_|commandLine|nativeHandle/iu);
});
