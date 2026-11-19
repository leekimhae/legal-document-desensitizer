import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {encodedCommand} from '../../tools/wb08/p2-fifth/transport.mjs';
import {
  assertAuthorization,assertMeasurement,assertMeasurementClaim,assertReturnInventory,buildCleanupScript,
  buildDispatchScript,buildReturnInventory,buildStageCreate,buildStageVerification,buildTaskSpec,
  firstExitFiles,firstExitRoot,guestRoot,makeAuthorization,makeManifest,original01Gate,original02Gate,original12Gate,
  priorFiles,reviewedCommit,reviewedSourcePins,run,secondExitFiles,secondExitRoot,sha,sourceInputs,task,toolNames,twelfthRoot,
} from '../../tools/wb08/p2-exit-measurement/transport.mjs';

const pins = {manifestSha256:'a'.repeat(64),authorizationSha256:'b'.repeat(64),probeSha256:'c'.repeat(64)};
const nonce = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const spec = buildTaskSpec(pins,nonce);
const resultBytes = Buffer.from('fixture result');
const claimBytes = Buffer.from('fixture claim');

function fixtureDirectory(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'wb08-exit-transport-'));
  t.after(() => {
    const real = fs.realpathSync(directory);
    assert.equal(path.dirname(real),fs.realpathSync(os.tmpdir()));
    assert.ok(path.basename(real).startsWith('wb08-exit-transport-'));
    fs.rmSync(real,{recursive:true});
  });
  return directory;
}

function powershell(code, payload) {
  return spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],
    {input:JSON.stringify(payload),encoding:'utf8',windowsHide:true,timeout:12000});
}

test('03 checks ten read-only originals before loading the exact six blobs from 4b2848b0', t => {
  const directory = fixtureDirectory(t);
  const inputs = sourceInputs();
  assert.equal(reviewedCommit,'4b2848b05a83c6e992fabaae12911f0b9d4ef3bb');
  assert.deepEqual(Object.keys(inputs),toolNames);
  const manifest = makeManifest(inputs);
  assert.equal(manifest.reviewedCommit,reviewedCommit);
  const manifestSha256 = sha(Buffer.from(JSON.stringify(manifest,null,2)+'\n'));
  assert.equal(manifestSha256,'3de93df88cd4c71b415b45b62c7b4d095b36ea71a1ce9a77a2debf1db8a093e2');
  assert.equal(sha(Buffer.from(JSON.stringify(makeAuthorization(manifestSha256),null,2)+'\n')),
    'e9065510bfe8be225c94c366c99a59ff03448c07e8b290e64b6878b536fdf507');
  for (const [name,digest] of Object.entries(reviewedSourcePins)) {
    const bytes = execFileSync('git',['cat-file','blob',`${reviewedCommit}:tools/wb08/p2-recorder/${name}`]);
    assert.equal(sha(bytes),digest);
    assert.deepEqual(inputs[name],bytes);
  }
  for (const [root,files,gate,count,error] of [
    [twelfthRoot,priorFiles,original12Gate,4,/TWELFTH_PIN/u],
    [firstExitRoot,firstExitFiles,original01Gate,3,/FIRST_EXIT_PIN/u],
    [secondExitRoot,secondExitFiles,original02Gate,3,/SECOND_EXIT_PIN/u],
  ]) {
    const copy = path.join(directory,path.basename(root));
    assert.equal(Object.keys(files).length,count);
    for (const [name,digest] of Object.entries(files)) {
      const bytes = fs.readFileSync(path.join(root,name));
      assert.equal(sha(bytes),digest);
      fs.mkdirSync(path.dirname(path.join(copy,name)),{recursive:true});
      fs.writeFileSync(path.join(copy,name),bytes);
    }
    gate(copy);
    for (const name of Object.keys(files)) {
      const file = path.join(copy,name);
      const bytes = fs.readFileSync(file);
      fs.unlinkSync(file);
      assert.throws(()=>gate(copy));
      fs.writeFileSync(file,Buffer.concat([bytes,Buffer.from(' ')]));
      assert.throws(()=>gate(copy),error);
      fs.writeFileSync(file,bytes);
    }
    gate(copy);
  }
});

test('authorization is closed and task construction is fixed to the limited interactive guest account', () => {
  assert.equal(run,'p2-exit-measurement-20261119-03');
  assert.equal(task,'WB08-P2-EXIT-MEASUREMENT-20261119-03');
  assert.equal(guestRoot,String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-exit-measurement-20261119-03`);
  const auth = makeAuthorization(pins.manifestSha256);
  assertAuthorization(auth,pins.manifestSha256);
  assert.deepEqual([auth.maxMeasurements,auth.productStartsAllowed,auth.uiaSamplesAllowed,auth.permitAllowed],[1,0,0,false]);
  for (const patch of [{maxMeasurements:2},{productStartsAllowed:1},{uiaSamplesAllowed:1},{permitAllowed:true},{extra:0},
    {priorManualCloseSha256:'a'.repeat(64)},{firstExitResultSha256:'a'.repeat(64)},
    {firstExitClaimSha256:'a'.repeat(64)},{firstExitCleanupSha256:'a'.repeat(64)}]) {
    assert.throws(()=>assertAuthorization({...auth,...patch},pins.manifestSha256));
  }
  for (const key of ['secondExitResultSha256','secondExitClaimSha256','secondExitCleanupSha256']) {
    const missing = {...auth};
    delete missing[key];
    assert.throws(()=>assertAuthorization(missing,pins.manifestSha256));
    assert.throws(()=>assertAuthorization({...auth,[key]:'0'.repeat(64)},pins.manifestSha256));
  }
  assert.match(spec.argument,/^-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand [A-Za-z0-9+/]+=*$/u);
  assert.equal(Buffer.from(spec.argument.split(' ').at(-1),'base64').toString('utf16le'),spec.bootstrap);
  assert.equal(spec.actionSha,sha(Buffer.from(spec.argument)));
  const dispatch = buildDispatchScript(pins,nonce,spec);
  assert.match(dispatch,/DESKTOP-NTBK127\\小李' -LogonType Interactive -RunLevel Limited/u);
  assert.ok(dispatch.indexOf("'dispatch.claim.json'")<dispatch.indexOf('Register-ScheduledTask'));
  assert.ok(dispatch.indexOf('Register-ScheduledTask')<dispatch.indexOf('Start-ScheduledTask'));
  assert.doesNotThrow(()=>encodedCommand(dispatch));
  assert.doesNotMatch(spec.bootstrap+'\n'+dispatch,/-ExecutionPolicy|Stop-ScheduledTask/u);
  assert.throws(()=>buildTaskSpec({...pins,probeSha256:'bad'},nonce));
  assert.throws(()=>buildTaskSpec({...pins,probeSha256:pins.probeSha256+'\n'},nonce));
});

test('returned inventory enforces order, presence, exact byte count, SHA-256 and closed row keys', () => {
  const row = (name,bytes) => ({name,exists:true,bytes:bytes.length,sha256:sha(bytes)});
  const inventory = {run,files:[row('result.json',resultBytes),row('measurement.claim.json',claimBytes)]};
  const file = name => name==='result.json' ? resultBytes : claimBytes;
  assert.deepEqual(assertReturnInventory(inventory,file),[resultBytes,claimBytes]);
  for (const mutate of [value=>value.files.reverse(), value=>{value.files[0].bytes++;},
    value=>{value.files[1].sha256='0'.repeat(64);}, value=>{value.files[1].path='private';},
    value=>{value.files[0]={name:'result.json',exists:false};}]) {
    const value = structuredClone(inventory);
    mutate(value);
    assert.throws(()=>assertReturnInventory(value,file));
  }
  assert.deepEqual(assertReturnInventory({...inventory,files:[inventory.files[0],{name:'measurement.claim.json',exists:false}]},file),[resultBytes,null]);
});

test('measurement receipt is a closed scalar schema and requires exact live and exited proofs', () => {
  const result = {schemaVersion:1,kind:'WB08_P2_EXIT_MEASUREMENT_RESULT',run,task,
    manifestSha256:pins.manifestSha256,authorizationSha256:pins.authorizationSha256,stageNonce:nonce,
    status:'OBSERVED',outcome:'PASS',measurements:1,maxMeasurements:1,sampleStarts:1,productStarts:0,uiaSamples:0,permits:0,
    claimUtc:'2026-11-19T08:50:00.0000000Z',warmupMs:55,warmupAcquirePinMs:4,warmupQueryMs:3,warmupOwnerMs:2,
    warmupWindowApiMs:1,warmupProviderMetadataMs:10,warmupExitProofMs:5,warmupReleaseTemporaryPinMs:2,
    warmupInternalTotalMs:49,baselineFrames:2,baselineReady:true,captureFrames:1,
    snapshotMs:3,pinMs:2,metadataMs:7,liveExitMs:1,liveUtcNowMs:0.1,frameMs:17,frameGuardMs:12,
    liveChecked:true,liveExited:false,liveCheckedUtc:'2026-11-19T08:50:00.0000010Z',
    stdinCloseWaitMs:3,exitedExitMs:1,exitedUtcNowMs:0.2,exitChecked:true,exited:true,
    exitUtc:'2026-11-19T08:50:00.0000021Z',checkedUtc:'2026-11-19T08:50:00.0000022Z',exactFiletimeUtc:true,
    sampleExited:true,cleanupVerified:true,remainingHandles:0,errorCode:null,errorStage:null,reasonCode:null,
    substageCode:null,operationCode:null,fieldCode:null,nativeReasonCode:null};
  assertMeasurement(result,pins,nonce);
  const claim = {schemaVersion:1,run,task,manifestSha256:pins.manifestSha256,authorizationSha256:pins.authorizationSha256,
    stageNonce:nonce,maxMeasurements:1,productStarts:0,uiaSamples:0,permits:0,utc:result.claimUtc};
  assertMeasurementClaim(claim,result);
  for (const patch of [{pid:1},{exception:'private'},{warmupExtraMs:0},{warmupMs:300.001},{metadataMs:100.001},{frameGuardMs:101},
    {warmupAcquirePinMs:-1},{warmupQueryMs:'3'},{warmupOwnerMs:NaN},{warmupWindowApiMs:Infinity},
    {warmupProviderMetadataMs:{value:10}},{warmupExitProofMs:null},{warmupInternalTotalMs:56},
    {snapshotMs:-1},{liveExited:true},{exitUtc:'2026-11-19T08:50:00.0000023Z'},{exitUtc:'2026-02-30T08:50:00.0000021Z'},
    {checkedUtc:'2026-11-19T08:50:00.000Z'},{checkedUtc:result.checkedUtc+'\n'},{exactFiletimeUtc:false},
    {remainingHandles:1},{permits:1},{reasonCode:'private'}]) {
    assert.throws(()=>assertMeasurement({...result,...patch},pins,nonce));
  }
  assert.throws(()=>assertMeasurementClaim({...claim,utc:result.exitUtc},result));
  assert.throws(()=>assertMeasurementClaim({...claim,extra:'private'},result));
  const failed = {...result,outcome:'FAIL',errorCode:'EXIT_PROOF_UNPROVEN',errorStage:'EXIT',reasonCode:'P2_PROVIDER_EXIT_UNAVAILABLE',
    substageCode:'PIN_PROOF',operationCode:'EXIT_PROOF',fieldCode:'PIN',nativeReasonCode:'P2_QUERY_PIN_TIMES_FAILED',
    exited:false,exitChecked:false,exactFiletimeUtc:false,exitUtc:null,checkedUtc:null};
  assertMeasurement(failed,pins,nonce);
  assert.throws(()=>assertMeasurement({...failed,nativeReasonCode:'process detail'},pins,nonce));
  const {warmupReleaseTemporaryPinMs: omitted,...incomplete} = result;
  assert.throws(()=>assertMeasurement(incomplete,pins,nonce),/EXIT_CLOSED_KEYS/u);
});

test('generated commands parse on PS5.1 and simulated cleanup exports, validates, then unregisters exactly once', t => {
  const directory = fixtureDirectory(t);
  fs.writeFileSync(path.join(directory,'result.json'),resultBytes);
  fs.writeFileSync(path.join(directory,'measurement.claim.json'),claimBytes);
  const cleanup = buildCleanupScript(spec.actionSha,sha(resultBytes),sha(claimBytes));
  const scripts = [spec.bootstrap,buildDispatchScript(pins,nonce,spec),buildStageCreate(pins,nonce),
    buildStageVerification(pins,nonce),buildReturnInventory(nonce).code,cleanup];
  const payload = {scripts,argument:spec.argument,task,directory,
    cleanup:cleanup.replace(guestRoot,()=>directory.replaceAll("'","''"))};
  const code = String.raw`
$ErrorActionPreference='Stop';[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true)
$fixture=[Console]::In.ReadToEnd()|ConvertFrom-Json
foreach($source in $fixture.scripts){
 $tokens=$null;$errors=$null
 $null=[Management.Automation.Language.Parser]::ParseInput($source,[ref]$tokens,[ref]$errors)
 if($errors.Count){throw $errors[0].Message}
}
$script:present=$true;$script:unregistered=0;$script:readback=0
$script:xml='<?xml version="1.0" encoding="UTF-16"?><Task><Fixture /></Task>'
function Get-ScheduledTask($TaskName,$TaskPath){
 if(!$TaskName){$script:readback++}
 if($script:present){[pscustomobject]@{TaskName=$fixture.task;TaskPath='\';State='Ready'
  Principal=@{RunLevel='Limited';LogonType='Interactive';UserId='小李'}
  Actions=@([pscustomobject]@{Execute='C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe';Arguments=$fixture.argument})}}
}
function Get-ScheduledTaskInfo($TaskName,$TaskPath){@{LastTaskResult=0}}
function Export-ScheduledTask($TaskName,$TaskPath){$script:xml}
function Unregister-ScheduledTask($TaskName,$TaskPath,[switch]$Confirm){
 if($TaskName-cne$fixture.task-or$TaskPath-cne'\'-or$Confirm-or
    [IO.File]::ReadAllText((Join-Path $fixture.directory 'task.xml'))-cne$script:xml){throw 'BAD_MOCK_UNREGISTER'}
 $script:present=$false;$script:unregistered++
}
$script:realArgument=$fixture.argument;$fixture.argument='wrong action'
try{& ([scriptblock]::Create($fixture.cleanup));throw 'ACTION_MUST_BLOCK'}catch{if($_.Exception.Message-cne'EXIT_ACTION_PIN'){throw}}
if($script:unregistered-or(Test-Path (Join-Path $fixture.directory 'task.xml'))){throw 'SIDE_EFFECT_BEFORE_PIN'}
$fixture.argument=$script:realArgument
& ([scriptblock]::Create($fixture.cleanup))
@{unregistered=$script:unregistered;readback=$script:readback}|ConvertTo-Json -Compress
`;
  const child = powershell(code,payload);
  assert.equal(child.status,0,child.error?.message ?? child.stderr);
  assert.deepEqual(JSON.parse(child.stdout),{unregistered:1,readback:1});
  const xml = fs.readFileSync(path.join(directory,'task.xml'));
  assert.deepEqual(xml.subarray(0,2),Buffer.from([0xff,0xfe]));
  assert.equal(xml.subarray(2).toString('utf16le'),'<?xml version="1.0" encoding="UTF-16"?><Task><Fixture /></Task>');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(directory,'cleanup.json'))),
    {run,task,remaining:false,xmlSha256:sha(xml),resultSha256:sha(resultBytes),taskArgumentSha256:spec.actionSha});
});
