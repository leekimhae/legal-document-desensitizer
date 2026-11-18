import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const source=path.resolve('tools/wb08/p2-recorder/recorder.ps1');
const q=s=>"'"+s.replaceAll("'","''")+"'";
function ps(body){
 assert.ok(fs.existsSync(source),'P2_RECORDER_REFERENCE_NOT_IMPLEMENTED');
 const code=`$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$tokens=$null;$errors=$null;$text=[IO.File]::ReadAllText(${q(source)},[Text.UTF8Encoding]::new($false,$true));$ast=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$tokens,[ref]$errors);if($errors.Count){throw 'RECORDER_FIXTURE_PARSE'};foreach($f in @($ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true))){. ([scriptblock]::Create($f.Extent.Text))};${body}`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);
 return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}
const seed=`
$script:t0=[DateTime]::Parse('2026-11-17T00:00:00.0000000Z').ToUniversalTime();$script:ms=[long]0;$script:mode='good';$script:calls=@();$script:privateReads=0;$script:frames=@();$script:frameIndex=0;$script:released=@()
function Born([int]$ms){$script:t0.AddMilliseconds($ms).ToString('o')}
function Safe-Node([int]$id,[int]$parent,[string]$role,[int]$born){
 $exe=if($role-ceq'CMD'){'C:\\Windows\\System32\\cmd.exe'}else{'C:\\fixture\\runtime\\electron\\electron.exe'}
 $kind=@{CMD='START_PORTABLE';BOOTSTRAP='PORTABLE_START';GUI='INSTALL_ROOT'}[$role]
 $n=[pscustomobject]@{mainPid=$id;startedUtc=(Born $born);parentPid=$parent;account='fixture\\user';session=1;exe=$exe;role=$role;argumentKind=$kind;handle=[long]$(if($role-ceq'GUI'){123}else{0});visible=($role-ceq'GUI')}
 foreach($key in @('CommandLine','Value','appName')){$n|Add-Member ScriptProperty $key {$script:privateReads++;throw 'PRIVATE_NODE_PAYLOAD'}};$n
}
function Row([int]$id,[int]$parent,[string]$name='electron.exe'){[pscustomobject]@{pid=$id;parentPid=$parent;name=$name}}
function Frame($rows){[pscustomobject]@{complete=$true;rows=@($rows);error=$null;errors=@()}}
$script:cmd=Safe-Node 90 80 CMD 0;$script:boot=Safe-Node 71 90 BOOTSTRAP 10;$script:gui=Safe-Node 72 71 GUI 20;$script:nodes=@{'90'=$script:cmd;'71'=$script:boot;'72'=$script:gui}
$script:system=Row 4 0 System
$config=@{install='C:\\fixture';account='fixture\\user';session=1;pollMs=20;maxGapMs=100;maxCallMs=100;maxCaptureMs=1500;maxFrames=50;maxPins=32;maxRecords=200}
function New-FixturePin([int]$id){$n=$script:nodes[[string]$id];$p=[pscustomobject]@{Pid=$id;StartedUtc=$n.startedUtc;ImagePath=$n.exe};foreach($key in @('Handle','CommandLine','Value')){$p|Add-Member ScriptProperty $key {$script:privateReads++;throw 'PRIVATE_PIN_PAYLOAD'}};$p}
$provider=@{
 Clock={$script:ms};UtcNow={$script:t0.AddMilliseconds($script:ms)}
 Probe={$script:calls+=@('probe');if($script:mode-ceq'probe-denied'){throw [UnauthorizedAccessException]::new('PRIVATE_PROBE_DENIED')};[pscustomobject]@{complete=$true;queryHandles=$true;readOnly=$true;error=$null;errors=@()}}
 Snapshot={
  $script:calls+=@('snapshot');if($script:mode-ceq'snapshot-denied'){throw [UnauthorizedAccessException]::new('PRIVATE_SNAPSHOT_DENIED')};if($script:mode-ceq'slow-snapshot'){$script:ms+=101};if($script:mode-ceq'completed-frame-gap'){$script:ms+=20};if($script:mode-ceq'backward'){$script:ms=-1}
  if($script:frameIndex-lt$script:frames.Count){$f=$script:frames[$script:frameIndex];$script:frameIndex++;return ,$f};Frame @($script:system)
 }
 Pin={param($row)$script:calls+=@('pin:'+$row.pid);if($script:mode-ceq'pin-denied'){throw [UnauthorizedAccessException]::new('PRIVATE_PIN_DENIED')};$p=New-FixturePin $row.pid;if($script:mode-ceq'pin-reused'){$p.StartedUtc=Born 99};if($script:mode-ceq'slow-pin'){$script:ms+=101};$p}
 Metadata={param($pin,$row)$script:calls+=@('meta:'+$row.pid);if($script:mode-ceq'slow-metadata'){$script:ms+=101};$n=$script:nodes[[string]$row.pid];if($script:mode-ceq'getter-denied'){$n.PSObject.Properties.Remove('account');$n|Add-Member ScriptProperty account {throw [UnauthorizedAccessException]::new('PRIVATE_METADATA_DENIED')}};$n}
 Exit={param($pin)$script:calls+=@('exit:'+$pin.Pid);$exited=$pin.Pid-in@(90,71);[pscustomobject]@{checked=$true;exited=$exited;exitUtc=$(if($exited){Born 30}else{$null});checkedUtc=(Born $script:ms)}}
 Release={param($pin)$script:calls+=@('release:'+$pin.Pid);$script:released+=@($pin.Pid);if($script:mode-ceq'slow-release'){$script:ms+=101};if($script:mode-ceq'release-failure'-and$pin.Pid-eq71){throw [InvalidOperationException]::new('PRIVATE_CLOSE_FAILURE')};$true}
 Remaining={
  $script:calls+=@('remaining');if($script:mode-ceq'slow-remaining'){$script:ms+=101};if($script:mode-ceq'remaining-failure'){throw [UnauthorizedAccessException]::new('PRIVATE_REMAINING_DENIED')};if($script:mode-ceq'remaining-null'){return $null};$remainingErrors=@();if($script:mode-ceq'remaining-null-errors'){$remainingErrors=$null};[pscustomobject]@{complete=$true;remaining=@();error=$null;errors=$remainingErrors}
 }
}
function Arm{$script:state=New-P2RecorderState $config;Initialize-P2Recorder $script:state $provider}
function Launch([switch]$AllowBlockedSetup){
 Arm;$script:permit=Request-P2RecorderPermit $script:state $provider ((Get-P2RecorderReport $script:state).generation)
 $script:launcherPin=New-FixturePin 90;Set-P2RecorderLauncher $script:state $script:permit $script:cmd $script:launcherPin
 if(!$AllowBlockedSetup-and(Get-P2RecorderReport $script:state).status-cne'CAPTURING'){throw 'FIXTURE_VALID_LAUNCH_REQUIRED'}
}
function Good-Tick{$script:frames=@((Frame @($script:system,(Row 71 90),(Row 72 71))));$script:ms=40;Invoke-P2RecorderTick $script:state $provider}
function Out-Report{Get-P2RecorderReport $script:state|ConvertTo-Json -Depth 16}
`;
const run=body=>ps(seed+body);
function blocked(r){assert.equal(r.status,'BLOCKED');assert.ok(typeof r.failure?.code==='string'&&r.failure.code.length);assert.equal(r.guiCandidate,null);}
function privateSafe(r){assert.doesNotMatch(JSON.stringify(r),/PRIVATE_|"(?:CommandLine|Value|appName|nativeHandle|queryHandle)"/iu);}

test('two complete no-candidate baselines arm the observer without claiming live process-birth proof',()=>{
 const r=run(`Arm;@{report=(Get-P2RecorderReport $script:state);calls=$script:calls}|ConvertTo-Json -Depth 16`);
 assert.equal(r.report.status,'READY');assert.equal(r.calls.filter(x=>x==='snapshot').length,2);assert.equal(r.report.cleanup.verified,false);
 assert.equal(r.report.fullBirthProof,'UNKNOWN');assert.equal(r.report.nextStageAllowed,false);assert.equal(r.report.p1DecisionChanged,false);privateSafe(r.report);
});

const timedBaselineRow=`
function Timed-Row([int]$auditMs){
 $row=[pscustomobject]@{parentPid=[int]0;name='System';auditMs=$auditMs}
 $row|Add-Member ScriptProperty pid {$script:ms+=$this.auditMs;[int]4}
 $row
}
`;

for(const [label,rowMs,idleMs,snapshotMs,expectedError,snapshots] of [
 ['measured 113ms entry and completed frame',74,39,7,null,2],
 ['adjusted entry at 100ms',74,100,0,null,2],
 ['adjusted entry at 101ms',74,101,0,'P2_RECORDER_POLL_LAGGED',1],
 ['adjusted completion at 100ms',74,90,10,null,2],
 ['adjusted completion at 101ms',74,90,11,'P2_RECORDER_POLL_LAGGED',2],
 ['row exclusion capped at 74ms',75,100,0,'P2_RECORDER_POLL_LAGGED',1],
 ['snapshot call still capped at 100ms',74,0,101,'P2_RECORDER_CALL_LAGGED',2],
])test('baseline gap guard: '+label,()=>{
 const r=run(timedBaselineRow+`
 $script:ms=397;$script:frames=@((Frame @((Timed-Row ${rowMs}))));$script:state=New-P2RecorderState $config
 Read-P2RecorderFrame $script:state $provider -Baseline
 $script:ms+=${idleMs};$entry=$script:ms
 $provider.Snapshot={$script:calls+=@('snapshot');$script:ms+=${snapshotMs};Frame @($script:system)}
 $failure=$null;try{Read-P2RecorderFrame $script:state $provider -Baseline}catch{$failure=$_.Exception.Message}
 @{failure=$failure;times=@($script:state.records|ForEach-Object atMs);entry=$entry;snapshots=$script:calls.Count}|ConvertTo-Json
 `);
 assert.equal(r.failure,expectedError);assert.equal(r.snapshots,snapshots);
 assert.deepEqual(r.times,expectedError===null?[397,r.entry+snapshotMs]:[397]);
});

test('baseline audit clock reversal blocks readiness before a second snapshot',()=>{
 const r=run(timedBaselineRow+`$script:ms=397;$script:frames=@((Frame @((Timed-Row -1))));Arm;@{report=(Get-P2RecorderReport $script:state);calls=$script:calls}|ConvertTo-Json -Depth 16`);
 blocked(r.report);assert.equal(r.report.failure.code,'READINESS_UNPROVEN');assert.equal(r.report.failure.stage,'SNAPSHOT');
 assert.equal(r.calls.filter(x=>x==='snapshot').length,1);
});

test('the latest baseline replaces the previous row allowance before a third frame',()=>{
 const r=run(timedBaselineRow+`
 $script:frames=@((Frame @((Timed-Row 74))));Arm
 $initial=Get-P2RecorderReport $script:state
 $script:ms+=101
 $failure=$null;try{Read-P2RecorderFrame $script:state $provider -Baseline}catch{$failure=$_.Exception.Message}
 @{failure=$failure;initial=$initial;snapshots=@($script:calls|Where-Object {$_-ceq'snapshot'}).Count}|ConvertTo-Json -Depth 16
 `);
 assert.equal(r.initial.status,'READY');assert.equal(r.failure,'P2_RECORDER_POLL_LAGGED');assert.equal(r.snapshots,2);
});

test('active capture still charges raw gap from the preceding baseline',()=>{
 const r=run(timedBaselineRow+`
 $script:frames=@((Frame @($script:system)),(Frame @((Timed-Row 74))));Launch
 $script:ms+=27;Invoke-P2RecorderTick $script:state $provider
 @{report=(Get-P2RecorderReport $script:state);calls=$script:calls}|ConvertTo-Json -Depth 16
 `);
 blocked(r.report);assert.equal(r.report.failure.code,'CAPTURE_UNPROVEN');
 assert.equal(r.calls.filter(x=>x==='snapshot').length,2);
});

test('unadjusted capture deadline blocks at exactly 1500ms with a timely previous frame',()=>{
 const r=run(`
 Launch
 for($at=80;$at-lt1500;$at+=80){$script:ms=$at;Invoke-P2RecorderTick $script:state $provider}
 $before=Get-P2RecorderReport $script:state
 $script:ms=1500;Invoke-P2RecorderTick $script:state $provider
 @{before=$before;after=(Get-P2RecorderReport $script:state);snapshots=@($script:calls|Where-Object {$_-ceq'snapshot'}).Count}|ConvertTo-Json -Depth 16
 `);
 assert.equal(r.before.status,'CAPTURING');blocked(r.after);assert.equal(r.after.failure.code,'CAPTURE_UNPROVEN');
 assert.equal(r.before.frameCount,20);assert.equal(r.after.frameCount,20);assert.equal(r.snapshots,20);
});

for(const mode of ['before-ready','wrong-generation','reused'])test('a '+mode+' permit cannot authorize another recording start',()=>{
 const r=run(`$script:state=New-P2RecorderState $config;if(${q(mode)}-cne'before-ready'){Initialize-P2Recorder $script:state $provider};try{$g=(Get-P2RecorderReport $script:state).generation;if(${q(mode)}-ceq'wrong-generation'){$g='foreign-generation'};$null=Request-P2RecorderPermit $script:state $provider $g;if(${q(mode)}-ceq'reused'){$null=Request-P2RecorderPermit $script:state $provider $g}}catch{};Out-Report`);
 blocked(r);
});

test('ordinary query-handle capability refusal blocks before a baseline or launch permit',()=>{
 const r=run(`$script:mode='probe-denied';Arm;@{report=(Get-P2RecorderReport $script:state);calls=$script:calls}|ConvertTo-Json -Depth 16`);
 blocked(r.report);assert.equal(r.calls.filter(x=>x==='snapshot').length,0);assert.equal(r.report.failure.errorType,'System.UnauthorizedAccessException');assert.equal(r.report.failure.hresult,-2147024891);
});

for(const mode of ['null','incomplete','null-rows','empty-full-snapshot','null-errors','denied'])test('baseline '+mode+' cannot masquerade as a complete empty candidate set',()=>{
 const mutate={null:`$f=$null`,incomplete:`$f=Frame @($script:system);$f.complete=$false`,'null-rows':`$f=Frame @($script:system);$f.rows=$null`,'empty-full-snapshot':`$f=Frame @()`,'null-errors':`$f=Frame @($script:system);$f.errors=$null`,denied:`$f=Frame @($script:system);$script:mode='snapshot-denied'`}[mode];
 const r=run(`${mutate};$script:frames=@($f);Arm;Out-Report`);blocked(r);
});

test('all cheap candidate rows are pinned before any metadata and retained parents can already have exited',()=>{
 const r=run(`Launch;Good-Tick;@{report=(Get-P2RecorderReport $script:state);calls=$script:calls;privateReads=$script:privateReads}|ConvertTo-Json -Depth 16`);
 assert.equal(r.report.status,'CAPTURED',JSON.stringify(r.report.failure));assert.equal(r.report.guiCandidate.mainPid,72);assert.equal(r.report.guiCandidate.handle,123);
 const pins=r.calls.map((x,i)=>x.startsWith('pin:')?i:-1).filter(i=>i>=0),metas=r.calls.map((x,i)=>x.startsWith('meta:')?i:-1).filter(i=>i>=0);
 assert.equal(pins.length,2);assert.ok(Math.max(...pins)<Math.min(...metas));assert.equal(r.calls.some(x=>x.startsWith('release:')),false);
 assert.equal(r.report.nodes.find(n=>n.mainPid===71).exitUtc,'2026-11-17T00:00:00.0300000Z');assert.equal(r.privateReads,0);privateSafe(r.report);
});

test('a bootstrap missed wholly between snapshots stays an unobserved parent rather than inferred from GUI parent PID',()=>{
 const r=run(`Launch;$script:frames=@((Frame @($script:system,(Row 72 71))));$script:ms=40;Invoke-P2RecorderTick $script:state $provider;Out-Report`);
 blocked(r);assert.equal(r.failure.code,'PARENT_UNOBSERVED');assert.equal(r.fullBirthProof,'UNKNOWN');
});

for(const mode of ['wrong-parent','child-before-parent','child-after-exit','pid-reuse','foreign-account','foreign-session','foreign-exe'])test('capture rejects '+mode+' without fixing a GUI candidate',()=>{
 const change={'wrong-parent':`$script:gui.parentPid=90`,'child-before-parent':`$script:gui.startedUtc=Born 5`,'child-after-exit':`$script:gui.startedUtc=Born 35`,'pid-reuse':`$script:mode='pin-reused'`,'foreign-account':`$script:gui.account='foreign\\user'`,'foreign-session':`$script:gui.session=2`,'foreign-exe':`$script:gui.exe='C:\\foreign\\electron.exe'`}[mode];
 blocked(run(`Launch;${change};Good-Tick;Out-Report`));
});

test('two GUI candidates remain ambiguous even if only one has a window',()=>{
 const r=run(`Launch;$other=Safe-Node 73 71 GUI 21;$other.handle=[long]0;$other.visible=$false;$script:nodes['73']=$other;$script:frames=@((Frame @($script:system,(Row 71 90),(Row 72 71),(Row 73 71))));$script:ms=40;Invoke-P2RecorderTick $script:state $provider;Out-Report`);blocked(r);
});

for(const mode of ['pin-denied','getter-denied'])test(mode+' retains the original CLR failure and blocks ownership',()=>{
 const r=run(`Launch;$script:mode=${q(mode)};Good-Tick;@{report=(Get-P2RecorderReport $script:state);calls=$script:calls}|ConvertTo-Json -Depth 16`);
 blocked(r.report);assert.equal(r.report.failure.errorType,'System.UnauthorizedAccessException');assert.equal(r.report.failure.hresult,-2147024891);privateSafe(r.report);
 if(mode==='pin-denied')assert.equal(r.calls.filter(x=>x.startsWith('meta:')).length,0);
});

for(const mode of ['slow-snapshot','slow-metadata','backward'])test(mode+' ends capture with no late success',()=>{
 const r=run(`Launch;$script:mode=${q(mode)};Good-Tick;Out-Report`);blocked(r);
});

for(const mode of ['gap','deadline','frames','pins','records'])test('the '+mode+' bound cannot be exceeded to obtain a candidate',()=>{
 const change={gap:`$script:ms=101`,deadline:`$script:ms=1501`,frames:`$config.maxFrames=2`,pins:`$config.maxPins=1`,records:`$config.maxRecords=1`}[mode];
 const r=run(`${mode==='frames'||mode==='pins'||mode==='records'?change+';':''}Launch${mode==='records'?' -AllowBlockedSetup':''};$script:frames=@((Frame @($script:system,(Row 71 90),(Row 72 71))));$script:ms=40;${mode==='gap'||mode==='deadline'?change+';':''}try{Invoke-P2RecorderTick $script:state $provider}catch{};Out-Report`);blocked(r);
});

test('a late successful pin remains owned and is released even though capture is already blocked by its elapsed time',()=>{
 const r=run(`Launch;$script:mode='slow-pin';Good-Tick;$first=Get-P2RecorderReport $script:state;Stop-P2Recorder $script:state $provider;@{first=$first;final=(Get-P2RecorderReport $script:state);released=$script:released;calls=$script:calls}|ConvertTo-Json -Depth 16`);
 blocked(r.first);assert.equal(r.released.filter(id=>id===71).length,1);assert.equal(r.released.filter(id=>id===90).length,1);
 assert.equal(r.calls.filter(x=>x.startsWith('meta:')).length,0);assert.equal(r.final.cleanup.verified,true);assert.deepEqual(r.final.cleanup.remaining,[]);
});

test('a stopped observer cannot issue a recording permit from a stale READY status',()=>{
 const r=run(`Arm;Stop-P2Recorder $script:state $provider;$callsBefore=@($script:calls);$permit=Request-P2RecorderPermit $script:state $provider ((Get-P2RecorderReport $script:state).generation);@{report=(Get-P2RecorderReport $script:state);permit=$permit;callsBefore=$callsBefore;callsAfter=$script:calls}|ConvertTo-Json -Depth 16`);
 blocked(r.report);assert.equal(r.permit,null);assert.deepEqual(r.callsAfter,r.callsBefore);
});

test('a stopped capture never queries sources or obtains new pins after its verified cleanup',()=>{
 const r=run(`Launch;Stop-P2Recorder $script:state $provider;$callsBefore=@($script:calls);$closed=Get-P2RecorderReport $script:state;Good-Tick;@{report=(Get-P2RecorderReport $script:state);closed=$closed;callsBefore=$callsBefore;callsAfter=$script:calls;released=$script:released}|ConvertTo-Json -Depth 16`);
 assert.deepEqual(r.callsAfter,r.callsBefore);assert.notEqual(r.report.status,'CAPTURED');assert.deepEqual(r.report.cleanup,r.closed.cleanup);assert.deepEqual(r.released,[90]);
});

for(const field of ['role','account','session','argumentKind'])test('an object in '+field+' is type-rejected before its text or nested payload can be used',()=>{
 const r=run(`Launch;$script:stringReads=0;$script:objectText=${q({role:'GUI',account:String.raw`fixture\user`,session:'1',argumentKind:'INSTALL_ROOT'}[field])};$obj=[pscustomobject]@{safe='SAFE'};$obj|Add-Member ScriptMethod ToString {$script:stringReads++;$script:objectText} -Force;foreach($key in @('CommandLine','Value')){$obj|Add-Member ScriptProperty $key {$script:privateReads++;throw 'PRIVATE_NESTED_PAYLOAD'}};$script:gui.${field}=$obj;Good-Tick;@{report=(Get-P2RecorderReport $script:state);privateReads=$script:privateReads;stringReads=$script:stringReads}|ConvertTo-Json -Depth 16`);
 blocked(r.report);assert.equal(r.privateReads,0);assert.equal(r.stringReads,0);privateSafe(r.report);
});

test('a known retained bootstrap cannot silently change its parent PID in a later complete snapshot',()=>{
 const r=run(`Launch;$provider.Exit={param($pin)[pscustomobject]@{checked=$true;exited=$false;exitUtc=$null;checkedUtc=(Born $script:ms)}};$script:frames=@((Frame @($script:system,(Row 71 90))));$script:ms=40;Invoke-P2RecorderTick $script:state $provider;if((Get-P2RecorderReport $script:state).status-cne'CAPTURING'){throw 'FIXTURE_PENDING_BOOTSTRAP_REQUIRED'};$script:frames=@((Frame @($script:system,(Row 71 999),(Row 72 71))));$script:frameIndex=0;$script:ms=60;Invoke-P2RecorderTick $script:state $provider;Out-Report`);
 blocked(r);
});

test('the completed frame interval includes snapshot time even when each call fits its individual bound',()=>{
 const r=run(`Launch;$script:frames=@((Frame @($script:system,(Row 71 90),(Row 72 71))));$script:mode='completed-frame-gap';$script:ms=90;Invoke-P2RecorderTick $script:state $provider;Out-Report`);
 blocked(r);
});

test('a pending GUI receives fresh same-identity metadata before a later visible HWND is recorded',()=>{
 const r=run(`Launch;$script:gui.handle=[long]0;$script:gui.visible=$false;Good-Tick;if((Get-P2RecorderReport $script:state).status-cne'CAPTURING'){throw 'FIXTURE_PENDING_GUI_REQUIRED'};$script:gui.handle=[long]123;$script:gui.visible=$true;$script:frames=@((Frame @($script:system,(Row 72 71))));$script:frameIndex=0;$script:ms=60;Invoke-P2RecorderTick $script:state $provider;@{report=(Get-P2RecorderReport $script:state);calls=$script:calls}|ConvertTo-Json -Depth 16`);
 assert.equal(r.report.status,'CAPTURED',JSON.stringify(r.report.failure));assert.equal(r.report.guiCandidate.handle,123);assert.equal(r.calls.filter(x=>x==='meta:72').length,2);privateSafe(r.report);
});

test('fresh GUI metadata with a changed identity is rejected while its original query pin is retained',()=>{
 const r=run(`Launch;$script:gui.handle=[long]0;$script:gui.visible=$false;Good-Tick;if((Get-P2RecorderReport $script:state).status-cne'CAPTURING'){throw 'FIXTURE_PENDING_GUI_REQUIRED'};$script:gui.handle=[long]123;$script:gui.visible=$true;$script:gui.account='foreign\\user';$script:frames=@((Frame @($script:system,(Row 72 71))));$script:frameIndex=0;$script:ms=60;Invoke-P2RecorderTick $script:state $provider;Out-Report`);
 blocked(r);
});

test('a future exit-check timestamp is not accepted as present retained-handle evidence',()=>{
 const r=run(`Launch;$provider.Exit={param($pin)$exited=$pin.Pid-in@(90,71);[pscustomobject]@{checked=$true;exited=$exited;exitUtc=$(if($exited){Born 30}else{$null});checkedUtc=(Born ($script:ms+1000))}};Good-Tick;Out-Report`);
 blocked(r);
});

for(const mode of ['slow-release','slow-remaining'])test(mode+' invalidates cleanup but still attempts every owned release and the final check',()=>{
 const r=run(`Launch;Good-Tick;if((Get-P2RecorderReport $script:state).status-cne'CAPTURED'){throw 'FIXTURE_COMPLETE_CAPTURE_REQUIRED'};$script:mode=${q(mode)};Stop-P2Recorder $script:state $provider;@{report=(Get-P2RecorderReport $script:state);released=$script:released;calls=$script:calls}|ConvertTo-Json -Depth 16`);
 assert.equal(r.report.cleanup.verified,false);assert.ok(r.report.cleanup.errors.length>0);assert.deepEqual(r.released.sort((a,b)=>a-b),[71,72,90]);assert.equal(r.calls.filter(x=>x==='remaining').length,1);
});

test('provider completion and capability flags must be CLR booleans rather than coercible values',()=>{
 for(const stage of ['probe','frame','exit','remaining']){
  const change={probe:`$provider.Probe={[pscustomobject]@{complete=1;queryHandles=1;readOnly='True';error=$null;errors=@()}};Arm`,frame:`$f=Frame @($script:system);$f.complete='True';$script:frames=@($f);Arm`,exit:`Launch;$provider.Exit={param($pin)$exited=$pin.Pid-in@(90,71);[pscustomobject]@{checked=1;exited=$exited;exitUtc=$(if($exited){Born 30}else{$null});checkedUtc=(Born $script:ms)}};Good-Tick`,remaining:`Launch;Good-Tick;if((Get-P2RecorderReport $script:state).status-cne'CAPTURED'){throw 'FIXTURE_COMPLETE_CAPTURE_REQUIRED'};$provider.Remaining={[pscustomobject]@{complete='True';remaining=@();error=$null;errors=@()}};Stop-P2Recorder $script:state $provider`}[stage];
  const r=run(`${change};Out-Report`);
  if(stage==='remaining'){assert.equal(r.cleanup.verified,false,stage);assert.ok(r.cleanup.errors.length>0,stage);}else blocked(r);
 }
});

test('a cheap cmd name cannot be paired with bootstrap metadata from an electron image',()=>{
 const r=run(`Launch;$script:frames=@((Frame @($script:system,(Row 71 90 cmd.exe),(Row 72 71))));$script:ms=40;Invoke-P2RecorderTick $script:state $provider;Out-Report`);
 blocked(r);
});

test('an invalid later snapshot row prevents every earlier candidate pin from being acquired',()=>{
 const r=run(`Launch;$bad=[pscustomobject]@{pid='not-an-int';parentPid=0;name='electron.exe'};$script:frames=@((Frame @($script:system,(Row 71 90),$bad)));$script:ms=40;Invoke-P2RecorderTick $script:state $provider;@{report=(Get-P2RecorderReport $script:state);calls=$script:calls}|ConvertTo-Json -Depth 16`);
 blocked(r.report);assert.equal(r.calls.filter(x=>x.startsWith('pin:')).length,0);
});

test('GUI without a visible HWND remains pending until the capture budget expires',()=>{
 const r=run(`Launch;$script:gui.handle=[long]0;$script:gui.visible=$false;Good-Tick;$first=Get-P2RecorderReport $script:state;$script:ms=1501;Invoke-P2RecorderTick $script:state $provider;@{first=$first;final=(Get-P2RecorderReport $script:state)}|ConvertTo-Json -Depth 16`);
 assert.equal(r.first.status,'CAPTURING');assert.equal(r.first.guiCandidate,null);blocked(r.final);
});

test('explicit stop releases every retained process pin once and never closes or kills a process',()=>{
 const r=run(`Launch;Good-Tick;Stop-P2Recorder $script:state $provider;@{report=(Get-P2RecorderReport $script:state);calls=$script:calls;released=$script:released;privateReads=$script:privateReads}|ConvertTo-Json -Depth 16`);
 assert.equal(r.report.cleanup.verified,true);assert.deepEqual(r.report.cleanup.remaining,[]);assert.deepEqual(r.report.cleanup.errors,[]);assert.deepEqual(r.released.sort((a,b)=>a-b),[71,72,90]);assert.equal(r.privateReads,0);privateSafe(r.report);
});

for(const mode of ['remaining-null','remaining-failure','remaining-null-errors','release-failure'])test(mode+' leaves cleanup explicitly unverified',()=>{
 const r=run(`Launch;Good-Tick;$script:mode=${q(mode)};Stop-P2Recorder $script:state $provider;@{report=(Get-P2RecorderReport $script:state);released=$script:released}|ConvertTo-Json -Depth 16`);
 assert.equal(r.report.cleanup.verified,false);assert.ok(r.report.cleanup.errors.length>0);if(mode==='remaining-null'||mode==='remaining-failure')assert.equal(r.report.cleanup.remaining,null);
 assert.deepEqual(r.released.sort((a,b)=>a-b),[71,72,90]);privateSafe(r.report);
});

test('the local reference has no event source dependency launch action UI action or force-stop API',()=>{
 const r=ps(`$commands=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.CommandAst]},$true)|ForEach-Object{$_.GetCommandName()});$methods=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.InvokeMemberExpressionAst]},$true)|ForEach-Object{$_.Member.Value});@{forbiddenCommands=@($commands|Where-Object{$_-match'^(Get-WinEvent|Register-CimIndicationEvent|Register-WmiEvent|Register-ObjectEvent|Start-Process|Stop-Process|Set-ExecutionPolicy|New-Service|Set-Service|Set-Acl|Invoke-P2SingleSample|Read-R17InitialSample)$'});forbiddenMethods=@($methods|Where-Object{$_-in@('Kill','Terminate','CloseMainWindow','SaveChanges')});forbiddenSource=($text-match'Win32_ProcessStartTrace|Sysmon/Operational|Security.4688')}|ConvertTo-Json -Depth 6`);
 assert.deepEqual(r.forbiddenCommands,[]);assert.deepEqual(r.forbiddenMethods,[]);assert.equal(r.forbiddenSource,false);
});

test('a nonterminating provider permission error cannot become READY under a Continue caller',()=>{
 const r=run(`$ErrorActionPreference='Continue';$provider.Probe={Write-Error -Exception ([UnauthorizedAccessException]::new('PRIVATE_NONTERMINATING'));[pscustomobject]@{complete=$true;queryHandles=$true;readOnly=$true;error=$null;errors=@()}};Arm;Out-Report`);
 blocked(r);assert.equal(r.failure.errorType,'System.UnauthorizedAccessException');privateSafe(r);
});

test('a provider cannot mutate its delivered row to lose ownership of the pin it just returned',()=>{
 const r=run(`Launch;$script:lateRowReads=0;$provider.Pin={param($row)$id=$row.pid;$script:calls+=@('pin:'+$id);$pin=New-FixturePin $id;$row.PSObject.Properties.Remove('pid');$row|Add-Member ScriptProperty pid {$script:lateRowReads++;throw [UnauthorizedAccessException]::new('PRIVATE_MUTATED_ROW')};$pin};Good-Tick;Stop-P2Recorder $script:state $provider;@{report=(Get-P2RecorderReport $script:state);lateRowReads=$script:lateRowReads;released=$script:released}|ConvertTo-Json -Depth 16`);
 assert.equal(r.lateRowReads,0);assert.equal(r.report.cleanup.verified,true);assert.deepEqual(r.released.sort((a,b)=>a-b),[71,72,90]);privateSafe(r.report);
});

test('cumulative individually timely metadata calls cannot authorize a stale completed frame',()=>{
 const r=run(`Launch;$provider.Metadata={param($pin,$row)$script:ms+=60;$script:nodes[[string]$row.pid]};Good-Tick;Out-Report`);
 blocked(r);
});
