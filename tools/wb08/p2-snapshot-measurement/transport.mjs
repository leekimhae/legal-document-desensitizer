import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {encodedCommand} from '../p2-fifth/transport.mjs';

export const run = 'p2-snapshot-measurement-20261119-03';
export const task = 'WB08-P2-SNAPSHOT-MEASUREMENT-20261119-03';
const currentIdentity = Object.freeze({run,task});
const guestRootFor = runId => 'C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\' + runId;
export const guestRoot = guestRootFor(run);
const account = 'DESKTOP-NTBK127\\小李';
const executable = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const session = 'C:\\VMs\\WB08-Acceptance-20261113\\guest-connection-session-20261113';
const sourceDir = path.dirname(fileURLToPath(import.meta.url));
const artifactRoot = path.resolve(sourceDir, '../../../artifacts/WB-08');
const hostRoot = path.join(artifactRoot, run);
const priorRun = 'p2-readiness-diag-20261119-10';
export const tenthRoot = path.join(artifactRoot, 'p2-tenth-20261119', priorRun);
const original02Root = path.join(artifactRoot, 'p2-snapshot-measurement-20261119-02');
const priorResultSha256 = 'a612ad9d33f820c9727026c6d75cbc1f9d524c585ab372016dca469bffdf0857';
const priorManifestSha256 = '3cf6c6ca970b7026e86235157e97216da7eb0d861641930f91dff598775c7713';
const priorCleanupSha256 = 'd91c50b92d0aa0117707fa748d09daa39bd3536f50e12eeed3189b455d9d23cf';
const original02Receipts = Object.freeze({
  'result.json':'a43bfa716c86e0145588b96f598512bb2556db0d47da1d7d8c1ae05904904259',
  'measurement.claim.json':'4f563824895b919c47742cae4c46affdbde16f20a48e6aa10f1af1b0e6d78c09',
  'cleanup.json':'6df586bbccb75fc2864d66f78af2aea41771b10ff14647f0c8df458e90e80037',
});
const reviewedSourcePins = Object.freeze({
  'snapshot-measurement.ps1':'12fce8f4064614bcc5feb66875091ba3feab7255ac6cbd6b9f46cb27c8711c5e',
  'recorder.ps1':'13aa309991b4214f90a3a45acd000244b77e2bb00e81890471ddf6f961604b3a',
  'runner.ps1':'b9ef4069bfa0bbba628be4973fb0d108edfac4250faf25c5c2503af2447baa9e',
});
const tenthNames = ['recorder.ps1','runner.ps1','provider.ps1','query-pin.cs','process-snapshot.cs','window-metadata.cs'];
export const toolNames = Object.freeze(['probe.ps1','snapshot-measurement.ps1',...tenthNames]);
const metadataNames = ['manifest.json','authorization.json','remote-root-proof.json'];
const resultNames = ['result.json','measurement.claim.json'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const q = value => "'" + value.replaceAll("'", "''") + "'";
const exactSha = value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);
const exactNonce = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(value);
const exactClaimTime = value => typeof value === 'string' &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{7}Z$/u.test(value) && Number.isFinite(Date.parse(value));
const jsonBytes = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const save = (file, value) => fs.writeFileSync(file, jsonBytes(value), {flag:'wx'});

function plainFile(file) {
  const stat = fs.lstatSync(file);
  assert.ok(stat.isFile() && !stat.isSymbolicLink(), 'P2_SNAPSHOT_FILE');
  for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
    const item = fs.lstatSync(dir);
    assert.ok(item.isDirectory() && !item.isSymbolicLink(), 'P2_SNAPSHOT_DIRECTORY');
    if (path.dirname(dir) === dir) break;
  }
  return fs.readFileSync(file);
}

function parse(bytes) {
  return JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes));
}

export function parseGuestJson(bytes) {
  const value = parse(bytes);
  // Guest receipt fields use fixed ASCII tokens. Reject duplicate keys and noncanonical scalar spellings.
  const compact = bytes.toString('utf8').replace(/"(?:[^"\\]|\\.)*"|\s+/gu, token => token.startsWith('"') ? token : '');
  assert.equal(compact, JSON.stringify(value), 'P2_SNAPSHOT_GUEST_JSON');
  return value;
}

function persist(file, bytes) {
  try { fs.writeFileSync(file, bytes, {flag:'wx'}); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    assert.ok(plainFile(file).equals(bytes), 'P2_SNAPSHOT_ARCHIVE_COLLISION');
  }
}

export function original10Gate(directory = tenthRoot) {
  const readPinned = (name, digest) => {
    const bytes = plainFile(path.join(directory, name));
    assert.equal(sha(bytes), digest, 'P2_SNAPSHOT_TENTH_PIN');
    return parse(bytes);
  };
  const result = readPinned('received/result.json', priorResultSha256);
  const manifest = readPinned('tools/manifest.json', priorManifestSha256);
  const closure = readPinned('received/completed-task-cleanup.json', priorCleanupSha256);
  assert.equal(result.run, priorRun);
  assert.equal(result.status, 'FAIL');
  assert.equal(result.starts, 1);
  assert.equal(result.samples, 0);
  assert.equal(result.recorder.failure.code, 'CAPTURE_UNPROVEN');
  assert.equal(result.recorder.failure.stage, 'SNAPSHOT');
  assert.equal(result.recorder.frameCount, 6);
  assert.equal(result.recorder.cleanup.verified, true);
  assert.equal(result.close.status, 'UNKNOWN');
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.kind, 'WB08_P2_TOOL_MANIFEST');
  assert.equal(manifest.run, priorRun);
  assert.equal(closure.run, priorRun);
  assert.equal(closure.task, 'WB08-P2-READINESS-DIAG-20261119-10');
  assert.equal(closure.status, 'COMPLETED_TASK_REMOVED');
  assert.equal(closure.remaining, false);
  assert.equal(closure.forceUsed, false);
  assert.equal(closure.originalResultSha256, priorResultSha256);
  assert.equal(closure.originalManifestSha256, priorManifestSha256);
  assert.equal(closure.productCloseSource, 'USER_REPORTED_NORMAL_CLOSE');
  assert.equal(closure.productStartsAdded, 0);
  assert.equal(closure.uiaSamplesAdded, 0);
  return Object.fromEntries(tenthNames.map(name => {
    const pin = manifest.files.find(file => file.name === name);
    const bytes = plainFile(path.join(directory,'tools',name));
    assert.deepEqual(pin, {name,bytes:bytes.length,sha256:sha(bytes)});
    return [name,bytes];
  }));
}

export function original02Gate(directory = original02Root) {
  for (const [name,digest] of Object.entries(original02Receipts)) {
    assert.equal(sha(plainFile(path.join(directory,'received',name))),digest,'P2_SNAPSHOT_02_PIN');
  }
}

export function sourceInputs() {
  const tenth = original10Gate();
  original02Gate();
  const inputs = {'probe.ps1':plainFile(path.join(sourceDir,'probe.ps1'))};
  for (const name of toolNames.slice(1)) {
    if (Object.hasOwn(reviewedSourcePins,name)) {
      const bytes = plainFile(path.join(sourceDir,'../p2-recorder',name));
      assert.equal(sha(bytes),reviewedSourcePins[name],'P2_SNAPSHOT_REVIEWED_PIN');
      inputs[name] = bytes;
    } else {
      inputs[name] = tenth[name];
    }
  }
  return inputs;
}

export function makeManifest(inputs) {
  return {schemaVersion:1,kind:'WB08_P2_SNAPSHOT_MEASUREMENT_MANIFEST',run,task,
    files:toolNames.map(name => ({name,bytes:inputs[name].length,sha256:sha(inputs[name])}))};
}

export function makeAuthorization(manifestSha256, {run,task} = currentIdentity) {
  assert.ok(exactSha(manifestSha256));
  return {schemaVersion:1,run,task,maxMeasurements:1,productStartsAllowed:0,uiaSamplesAllowed:0,permitAllowed:false,
    manifestSha256,priorResultSha256,priorManifestSha256,priorCleanupSha256};
}

export function assertAuthorization(auth, manifestSha256, identity = currentIdentity) {
  assert.deepEqual(auth,makeAuthorization(manifestSha256,identity));
}

function prepare(inputs, manifest) {
  const manifestBytes = jsonBytes(manifest);
  const digest = sha(manifestBytes);
  fs.mkdirSync(hostRoot);
  fs.writeFileSync(path.join(hostRoot,'.gitattributes'),'* -text\n',{flag:'wx'});
  const tools = path.join(hostRoot,'tools');
  fs.mkdirSync(tools);
  for (const name of toolNames) fs.writeFileSync(path.join(tools,name),inputs[name],{flag:'wx'});
  fs.writeFileSync(path.join(tools,'manifest.json'),manifestBytes,{flag:'wx'});
  save(path.join(hostRoot,'authorization.json'),makeAuthorization(digest));
  return {status:'SNAPSHOT_HOST_PREPARED',run,manifestSha256:digest};
}

function authorizedPins(inputs, expectedManifest) {
  const dir = path.join(hostRoot,'tools');
  const manifest = plainFile(path.join(dir,'manifest.json'));
  assert.deepEqual(parseGuestJson(manifest),expectedManifest);
  for (const name of toolNames) assert.ok(plainFile(path.join(dir,name)).equals(inputs[name]),'P2_SNAPSHOT_LOCAL_PIN');
  const auth = plainFile(path.join(hostRoot,'authorization.json'));
  const manifestSha256 = sha(manifest);
  assertAuthorization(parseGuestJson(auth),manifestSha256);
  return {manifestSha256,authorizationSha256:sha(auth),probeSha256:expectedManifest.files[0].sha256};
}

const prefixFor = root => "$ErrorActionPreference='Stop';$r=" + q(root) + ';';
const prefix = prefixFor(guestRoot);
const guestSha = "function Get-SnapshotDigest($p){$s=[IO.File]::OpenRead($p);try{$h=[Security.Cryptography.SHA256]::Create();" +
  "try{[BitConverter]::ToString($h.ComputeHash($s)).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}}finally{$s.Dispose()}};";
const guestPlain = "function Assert-SnapshotPlain($p){$i=Get-Item -LiteralPath $p -Force -ErrorAction Stop;while($i){if($i.Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'SNAPSHOT_REPARSE'};$i=if($i.PSIsContainer){$i.Parent}else{$i.Directory}}};";
const guestCreate = "function Write-SnapshotNew($p,[byte[]]$b){$s=[IO.File]::Open($p,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);try{$s.Write($b,0,$b.Length);$s.Flush($true)}finally{$s.Dispose()}};";
const guestJson = (name, value) => 'Write-SnapshotNew (Join-Path $r ' + q(name) + ') ([Text.UTF8Encoding]::new($false).GetBytes((' +
  value + '|ConvertTo-Json -Depth 8)));';

export function buildTaskSpec(manifestSha256, authorizationSha256, probeSha256, stageNonce, {run,task} = currentIdentity) {
  assert.ok([manifestSha256,authorizationSha256,probeSha256].every(exactSha) && exactNonce(stageNonce));
  const taskPrefix = prefixFor(guestRootFor(run));
  const bootstrap = taskPrefix +
    "try{$b=[IO.File]::ReadAllBytes((Join-Path $r 'probe.ps1'));$h=[Security.Cryptography.SHA256]::Create();" +
    "$d=[BitConverter]::ToString($h.ComputeHash($b)).Replace('-','');$h.Dispose();" +
    "if($d-ine" + q(probeSha256) + "){exit 1};" +
    "& ([scriptblock]::Create([Text.UTF8Encoding]::new($false,$true).GetString($b))) $r " +
    [manifestSha256,authorizationSha256,stageNonce].map(q).join(' ') +
    "}catch{exit 1}";
  const argument = '-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand ' + encodedCommand(bootstrap);
  const actionSha = sha(Buffer.from(argument));
  const dispatchScript = taskPrefix + '$n=' + q(task) + ';' +
    "if(@(Get-ScheduledTask -TaskPath '\\'|Where-Object TaskName -eq $n).Count){throw 'SNAPSHOT_TASK_COLLISION'};" +
    "if(Test-Path -LiteralPath (Join-Path $r 'measurement.claim.json')){throw 'SNAPSHOT_ALREADY_CLAIMED'};" +
    '$a=New-ScheduledTaskAction -Execute ' + q(executable) + ' -Argument ' + q(argument) + ';' +
    '$p=New-ScheduledTaskPrincipal -UserId ' + q(account) + ' -LogonType Interactive -RunLevel Limited;' +
    "$null=Register-ScheduledTask -TaskName $n -TaskPath '\\' -Action $a -Principal $p;" +
    "Start-ScheduledTask -TaskName $n -TaskPath '\\'";
  encodedCommand(dispatchScript);
  return {bootstrap,argument,actionSha,dispatch:dispatchScript};
}

function call(action, payload, label, allowedMissing = false) {
  const response = spawnSync('pwsh', [
    '-NoProfile','-File',path.join(session,'Invoke-GuestConnection.ps1'),
    '-Action',action,'-PayloadJson',JSON.stringify(payload),'-TimeoutSeconds','60',
  ], {encoding:'utf8',windowsHide:true,timeout:65000});
  let value;
  try { value = JSON.parse(response.stdout.replace(/^\uFEFF/u,'')); }
  catch { value = {ok:false}; }
  const missing = allowedMissing && value.error === 'VMWARE_COMMAND_FAILED' && value.data?.exitCode === -1 &&
    value.data?.output?.trim() === 'The file does not exist.';
  const expectedExit = action === 'run-guest' || action === 'file-exists' ? -1 : 0;
  const ok = response.status === 0 && value.ok === true && (value.data?.exitCode ?? expectedExit) === 0;
  save(path.join(hostRoot,'transport-' + label + '-' + randomUUID() + '.json'),{action,ok,missing:Boolean(missing)});
  if (missing) return false;
  assert.ok(ok,'P2_SNAPSHOT_BROKER_' + label);
  return true;
}

function remote(code, label) {
  call('run-guest',{arguments:['-NoProfile','-NonInteractive','-EncodedCommand',encodedCommand(code)],wait:true},label);
}

function stageFile(bytes, name) {
  const hostPath = path.join(session,'outbox',randomUUID() + '-snapshot-' + name);
  fs.writeFileSync(hostPath,bytes,{flag:'wx'});
  call('stage-file',{hostPath,guestPath:guestRoot+'\\'+name},'stage-'+name);
}

function fetchFile(name) {
  const hostPath = path.join(session,'inbox',randomUUID() + '-snapshot-' + name);
  call('fetch-file',{hostPath,guestPath:guestRoot+'\\'+name},'fetch-'+name);
  return plainFile(hostPath);
}

function guestExists(name) {
  return call('file-exists',{guestPath:guestRoot+'\\'+name},'exists-'+name,true);
}

const stageProof = (pins,nonce) => ({run,task,root:guestRoot,nonce,manifestSha256:pins.manifestSha256,
  authorizationSha256:pins.authorizationSha256});

export function buildStageVerification(pins, proofSha) {
  assert.ok([pins.manifestSha256,pins.authorizationSha256,proofSha].every(exactSha));
  return prefix + guestPlain + guestSha + "Assert-SnapshotPlain $r;$m=Join-Path $r 'manifest.json';$a=Join-Path $r 'authorization.json';" +
    "$p=Join-Path $r 'remote-root-proof.json';Assert-SnapshotPlain $m;Assert-SnapshotPlain $a;Assert-SnapshotPlain $p;" +
    'if((Get-SnapshotDigest $m)-cne' + q(pins.manifestSha256) + '-or(Get-SnapshotDigest $a)-cne' + q(pins.authorizationSha256) + '-or(Get-SnapshotDigest $p)-cne' +
    q(proofSha) + "){throw 'SNAPSHOT_STAGE_PIN'};" +
    "$rows=([IO.File]::ReadAllText($m)|ConvertFrom-Json).files;$names=@($rows.name)+@('manifest.json','authorization.json','remote-root-proof.json');" +
    "$i=@(Get-ChildItem -LiteralPath $r -Force);if($i.Count-ne$names.Count-or@($i|Where-Object{$_.PSIsContainer-or$_.Name-cnotin$names}).Count){throw 'SNAPSHOT_STAGE_FILES'};" +
    "foreach($f in $rows){$p=Join-Path $r $f.name;Assert-SnapshotPlain $p;if((Get-Item -LiteralPath $p).Length-ne$f.bytes-or(Get-SnapshotDigest $p)-cne$f.sha256){throw 'SNAPSHOT_MEMBER_PIN'}}";
}

export function buildStageCreate(pins, nonce) {
  assert.ok([pins.manifestSha256,pins.authorizationSha256].every(exactSha) && exactNonce(nonce));
  const proofBytes = jsonBytes(stageProof(pins,nonce));
  return prefix + guestPlain + guestCreate +
    "Assert-SnapshotPlain ([IO.Path]::GetDirectoryName($r));if(Test-Path -LiteralPath $r){throw 'SNAPSHOT_ROOT_COLLISION'};" +
    '$null=New-Item -ItemType Directory -Path $r;' +
    "Write-SnapshotNew (Join-Path $r 'remote-root-proof.json') ([Convert]::FromBase64String(" + q(proofBytes.toString('base64')) + '))';
}

function stage(pins) {
  const nonce = randomUUID();
  const proof = stageProof(pins,nonce);
  const proofBytes = jsonBytes(proof);
  const create = buildStageCreate(pins,nonce);
  const verify = buildStageVerification(pins,sha(proofBytes));
  encodedCommand(create);
  encodedCommand(verify);
  save(path.join(hostRoot,'stage.claim.json'),proof);
  remote(create,'create-root');
  const returnedProof = fetchFile('remote-root-proof.json');
  assert.ok(returnedProof.equals(proofBytes),'P2_SNAPSHOT_REMOTE_PROOF');
  persist(path.join(hostRoot,'remote-root-proof.json'),returnedProof);
  for (const name of [...toolNames,'manifest.json']) stageFile(plainFile(path.join(hostRoot,'tools',name)),name);
  stageFile(plainFile(path.join(hostRoot,'authorization.json')),'authorization.json');
  remote(verify,'verify-stage');
  save(path.join(hostRoot,'stage-complete.json'),{...proof,proofSha256:sha(proofBytes),files:toolNames.length+metadataNames.length});
  return {status:'SNAPSHOT_STAGED',run,manifestSha256:pins.manifestSha256};
}

function stagedBinding(pins) {
  const proof = parseGuestJson(plainFile(path.join(hostRoot,'stage.claim.json')));
  assert.ok(exactNonce(proof.nonce));
  assert.deepEqual(proof,stageProof(pins,proof.nonce));
  const remoteProof = plainFile(path.join(hostRoot,'remote-root-proof.json'));
  assert.ok(remoteProof.equals(jsonBytes(proof)));
  const proofSha = sha(remoteProof);
  assert.deepEqual(parseGuestJson(plainFile(path.join(hostRoot,'stage-complete.json'))),
    {...proof,proofSha256:proofSha,files:toolNames.length+metadataNames.length});
  return {proofSha,nonce:proof.nonce,spec:buildTaskSpec(pins.manifestSha256,pins.authorizationSha256,pins.probeSha256,proof.nonce)};
}

const dispatchClaim = (pins,binding) => ({run,task,manifestSha256:pins.manifestSha256,
  authorizationSha256:pins.authorizationSha256,stageNonce:binding.nonce,taskArgumentSha256:binding.spec.actionSha});

function dispatch(pins) {
  const binding = stagedBinding(pins);
  save(path.join(hostRoot,'dispatch.claim.json'),dispatchClaim(pins,binding));
  remote(buildStageVerification(pins,binding.proofSha),'verify-dispatch');
  remote(binding.spec.dispatch,'dispatch');
  return {status:'SNAPSHOT_TASK_DISPATCHED',run,task,maxMeasurements:1};
}

function dispatchedBinding(pins) {
  const binding = stagedBinding(pins);
  assert.deepEqual(parseGuestJson(plainFile(path.join(hostRoot,'dispatch.claim.json'))),dispatchClaim(pins,binding));
  return binding;
}

const reasons = ['ROW_INVALID','KNOWN_IDENTITY_DRIFT','CAPTURE_DEADLINE','FRAME_LIMIT','POLL_LAGGED+ENTRY','CALL_LAGGED',
  'SNAPSHOT_INCOMPLETE','POLL_LAGGED+RETURN','CLOCK_INVALID','OTHER_UNPROVEN','NOT_REPRODUCED'];
const phases = ['BASELINE','READY_REFRESH','CAPTURE'];
const checkNames = ['TICK_END','SOURCE_PRECHECK','SOURCE_RETURN','CALL_LIMIT','FRAME_ENTRY','ENTRY_GAP','FRAME_LIMIT',
  'RETURN_GAP','BOOKED','ROWS_START','ROWS_END','FRAME_END','READY_FRESHNESS'];
const frameTimes = ['entryMs','previousLastFrameMs','entryGapMs','sourceStartedMs','sourceReturnedMs',
  'sourceElapsedMs','returnGapMs','bookedMs','rowStartMs','rowEndMs','rowFailureMs','frameEndMs'];

function shape(value, keys) {
  assert.ok(value !== null && typeof value === 'object' && !Array.isArray(value),'P2_SNAPSHOT_OBJECT');
  assert.deepEqual(Object.keys(value).sort(),[...keys].sort(),'P2_SNAPSHOT_KEYS');
}

const integer = (n,min=0,max=Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(n) && n>=min && n<=max;
const time = n => n === null || integer(n);
const rowReason = code => code === null || reasons.includes(code);

function assertReport(value) {
  shape(value,['schemaVersion','reasonCode','captureStartMs','captureDeadlineMs','lastFrameMs','productStarts','uiaSamples',
    'cleanupVerified','frames','budgetChecks']);
  assert.equal(value.schemaVersion,1);
  assert.equal(value.productStarts,0);
  assert.equal(value.uiaSamples,0);
  assert.equal(typeof value.cleanupVerified,'boolean');
  assert.ok(reasons.includes(value.reasonCode));
  assert.ok([value.captureStartMs,value.captureDeadlineMs,value.lastFrameMs].every(time));
  assert.equal(value.captureDeadlineMs,value.captureStartMs===null ? null : value.captureStartMs+1500);
  assert.ok(Array.isArray(value.frames) && value.frames.length<=7);
  assert.ok(Array.isArray(value.budgetChecks) && value.budgetChecks.length<=128);
  for (const [i,frame] of value.frames.entries()) {
    shape(frame,['sequence','phase','baselineRowAllowanceMs','sourceCalled','sourceReturned','rowFailureIndex','reasonCode',...frameTimes]);
    assert.equal(frame.sequence,i+1);
    assert.equal(frame.phase,i<2 ? 'BASELINE' : i===2 ? 'READY_REFRESH' : 'CAPTURE');
    assert.ok(integer(frame.baselineRowAllowanceMs,0,74));
    assert.ok(frame.rowFailureIndex===null || integer(frame.rowFailureIndex,1));
    assert.ok(rowReason(frame.reasonCode));
    assert.ok(frameTimes.every(key=>time(frame[key])));
    assert.equal(typeof frame.sourceCalled,'boolean');
    assert.equal(typeof frame.sourceReturned,'boolean');
    assert.equal(frame.sourceCalled,frame.sourceStartedMs!==null);
    if (frame.sourceReturned) assert.equal(frame.sourceCalled,true);
    else assert.ok(frame.sourceReturnedMs===null && frame.sourceElapsedMs===null);
  }
  for (const check of value.budgetChecks) {
    shape(check,['frameSequence','phase','check','reasonCode','atMs','lastFrameMs','elapsedCaptureMs','sinceLastFrameMs']);
    assert.ok(check.frameSequence===null || integer(check.frameSequence,1,value.frames.length));
    assert.ok(phases.includes(check.phase) && checkNames.includes(check.check) && rowReason(check.reasonCode));
    assert.ok(integer(check.atMs) && [check.lastFrameMs,check.elapsedCaptureMs,check.sinceLastFrameMs].every(time));
  }
  if (value.reasonCode==='NOT_REPRODUCED') assert.ok(value.cleanupVerified && value.frames.length===7);
}

export function assertMeasurement(result, pins, stageNonce, {run,task} = currentIdentity) {
  shape(result,['schemaVersion','kind','run','task','manifestSha256','authorizationSha256','stageNonce','status','gateCode',
    'measurements','maxMeasurements','productStarts','uiaSamples','permits','cleanupVerified','measurement','claimUtc']);
  assert.equal(result.schemaVersion,1);
  assert.equal(result.kind,'WB08_P2_SNAPSHOT_MEASUREMENT_RESULT');
  assert.equal(result.run,run);
  assert.equal(result.task,task);
  assert.ok(exactSha(result.manifestSha256) && exactSha(result.authorizationSha256) && exactNonce(result.stageNonce));
  assert.equal(result.manifestSha256,pins.manifestSha256);
  assert.equal(result.authorizationSha256,pins.authorizationSha256);
  assert.equal(result.stageNonce,stageNonce);
  assert.equal(result.maxMeasurements,1);
  assert.equal(result.productStarts,0);
  assert.equal(result.uiaSamples,0);
  assert.equal(result.permits,0);
  assert.ok(result.measurements===0 || result.measurements===1);
  if (result.measurements===0) {
    assert.equal(result.status,'BLOCKED');
    assert.ok(['CONTEXT_UNPROVEN','OFFLINE_UNPROVEN'].includes(result.gateCode));
    assert.equal(result.cleanupVerified,false);
    assert.equal(result.measurement,null);
    assert.equal(result.claimUtc,null);
  } else {
    assert.ok(exactClaimTime(result.claimUtc));
    if (result.measurement===null) {
      assert.equal(result.gateCode,'MEASUREMENT_UNPROVEN');
      assert.equal(result.cleanupVerified,false);
    } else {
      assert.equal(result.gateCode,null);
      assertReport(result.measurement);
      assert.equal(result.cleanupVerified,result.measurement.cleanupVerified);
    }
    assert.equal(result.status,result.cleanupVerified ? 'OBSERVED' : 'CLEANUP_ERROR');
  }
  return result;
}

export function assertMeasurementClaim(claim, result, {run,task} = currentIdentity) {
  if (result.measurements===0) assert.equal(claim,null);
  else assert.deepEqual(claim,{schemaVersion:1,run,task,manifestSha256:result.manifestSha256,
    authorizationSha256:result.authorizationSha256,stageNonce:result.stageNonce,maxMeasurements:1,
    productStarts:0,uiaSamples:0,permits:0,utc:result.claimUtc});
}

function readReturned(resultBytes, claimBytes, pins, binding) {
  const result = assertMeasurement(parseGuestJson(resultBytes),pins,binding.nonce);
  assertMeasurementClaim(claimBytes===null ? null : parseGuestJson(claimBytes),result);
  return result;
}

export function buildReturnInventory(nonce) {
  assert.ok(exactNonce(nonce));
  const name = 'return-inventory-' + nonce + '.json';
  const code = prefix + guestPlain + guestSha + guestCreate + 'Assert-SnapshotPlain $r;' +
    '$rows=@(foreach($name in @(' + resultNames.map(q).join(',') + ')){' +
    '$p=Join-Path $r $name;if(Test-Path -LiteralPath $p){Assert-SnapshotPlain $p;$i=Get-Item -LiteralPath $p;' +
    "if($i.PSIsContainer-or$i.Length-le0-or$i.Length-gt131072){throw 'SNAPSHOT_RETURN_FILE'};" +
    '[ordered]@{name=$name;exists=$true;bytes=$i.Length;sha256=(Get-SnapshotDigest $p)}}else{[ordered]@{name=$name;exists=$false}}});' +
    guestJson(name,'[ordered]@{run='+q(run)+';files=$rows}');
  return {name,code};
}

function collect(pins) {
  const binding = dispatchedBinding(pins);
  if (!guestExists('result.json')) return {status:'SNAPSHOT_RESULT_PENDING',run};
  const inventorySpec = buildReturnInventory(randomUUID());
  remote(inventorySpec.code,'list-return');
  const inventoryBytes = fetchFile(inventorySpec.name);
  const inventory = parseGuestJson(inventoryBytes);
  shape(inventory,['run','files']);
  assert.equal(inventory.run,run);
  assert.deepEqual(inventory.files.map(row=>row.name),resultNames);
  const [resultBytes,claimBytes] = inventory.files.map(row => {
    if (row.exists===false) {
      shape(row,['name','exists']);
      return null;
    }
    shape(row,['name','exists','sha256','bytes']);
    assert.equal(row.exists,true);
    assert.ok(exactSha(row.sha256) && integer(row.bytes,1,131072));
    const bytes = fetchFile(row.name);
    assert.equal(bytes.length,row.bytes);
    assert.equal(sha(bytes),row.sha256);
    return bytes;
  });
  assert.ok(resultBytes);
  const result = readReturned(resultBytes,claimBytes,pins,binding);
  const received = path.join(hostRoot,'received');
  if (!fs.existsSync(received)) fs.mkdirSync(received);
  const dir = fs.lstatSync(received);
  assert.ok(dir.isDirectory() && !dir.isSymbolicLink());
  if (claimBytes!==null) persist(path.join(received,'measurement.claim.json'),claimBytes);
  else assert.ok(!fs.existsSync(path.join(received,'measurement.claim.json')));
  persist(path.join(received,'result.json'),resultBytes);
  persist(path.join(received,inventorySpec.name),inventoryBytes);
  return {status:'SNAPSHOT_RESULT_VERIFIED',run,resultStatus:result.status,measurements:result.measurements,
    cleanupVerified:result.cleanupVerified};
}

export function buildCleanupScript(actionSha, resultSha, claimSha) {
  assert.ok(exactSha(actionSha) && exactSha(resultSha) && (claimSha===null || exactSha(claimSha)));
  const pinClaim = claimSha===null
    ? "if(Test-Path -LiteralPath $c){throw 'SNAPSHOT_UNEXPECTED_CLAIM'};"
    : 'Assert-SnapshotPlain $c;if((Get-SnapshotDigest $c)-cne' + q(claimSha) + "){throw 'SNAPSHOT_CLAIM_PIN'};";
  return prefix + guestPlain + guestSha + guestCreate + '$n=' + q(task) + ';Assert-SnapshotPlain $r;' +
    "$p=Join-Path $r 'result.json';Assert-SnapshotPlain $p;if((Get-SnapshotDigest $p)-cne" + q(resultSha) + "){throw 'SNAPSHOT_RESULT_PIN'};" +
    "$c=Join-Path $r 'measurement.claim.json';" + pinClaim +
    "$t=Get-ScheduledTask -TaskName $n -TaskPath '\\';$i=Get-ScheduledTaskInfo -TaskName $n -TaskPath '\\';" +
    "if($t.TaskName-cne$n-or$t.TaskPath-cne'\\'-or$t.State-ne'Ready'-or$i.LastTaskResult-ne0-or" +
    "$t.Principal.RunLevel-ne'Limited'-or$t.Principal.LogonType-ne'Interactive'-or" +
    "$t.Principal.UserId-notin@(" + [account,'小李','S-1-5-21-2495684262-3924623351-999977332-1001'].map(q).join(',') + ')-or' +
    '$t.Actions.Count-ne1-or$t.Actions[0].Execute-ine' + q(executable) + "){throw 'SNAPSHOT_CLEANUP_BINDING'};" +
    '$h=[Security.Cryptography.SHA256]::Create();try{$a=[Text.Encoding]::UTF8.GetBytes($t.Actions[0].Arguments);' +
    "$d=[BitConverter]::ToString($h.ComputeHash($a)).Replace('-','').ToLowerInvariant();if($d-cne" + q(actionSha) +
    "){throw 'SNAPSHOT_ACTION_PIN'};$xml=Export-ScheduledTask -TaskName $n -TaskPath '\\';" +
    "$b=[Text.UTF8Encoding]::new($false).GetBytes($xml);$x=[BitConverter]::ToString($h.ComputeHash($b)).Replace('-','').ToLowerInvariant()}" +
    "finally{$h.Dispose()};$p=Join-Path $r 'task.xml';if(!(Test-Path -LiteralPath $p)){Write-SnapshotNew $p $b};Assert-SnapshotPlain $p;" +
    "if((Get-SnapshotDigest $p)-cne$x){throw 'SNAPSHOT_XML_PIN'};" +
    "Unregister-ScheduledTask -TaskName $n -TaskPath '\\' -Confirm:$false;" +
    "if(@(Get-ScheduledTask -TaskPath '\\'|Where-Object TaskName -eq $n).Count){throw 'SNAPSHOT_TASK_REMAINING'};" +
    guestJson('cleanup.json','[ordered]@{run='+q(run)+';task=$n;remaining=$false;xmlSha256=$x;resultSha256='+q(resultSha)+
      ';taskArgumentSha256='+q(actionSha)+'}');
}

function cleanup(pins) {
  const binding = dispatchedBinding(pins);
  const received = path.join(hostRoot,'received');
  const resultBytes = plainFile(path.join(received,'result.json'));
  const claimFile = path.join(received,'measurement.claim.json');
  const claimBytes = fs.existsSync(claimFile) ? plainFile(claimFile) : null;
  const result = readReturned(resultBytes,claimBytes,pins,binding);
  assert.ok(result.cleanupVerified || result.measurements===0,'P2_SNAPSHOT_RESOURCES_UNVERIFIED');
  const resultSha = sha(resultBytes);
  const actionSha = binding.spec.actionSha;
  if (!guestExists('cleanup.json')) {
    const name = 'cleanup-task.ps1';
    const script = Buffer.from(buildCleanupScript(actionSha,resultSha,claimBytes===null ? null : sha(claimBytes)));
    persist(path.join(hostRoot,name),script);
    if (!guestExists(name)) stageFile(script,name);
    const bootstrap = prefix + guestPlain +
      'Assert-SnapshotPlain $r;$p=Join-Path $r ' + q(name) + ';Assert-SnapshotPlain $p;$b=[IO.File]::ReadAllBytes($p);' +
      "$h=[Security.Cryptography.SHA256]::Create();try{$d=[BitConverter]::ToString($h.ComputeHash($b)).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()};" +
      'if($d-cne' + q(sha(script)) + "){throw 'SNAPSHOT_CLEANUP_PIN'};& ([scriptblock]::Create([Text.UTF8Encoding]::new($false,$true).GetString($b)))";
    remote(bootstrap,'cleanup');
  }
  const receiptBytes = fetchFile('cleanup.json');
  const xmlBytes = fetchFile('task.xml');
  const receipt = parseGuestJson(receiptBytes);
  assert.deepEqual(receipt,{run,task,remaining:false,xmlSha256:sha(xmlBytes),resultSha256:resultSha,taskArgumentSha256:actionSha});
  persist(path.join(received,'task.xml'),xmlBytes);
  persist(path.join(received,'cleanup.json'),receiptBytes);
  return receipt;
}

if (process.argv[1] && fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))) {
  const actions = {stage,dispatch,collect,cleanup};
  const name = process.argv[2];
  try {
    assert.ok(process.argv.length===3 && (name==='prepare' || Object.hasOwn(actions,name)));
    const inputs = sourceInputs();
    const manifest = makeManifest(inputs);
    const output = name==='prepare' ? prepare(inputs,manifest) : actions[name](authorizedPins(inputs,manifest));
    console.log(JSON.stringify(output));
  } catch {
    console.error('P2_SNAPSHOT_TRANSPORT_BLOCKED');
    process.exitCode = 1;
  }
}
