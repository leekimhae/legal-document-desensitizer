import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  assertMeasurement, assertMeasurementClaim, makeAuthorization, makeManifest, original10Gate,
  parseGuestJson, run, task, toolNames,
} from '../../tools/wb08/p2-snapshot-measurement/transport.mjs';

const probe = path.resolve('tools/wb08/p2-snapshot-measurement/probe.ps1');
const measurement = path.resolve('tools/wb08/p2-recorder/snapshot-measurement.ps1');
const recorderRoot = path.dirname(measurement);
const q = value => "'" + value.replaceAll("'", "''") + "'";
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const stageNonce = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const dummyPins = {manifestSha256:'a'.repeat(64),authorizationSha256:'b'.repeat(64)};

function temporary(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'wb08-snapshot-entry-'));
  t.after(() => {
    const real = fs.realpathSync(directory);
    assert.equal(path.dirname(real),fs.realpathSync(os.tmpdir()));
    assert.ok(path.basename(real).startsWith('wb08-snapshot-entry-'));
    fs.rmSync(real,{recursive:true});
  });
  return directory;
}

function ps(body, directory='') {
  // Import declarations without running the fixed guest entry on the host.
  const code = String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$text=[IO.File]::ReadAllText(${q(probe)},[Text.UTF8Encoding]::new($false,$true))
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'PROBE_PARSE'}
foreach($statement in $ast.EndBlock.Statements){
 if($statement-isnot[Management.Automation.Language.TryStatementAst]){. ([scriptblock]::Create($statement.Extent.Text))}
}
$d=${q(directory)}
$binding=@{manifestSha256=${q(dummyPins.manifestSha256)};authorizationSha256=${q(dummyPins.authorizationSha256)};stageNonce=${q(stageNonce)}}
${body}
`;
  const result = spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',
    Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:20000});
  assert.equal(result.status,0,result.error?.message ?? result.stderr);
  return JSON.parse(result.stdout.replace(/^\uFEFF/u,''));
}

const fakeContext = String.raw`
$script:context=[pscustomobject]@{
 identity='DESKTOP-NTBK127\小李';session=[int]1;elevated=$false;version=[version]'5.1.19041.1'
 apartment='STA';policy='Restricted';processPolicy=$null
 scopes=@('MachinePolicy','UserPolicy','Process','CurrentUser','LocalMachine'|ForEach-Object{
  [pscustomobject]@{Scope=$_;ExecutionPolicy='Undefined'}
 })
 arguments=@('powershell.exe','-NoProfile','-NonInteractive','-STA','-WindowStyle','Hidden','-EncodedCommand','YQA=')
}
$script:adapters=@([pscustomobject]@{Name='Ethernet0';Status='Disconnected'})
$script:calls=0;$script:netCalls=0
$ops=@{
 Context={$script:context}
 Network={$script:netCalls++;$script:adapters}
 Measure={
  $script:calls++
  if(![IO.File]::Exists((Join-Path $d 'measurement.claim.json'))){throw 'CLAIM_REQUIRED'}
  [pscustomobject]@{
   schemaVersion=1;reasonCode='ROW_INVALID';captureStartMs=$null;captureDeadlineMs=$null;lastFrameMs=20
   productStarts=0;uiaSamples=0;cleanupVerified=$true
   frames=@([ordered]@{
    sequence=1;phase='BASELINE';entryMs=10;previousLastFrameMs=$null;entryGapMs=$null;baselineRowAllowanceMs=0
    sourceCalled=$true;sourceStartedMs=11;sourceReturned=$true;sourceReturnedMs=20;sourceElapsedMs=9
    returnGapMs=$null;bookedMs=20;rowStartMs=21;rowEndMs=$null;rowFailureMs=22;rowFailureIndex=1
    frameEndMs=$null;reasonCode='ROW_INVALID'
   });budgetChecks=@([ordered]@{
    frameSequence=1;phase='BASELINE';check='ROWS_START';atMs=21;lastFrameMs=20
    elapsedCaptureMs=$null;sinceLastFrameMs=1;reasonCode=$null
   })
  }
 }
}
`;

function receipt(directory) {
  const result = parseGuestJson(fs.readFileSync(path.join(directory,'result.json')));
  assertMeasurement(result,dummyPins,stageNonce);
  const claimPath = path.join(directory,'measurement.claim.json');
  assertMeasurementClaim(fs.existsSync(claimPath) ? parseGuestJson(fs.readFileSync(claimPath)) : null,result);
  return result;
}

test('PS5.1 launcher has one native measurement call and no product, UIA, policy or network mutation commands',()=>{
  const r = ps(String.raw`
$cmd=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.CommandAst]},$true)|ForEach-Object{$_.GetCommandName()})
$method=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.InvokeMemberExpressionAst]},$true)|ForEach-Object{$_.Member.Value})
@{version=$PSVersionTable.PSVersion.ToString();run=$script:P2SnapshotRun;task=$script:P2SnapshotTask
 native=@($cmd|Where-Object{$_-ceq'Invoke-P2RecorderNativeSnapshotMeasurement'}).Count
 forbidden=@($cmd|Where-Object{$_-match'^(Start-Process|Stop-Process|Start-P2RecorderRunner|Request-P2RecorderPermit|Invoke-CimMethod|Get-CimInstance|Set-ExecutionPolicy|Set-NetAdapter|Enable-NetAdapter|Disable-NetAdapter|Add-Type)$'})
 methods=@($method|Where-Object{$_-in@('Kill','Terminate','CloseMainWindow','Start')})}|ConvertTo-Json
`);
  assert.match(r.version,/^5\.1\./u);
  assert.equal(r.run,'p2-snapshot-measurement-20261119-02');
  assert.equal(r.task,'WB08-P2-SNAPSHOT-MEASUREMENT-20261119-02');
  assert.deepEqual([r.native,r.forbidden,r.methods],[1,[],[]]);
});

test('context gate rejects account, session, elevation, PowerShell, apartment, policy, scope, and launch-flag drift',()=>{
  const r = ps(fakeContext+String.raw`
Assert-P2SnapshotContext $script:context
$bad=0
$changes=[ordered]@{
 identity='private other account'; session=[int]2; elevated=$true; version=[version]'7.1'; apartment='MTA'
 policy='Bypass'; processPolicy='Restricted'; arguments=@('powershell.exe','-ExecutionPolicy','Bypass')
}
foreach($key in $changes.Keys){
 $original=$script:context.$key;$script:context.$key=$changes[$key]
 try{Assert-P2SnapshotContext $script:context}catch{$bad++}
 $script:context.$key=$original
}
$script:context.scopes[1].Scope=$script:context.scopes[0].Scope
try{Assert-P2SnapshotContext $script:context}catch{$bad++}
@{bad=$bad}|ConvertTo-Json
`);
  assert.equal(r.bad,9);
});

test('offline gate rejects a live adapter, missing or duplicate Ethernet0, and an empty inventory',()=>{
  const r = ps(fakeContext+String.raw`
Assert-P2SnapshotOffline $script:adapters
$bad=0
$other=[pscustomobject]@{Name='Private adapter';Status='Up'}
try{Assert-P2SnapshotOffline ($script:adapters+@($other))}catch{$bad++}
try{Assert-P2SnapshotOffline ($script:adapters+$script:adapters)}catch{$bad++}
try{Assert-P2SnapshotOffline @()}catch{$bad++}
$other.Status='Disconnected'
try{Assert-P2SnapshotOffline @($other)}catch{$bad++}
@{bad=$bad}|ConvertTo-Json
`);
  assert.equal(r.bad,4);
});

for (const [gate,setup,networkCalls] of [
  ['CONTEXT_UNPROVEN',"$ops.Context={throw 'PRIVATE_IDENTITY_TEXT'}",0],
  ['OFFLINE_UNPROVEN',"$ops.Network={$script:netCalls++;throw 'PRIVATE_NETWORK_TEXT'}",1],
]) {
  test(gate+' persists a closed receipt before any claim or call',t=>{
    const directory = temporary(t);
    const r = ps(fakeContext+setup+String.raw`
Invoke-P2SnapshotOnce $d $binding $ops
@{calls=$script:calls;netCalls=$script:netCalls}|ConvertTo-Json
`,directory);
    assert.deepEqual(r,{calls:0,netCalls:networkCalls});
    const blocked = receipt(directory);
    assert.equal(blocked.gateCode,gate);
    assert.equal(blocked.measurements,0);
    assert.doesNotMatch(JSON.stringify(blocked),/PRIVATE|小李|Ethernet0/u);
  });
}

test('CreateNew claim precedes one call, an existing claim blocks receipt-less replay, and output is closed',t=>{
  const directory = temporary(t);
  const r = ps(fakeContext+String.raw`
Invoke-P2SnapshotOnce $d $binding $ops
$result=Join-Path $d 'result.json';$first=[IO.File]::ReadAllBytes($result);[IO.File]::Delete($result)
$blocked=$false;try{Invoke-P2SnapshotOnce $d $binding $ops}catch{$blocked=$true}
$after=[IO.File]::Exists($result)
[IO.File]::WriteAllBytes($result,$first)
@{calls=$script:calls;blocked=$blocked;after=$after}|ConvertTo-Json
`,directory);
  assert.deepEqual(r,{calls:1,blocked:true,after:false});
  const result = receipt(directory);
  assert.equal(result.status,'OBSERVED');
  assert.equal(result.measurement.reasonCode,'ROW_INVALID');
  assert.equal(result.cleanupVerified,true);
  assert.doesNotMatch(JSON.stringify(result),/pid|identity|exception|小李/iu);
});

test('a native exception or a non-whitelisted report shape becomes a scalar cleanup error',t=>{
  for (const setup of [
    "$ops.Measure={$script:calls++;throw 'PRIVATE_RAW_ERROR'}",
    "$original=$ops.Measure;$ops.Measure={$report=&$original;$report.frames[0]['pid']=1234;$report}",
    "$original=$ops.Measure;$ops.Measure={$report=&$original;$report.frames[0].reasonCode='PRIVATE_REASON';$report}",
  ]) {
    const directory = temporary(t);
    const r = ps(fakeContext+setup+String.raw`
Invoke-P2SnapshotOnce $d $binding $ops
@{calls=$script:calls}|ConvertTo-Json
`,directory);
    assert.equal(r.calls,1);
    const result = receipt(directory);
    assert.equal(result.status,'CLEANUP_ERROR');
    assert.equal(result.measurement,null);
    assert.equal(result.cleanupVerified,false);
    assert.doesNotMatch(JSON.stringify(result),/PRIVATE|1234/u);
  }
});

test('the actual reviewed recorder accepts a synthetic seven-frame run through both receipt validators',t=>{
  const directory = temporary(t);
  const r = ps(fakeContext+String.raw`
$script:ms=[long]0
$ops.Measure={
 $script:calls++
 . ([scriptblock]::Create([IO.File]::ReadAllText(${q(measurement)},[Text.UTF8Encoding]::new($false,$true))))
 $config=@{install='C:\fixture';account='fixture\user';session=1;pollMs=20;maxGapMs=100;maxCallMs=100
  maxCaptureMs=1500;maxFrames=50;maxPins=32;maxRecords=200}
 $source=@{
  Clock={$script:ms}
  Probe={[pscustomobject]@{complete=$true;queryHandles=$true;readOnly=$true;error=$null;errors=@()}}
  Snapshot={[pscustomobject]@{complete=$true;rows=@([pscustomobject]@{pid=4;parentPid=0;name='System'});error=$null;errors=@()}}
  Remaining={[pscustomobject]@{complete=$true;remaining=@();error=$null;errors=@()}}
 }
 Invoke-P2RecorderSnapshotMeasurement $config $source {param($pollMs)$script:ms+=$pollMs} ${q(recorderRoot)}
}
Invoke-P2SnapshotOnce $d $binding $ops
@{calls=$script:calls}|ConvertTo-Json
`,directory);
  assert.equal(r.calls,1);
  const result = receipt(directory);
  assert.equal(result.status,'OBSERVED');
  assert.equal(result.measurement.reasonCode,'NOT_REPRODUCED');
  assert.equal(result.measurement.frames.length,7);
  assert.equal(result.measurement.captureDeadlineMs,1500);
});

function inputFixture(t) {
  const directory = temporary(t);
  const reviewedMeasurement = execFileSync('git',['show','9e9f69aa:tools/wb08/p2-recorder/snapshot-measurement.ps1'],{windowsHide:true});
  const sources = {'probe.ps1':fs.readFileSync(probe),'snapshot-measurement.ps1':reviewedMeasurement,...original10Gate()};
  for (const name of toolNames) fs.writeFileSync(path.join(directory,name),sources[name]);
  function bind(authChanges={},nonce=stageNonce) {
    const manifest = Buffer.from(JSON.stringify(makeManifest(sources)));
    const digest = sha(manifest);
    const auth = Buffer.from(JSON.stringify({...makeAuthorization(digest),...authChanges}));
    const authDigest = sha(auth);
    fs.writeFileSync(path.join(directory,'manifest.json'),manifest);
    fs.writeFileSync(path.join(directory,'authorization.json'),auth);
    fs.writeFileSync(path.join(directory,'remote-root-proof.json'),JSON.stringify({
      run,task,root:directory,nonce,manifestSha256:digest,authorizationSha256:authDigest,
    }));
    return {digest,authDigest};
  }
  return {directory,sources,bind};
}

function readFixture(f, pins) {
  return ps(String.raw`
$locks=[Collections.Generic.List[IO.FileStream]]::new()
$valid=$false;$writeDenied=$false
try{
 $source=Read-P2SnapshotInputs $d ${q(pins.digest)} ${q(pins.authDigest)} ${q(stageNonce)} $locks
 $valid=$source.Contains('Invoke-P2RecorderNativeSnapshotMeasurement')
 try{$s=[IO.File]::Open((Join-Path $d 'runner.ps1'),[IO.FileMode]::Open,[IO.FileAccess]::Write);$s.Dispose()}catch{$writeDenied=$true}
}catch{}finally{foreach($lock in $locks){$lock.Dispose()}}
@{valid=$valid;locks=$locks.Count;writeDenied=$writeDenied}|ConvertTo-Json
`,f.directory);
}

test('pinned eight-member closure holds all file locks, rejects byte and manifest binding drift and rehashed frozen code',t=>{
  const f = inputFixture(t);
  const pins = f.bind();
  assert.deepEqual(readFixture(f,pins),{valid:true,locks:11,writeDenied:true});
  assert.equal(readFixture(f,{...pins,digest:'0'.repeat(64)}).valid,false);
  assert.equal(readFixture(f,{...pins,authDigest:'0'.repeat(64)}).valid,false);
  fs.appendFileSync(path.join(f.directory,'runner.ps1'),'\n# drift');
  assert.equal(readFixture(f,pins).valid,false);
  f.sources['runner.ps1'] = fs.readFileSync(path.join(f.directory,'runner.ps1'));
  assert.equal(readFixture(f,f.bind()).valid,false);
});

test('authorization budget, stage nonce and unexpected files block before a claim exists',t=>{
  const f = inputFixture(t);
  assert.equal(readFixture(f,f.bind({maxMeasurements:2})).valid,false);
  assert.equal(readFixture(f,f.bind({run:'p2-snapshot-measurement-20261119-01'})).valid,false);
  assert.equal(readFixture(f,f.bind({task:'WB08-P2-SNAPSHOT-MEASUREMENT-20261119-01'})).valid,false);
  assert.equal(readFixture(f,f.bind({},'00000000-0000-0000-0000-000000000000')).valid,false);
  const pins = f.bind();
  fs.writeFileSync(path.join(f.directory,'extra.json'),'{}');
  assert.equal(readFixture(f,pins).valid,false);
  assert.equal(fs.existsSync(path.join(f.directory,'measurement.claim.json')),false);
});
