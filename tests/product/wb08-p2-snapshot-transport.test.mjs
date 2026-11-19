import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  assertAuthorization, assertMeasurement, assertMeasurementClaim, buildCleanupScript, buildReturnInventory, buildStageCreate,
  buildStageVerification, buildTaskSpec, guestRoot, makeAuthorization, makeManifest, original10Gate, original02Gate,
  parseGuestJson, run, task, tenthRoot, toolNames,
} from '../../tools/wb08/p2-snapshot-measurement/transport.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const pins = {manifestSha256:'a'.repeat(64),authorizationSha256:'b'.repeat(64),probeSha256:'c'.repeat(64)};
const nonce = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const utc = '2026-11-19T01:47:28.4712492Z';
const closureFiles = [
  'received/result.json','tools/manifest.json','received/completed-task-cleanup.json',...toolNames.slice(2).map(name=>'tools/'+name),
];

function temporary(t, label) {
  const prefix = 'wb08-snapshot-' + label + '-';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),prefix));
  t.after(()=>{
    const real = fs.realpathSync(dir);
    assert.equal(path.dirname(real),fs.realpathSync(os.tmpdir()));
    assert.ok(path.basename(real).startsWith(prefix));
    fs.rmSync(real,{recursive:true});
  });
  return dir;
}

function invokePs(code, input) {
  return spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',
    Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',input:JSON.stringify(input),windowsHide:true,timeout:15000});
}

test('the read-only tenth gate validates exact result, manifest and normal task-removal evidence',t=>{
  const dir = temporary(t,'tenth');
  for (const sub of ['tools','received']) fs.mkdirSync(path.join(dir,sub));
  for (const name of closureFiles) fs.copyFileSync(path.join(tenthRoot,name),path.join(dir,name));
  const originals = original10Gate();
  assert.deepEqual(Object.keys(originals),toolNames.slice(2));
  assert.deepEqual(original10Gate(dir),originals);
  for (const name of [...closureFiles.slice(0,3),'tools/recorder.ps1']) {
    const file = path.join(dir,name);
    const bytes = fs.readFileSync(file);
    fs.appendFileSync(file,'\n');
    assert.throws(()=>original10Gate(dir),name);
    fs.writeFileSync(file,bytes);
  }
  fs.unlinkSync(path.join(dir,'received/completed-task-cleanup.json'));
  assert.throws(()=>original10Gate(dir));
  assert.deepEqual(original10Gate(),originals);
});

test('the read-only 02 gate rejects missing or changed original receipt, claim and cleanup',t=>{
  const directory = temporary(t,'original-02');
  const archived = 'artifacts/WB-08/p2-snapshot-measurement-20261119-02/received';
  fs.mkdirSync(path.join(directory,'received'));
  const receiptNames = ['result.json','measurement.claim.json','cleanup.json'];
  for (const name of receiptNames) fs.copyFileSync(path.join(archived,name),path.join(directory,'received',name));
  original02Gate();
  original02Gate(directory);
  for (const name of receiptNames) {
    const file = path.join(directory,'received',name);
    const bytes = fs.readFileSync(file);
    fs.appendFileSync(file,'\n');
    assert.throws(()=>original02Gate(directory),/P2_SNAPSHOT_02_PIN/u);
    fs.writeFileSync(file,bytes);
  }
  fs.unlinkSync(path.join(directory,'received','cleanup.json'));
  assert.throws(()=>original02Gate(directory));
});

test('03 manifest binds the patch commit and frozen tenth bytes with one zero-start zero-UIA authorization',()=>{
  const archived = path.resolve('artifacts/WB-08/p2-snapshot-measurement-20261119-03/tools');
  const inputs = Object.fromEntries(toolNames.map(name=>[name,fs.readFileSync(path.join(archived,name))]));
  const patched = {
    'snapshot-measurement.ps1':'12fce8f4064614bcc5feb66875091ba3feab7255ac6cbd6b9f46cb27c8711c5e',
    'recorder.ps1':'13aa309991b4214f90a3a45acd000244b77e2bb00e81890471ddf6f961604b3a',
    'runner.ps1':'b9ef4069bfa0bbba628be4973fb0d108edfac4250faf25c5c2503af2447baa9e',
  };
  const frozen = original10Gate();
  const manifest = makeManifest(inputs);
  assert.deepEqual(manifest, JSON.parse(fs.readFileSync(path.join(archived,'manifest.json'),'utf8')));
  assert.deepEqual(manifest.files.map(row=>row.name),toolNames);
  for (const {name,bytes,sha256} of manifest.files) {
    if (name==='probe.ps1') continue;
    const original = Object.hasOwn(patched,name)
      ? execFileSync('git',['show',`71b6f7bb7e692778ea913ed0da370ed1b77e9d6d:tools/wb08/p2-recorder/${name}`],{windowsHide:true})
      : frozen[name];
    assert.deepEqual(inputs[name],original,name);
    assert.equal(bytes,original.length);
    assert.equal(sha256,patched[name] ?? sha(original));
  }
  const digest = sha(Buffer.from(JSON.stringify(manifest)));
  const auth = makeAuthorization(digest);
  assert.equal(run,'p2-snapshot-measurement-20261119-03');
  assert.equal(task,'WB08-P2-SNAPSHOT-MEASUREMENT-20261119-03');
  assert.equal(manifest.run,run);
  assert.equal(manifest.task,task);
  assert.equal(auth.run,run);
  assert.equal(auth.task,task);
  assert.deepEqual([auth.maxMeasurements,auth.productStartsAllowed,auth.uiaSamplesAllowed,auth.permitAllowed],[1,0,0,false]);
  assertAuthorization(auth,digest);
  for (const changes of [
    {maxMeasurements:2},{productStartsAllowed:1},{uiaSamplesAllowed:1},{permitAllowed:true},
    {priorResultSha256:pins.manifestSha256},{priorManifestSha256:pins.manifestSha256},{priorCleanupSha256:pins.manifestSha256},
    {run:'p2-snapshot-measurement-20261119-02'},{task:'WB08-P2-SNAPSHOT-MEASUREMENT-20261119-02'},{extra:true},
  ]) assert.throws(()=>assertAuthorization({...auth,...changes},digest));
  assert.throws(()=>assertAuthorization(auth,pins.manifestSha256));
});

test('task and stage commands bind both documents, the nonce and the exact ordinary interactive PowerShell action',()=>{
  const spec = buildTaskSpec(pins.manifestSha256,pins.authorizationSha256,pins.probeSha256,nonce);
  assert.equal(guestRoot,'C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\p2-snapshot-measurement-20261119-03');
  const flags = '-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand ';
  assert.ok(spec.argument.startsWith(flags));
  assert.equal(Buffer.from(spec.argument.slice(flags.length),'base64').toString('utf16le'),spec.bootstrap);
  assert.equal(spec.actionSha,sha(Buffer.from(spec.argument)));
  assert.ok(!spec.argument.includes('-ExecutionPolicy'));
  for (const value of [guestRoot,pins.manifestSha256,pins.authorizationSha256,pins.probeSha256,nonce]) {
    assert.ok(spec.bootstrap.includes(value));
  }
  assert.ok(spec.dispatch.includes(task));
  assert.ok(spec.dispatch.includes('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'));
  assert.ok(spec.dispatch.includes("-UserId 'DESKTOP-NTBK127\\小李' -LogonType Interactive -RunLevel Limited"));
  assert.equal((spec.dispatch.match(/Start-ScheduledTask/gu)??[]).length,1);
  assert.match(spec.dispatch,/measurement\.claim\.json/u);
  assert.doesNotMatch(spec.dispatch,/-Force\b|Bypass/u);
  assert.notEqual(spec.actionSha,buildTaskSpec(pins.manifestSha256,pins.authorizationSha256,pins.probeSha256,
    'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeef').actionSha);
  assert.throws(()=>buildTaskSpec(pins.manifestSha256,pins.authorizationSha256,pins.probeSha256,'old'));
  const create = buildStageCreate(pins,nonce);
  const verify = buildStageVerification(pins,'d'.repeat(64));
  const encoded = create.match(/FromBase64String\('([A-Za-z0-9+/=]+)'\)/u)[1];
  assert.deepEqual(JSON.parse(Buffer.from(encoded,'base64')),
    {run,task,root:guestRoot,nonce,manifestSha256:pins.manifestSha256,authorizationSha256:pins.authorizationSha256});
  assert.match(create,/CreateNew/u);
  for (const value of [pins.manifestSha256,pins.authorizationSha256,'d'.repeat(64)]) assert.ok(verify.includes(value));
  for (const code of [spec.bootstrap,spec.dispatch,create,verify]) {
    assert.ok(Buffer.from(code,'utf16le').toString('base64').length<7000);
  }
});

test('PS5.1 parses generated scripts and cleanup binds task, result and claim before XML backup and unregister readback',()=>{
  const spec = buildTaskSpec(pins.manifestSha256,pins.authorizationSha256,pins.probeSha256,nonce);
  const resultSha = 'd'.repeat(64);
  const claimSha = 'e'.repeat(64);
  const cleanup = buildCleanupScript(spec.actionSha,resultSha,claimSha);
  assert.ok([spec.actionSha,resultSha,claimSha].every(pin=>cleanup.includes(pin)));
  assert.match(cleanup,/LastTaskResult-ne0/u);
  assert.match(cleanup,/\$t\.State-ne'Ready'/u);
  const order = ['Export-ScheduledTask','SNAPSHOT_XML_PIN','Unregister-ScheduledTask','SNAPSHOT_TASK_REMAINING','cleanup.json'];
  assert.deepEqual(order.map(part=>cleanup.indexOf(part)).sort((a,b)=>a-b),order.map(part=>cleanup.indexOf(part)));
  assert.match(buildCleanupScript(spec.actionSha,resultSha,null),/SNAPSHOT_UNEXPECTED_CLAIM/u);
  const scripts = [spec.bootstrap,spec.dispatch,buildStageCreate(pins,nonce),buildStageVerification(pins,resultSha),
    buildReturnInventory(nonce).code,cleanup];
  const code = String.raw`
$ErrorActionPreference='Stop'
[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true)
if($PSVersionTable.PSVersion.Major-ne5-or$PSVersionTable.PSVersion.Minor-ne1){throw 'PS51_REQUIRED'}
foreach($script in ([Console]::In.ReadToEnd()|ConvertFrom-Json)){
 $tokens=$null;$errors=$null
 $null=[Management.Automation.Language.Parser]::ParseInput($script,[ref]$tokens,[ref]$errors)
 if($errors.Count){$errors|ForEach-Object {[Console]::Error.WriteLine($_.Message)};exit 1}
}
`;
  const process = invokePs(code,scripts);
  assert.equal(process.status,0,process.error?.message ?? process.stderr);
});

test('generated stage and return inventory verify on local temporary files and fail closed on replay or drift',t=>{
  const directory = path.join(temporary(t,'stage'),'guest-fixture');
  const fixtureCommand = command => command.replace(guestRoot,()=>directory.replaceAll("'","''"));
  const evaluate = '$ErrorActionPreference="Stop";$ProgressPreference="SilentlyContinue";' +
    '[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);' +
    '$script=[Console]::In.ReadToEnd()|ConvertFrom-Json;& ([scriptblock]::Create($script))';
  const execute = command => invokePs(evaluate,fixtureCommand(command));
  const inputs = Object.fromEntries(toolNames.map(n=>[n,Buffer.from('fixture ' + n)]));
  const manifest = Buffer.from(JSON.stringify(makeManifest(inputs)));
  const authorization = Buffer.from(JSON.stringify(makeAuthorization(sha(manifest))));
  const stagedPins = {manifestSha256:sha(manifest),authorizationSha256:sha(authorization)};
  const create = buildStageCreate(stagedPins,nonce);
  const first = execute(create);
  assert.equal(first.status,0,first.stderr);
  assert.equal(execute(create).status,1);
  const proof = fs.readFileSync(path.join(directory,'remote-root-proof.json'));
  for (const [name,bytes] of Object.entries({...inputs,'manifest.json':manifest,'authorization.json':authorization})) {
    fs.writeFileSync(path.join(directory,name),bytes);
  }
  const verify = buildStageVerification(stagedPins,sha(proof));
  const verified = execute(verify);
  assert.equal(verified.status,0,verified.stderr);
  fs.appendFileSync(path.join(directory,'runner.ps1'),'drift');
  assert.equal(execute(verify).status,1);
  const result = Buffer.from('{}');
  fs.writeFileSync(path.join(directory,'result.json'),result);
  const inventory = buildReturnInventory(nonce);
  const inspected = execute(inventory.code);
  assert.equal(inspected.status,0,inspected.stderr);
  assert.deepEqual(parseGuestJson(fs.readFileSync(path.join(directory,inventory.name))),{
    run,files:[{name:'result.json',exists:true,bytes:result.length,sha256:sha(result)},{name:'measurement.claim.json',exists:false}],
  });
});

test('generated cleanup backs up exact XML before mocked unregister and verifies the task is gone',t=>{
  const directory = temporary(t,'cleanup');
  const result = Buffer.from('fixture result');
  const claim = Buffer.from('fixture claim');
  fs.writeFileSync(path.join(directory,'result.json'),result);
  fs.writeFileSync(path.join(directory,'measurement.claim.json'),claim);
  const spec = buildTaskSpec(pins.manifestSha256,pins.authorizationSha256,pins.probeSha256,nonce);
  const payload = {
    argument:spec.argument,task,directory,
    cleanup:buildCleanupScript(spec.actionSha,sha(result),sha(claim)).replace(guestRoot,()=>directory.replaceAll("'","''")),
  };
  const harness = String.raw`
$ErrorActionPreference='Stop'
[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true)
$fixture=[Console]::In.ReadToEnd()|ConvertFrom-Json
$script:present=$true;$script:unregistered=0;$script:readback=0
function Get-ScheduledTask($TaskName,$TaskPath){
 if(!$TaskName){$script:readback++}
 if($script:present){
  [pscustomobject]@{TaskName=$fixture.task;TaskPath='\';State='Ready'
   Principal=@{RunLevel='Limited';LogonType='Interactive';UserId='小李'}
   Actions=@([pscustomobject]@{Execute='C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe';Arguments=$fixture.argument})
  }
 }
}
function Get-ScheduledTaskInfo($TaskName,$TaskPath){@{LastTaskResult=0}}
function Export-ScheduledTask($TaskName,$TaskPath){'<Task><Fixture /></Task>'}
function Unregister-ScheduledTask($TaskName,$TaskPath,[switch]$Confirm){
 if($TaskName-cne$fixture.task-or$TaskPath-cne'\'-or$Confirm-or
    [IO.File]::ReadAllText((Join-Path $fixture.directory 'task.xml'))-cne'<Task><Fixture /></Task>'){
  throw 'BAD_MOCK_UNREGISTER'
 }
 $script:present=$false;$script:unregistered++
}
& ([scriptblock]::Create($fixture.cleanup))
@{unregistered=$script:unregistered;readback=$script:readback}|ConvertTo-Json -Compress
`;
  const child = invokePs(harness,payload);
  assert.equal(child.status,0,child.error?.message ?? child.stderr);
  assert.deepEqual(JSON.parse(child.stdout),{unregistered:1,readback:1});
  const xmlBytes = fs.readFileSync(path.join(directory,'task.xml'));
  assert.equal(xmlBytes.toString(),'<Task><Fixture /></Task>');
  assert.deepEqual(parseGuestJson(fs.readFileSync(path.join(directory,'cleanup.json'))),
    {run,task,remaining:false,xmlSha256:sha(xmlBytes),resultSha256:sha(result),taskArgumentSha256:spec.actionSha});
});

function measured() {
  return {
    schemaVersion:1,kind:'WB08_P2_SNAPSHOT_MEASUREMENT_RESULT',run,task,manifestSha256:pins.manifestSha256,
    authorizationSha256:pins.authorizationSha256,stageNonce:nonce,status:'OBSERVED',gateCode:null,measurements:1,
    maxMeasurements:1,productStarts:0,uiaSamples:0,permits:0,cleanupVerified:true,claimUtc:utc,
    measurement:{
      schemaVersion:1,reasonCode:'SNAPSHOT_INCOMPLETE',captureStartMs:null,captureDeadlineMs:null,lastFrameMs:null,
      productStarts:0,uiaSamples:0,cleanupVerified:true,
      frames:[{sequence:1,phase:'BASELINE',entryMs:1,previousLastFrameMs:null,entryGapMs:null,baselineRowAllowanceMs:0,
        sourceCalled:true,sourceStartedMs:1,sourceReturned:true,sourceReturnedMs:2,sourceElapsedMs:1,returnGapMs:null,
        bookedMs:null,rowStartMs:null,rowEndMs:null,rowFailureMs:null,rowFailureIndex:null,frameEndMs:null,reasonCode:'SNAPSHOT_INCOMPLETE'}],
      budgetChecks:[{frameSequence:1,phase:'BASELINE',check:'SOURCE_RETURN',atMs:2,lastFrameMs:null,
        elapsedCaptureMs:null,sinceLastFrameMs:null,reasonCode:null}],
    },
  };
}

test('closed receipt schema rejects process identity, raw errors, unlisted tokens and non-scalar or inconsistent values',()=>{
  const benign = measured();
  assert.deepEqual(assertMeasurement(benign,pins,nonce),benign);
  const mutations = [
    value=>{value.identity='private';},
    value=>{value.measurement.frames[0].pid=12;},
    value=>{value.measurement.budgetChecks[0].exception='private';},
    value=>{value.measurement.reasonCode='private';},
    value=>{value.measurement.budgetChecks[0].check='private';},
    value=>{value.measurement.frames[0].entryMs={value:1};},
    value=>{value.measurement.frames[0].entryGapMs=-1;},
    value=>{value.measurement.frames[0].sourceReturned='true';},
    value=>{value.measurement.frames[0].baselineRowAllowanceMs=75;},
    value=>{value.measurement.frames[0].phase='CAPTURE';},
    value=>{value.measurement.budgetChecks[0].frameSequence=2;},
    value=>{value.measurement.captureDeadlineMs=1500;},
    value=>{value.measurement.cleanupVerified=false;},
    value=>{value.uiaSamples=1;},
    value=>{value.measurement.productStarts=1;},
    value=>{value.manifestSha256=pins.probeSha256;},
    value=>{value.authorizationSha256=pins.probeSha256;},
    value=>{value.stageNonce='00000000-0000-0000-0000-000000000000';},
  ];
  for (const mutate of mutations) {
    const r = measured();
    mutate(r);
    assert.throws(()=>assertMeasurement(r,pins,nonce));
  }
  assert.throws(()=>parseGuestJson(Buffer.from('{"reasonCode":"private","reasonCode":"OTHER_UNPROVEN"}')));
});

test('claim matches all bindings and UTC and a precheck block cannot carry a claim or measurement',()=>{
  const result = measured();
  const claim = {schemaVersion:1,run,task,manifestSha256:pins.manifestSha256,authorizationSha256:pins.authorizationSha256,
    stageNonce:nonce,maxMeasurements:1,productStarts:0,uiaSamples:0,permits:0,utc};
  assertMeasurementClaim(claim,result);
  assert.throws(()=>assertMeasurementClaim({...claim,utc:'2026-11-19T01:47:29.4712492Z'},result));
  assert.throws(()=>assertMeasurementClaim({...claim,productStarts:1},result));
  assert.throws(()=>assertMeasurementClaim(null,result));
  const blocked = {...result,status:'BLOCKED',gateCode:'OFFLINE_UNPROVEN',measurements:0,measurement:null,
    cleanupVerified:false,claimUtc:null};
  assertMeasurement(blocked,pins,nonce);
  assertMeasurementClaim(null,blocked);
  assert.throws(()=>assertMeasurementClaim(claim,blocked));
  assert.throws(()=>assertMeasurement({...blocked,measurement:result.measurement},pins,nonce));
});
