import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {encodedCommand} from '../p2-fifth/transport.mjs';

export const run = 'p2-exit-measurement-20261119-03';
export const task = 'WB08-P2-EXIT-MEASUREMENT-20261119-03';
export const guestRoot = 'C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\' + run;
export const reviewedCommit = '4b2848b05a83c6e992fabaae12911f0b9d4ef3bb';
const probePin = '93f1a0bb439091150a9f85a5adaef25cfe81846446ee14a3c20bdd13e47c8fc5';
export const reviewedSourcePins = Object.freeze({
  'recorder.ps1':'d56304b5a3d2f58da61ed158ded2b45a92f50c8bbe62945eddf2749328cdf924',
  'runner.ps1':'b9ef4069bfa0bbba628be4973fb0d108edfac4250faf25c5c2503af2447baa9e',
  'provider.ps1':'c195f08736de2bed65e1aff017e3c749caf7a0ed78ed9293c4349b82d1ad2430',
  'query-pin.cs':'f4bbfa076e673c4b8ad2ebb83daef19b9ac722c760da36107ae0f7659adacd10',
  'process-snapshot.cs':'f1db60b92a4071585863fff7a1bc3a2431c6dfc6ca75fefdb943e9230a7e6a03',
  'window-metadata.cs':'4461e8efc27a9b7b09fb50f993196e31dfa75da63f9df1c7397bb82b19ae33ac',
});
export const toolNames = Object.freeze(['probe.ps1', ...Object.keys(reviewedSourcePins)]);
const here = fileURLToPath(import.meta.url);
const sourceDir = path.dirname(here);
const artifactRoot = path.resolve(sourceDir,'../../../artifacts/WB-08');
const hostRoot = path.join(artifactRoot,run);
export const twelfthRoot = path.join(artifactRoot,'p2-twelfth-20261119');
const priorRun = 'p2-readiness-diag-20261119-12';
const priorTask = 'WB08-P2-READINESS-DIAG-20261119-12';
const priorResult = priorRun+'/received/result.json';
const priorManifest = priorRun+'/tools/manifest.json';
const priorCleanup = priorRun+'/received/completed-task-cleanup.json';
const priorManualClose = 'manual-close-confirmation.json';
export const priorFiles = Object.freeze({
  [priorResult]:'055b1d3de8063057a9677e4e9a3d454c688916d824512e31b3db7c5b29eb0711',
  [priorManifest]:'f48f348047619757d7edcc05c129d4f9736c26d945749e41ccbd3a84cfbe3db3',
  [priorCleanup]:'e82a1cab8f93d7cdabe2226867be9b88577b94fbdc2b7c52e3d848ed8c3437dc',
  [priorManualClose]:'63cba035ea3a7c6bd1cf017531fa5e2136424362aba0f2b9f2cf3ef04e7ab644',
});
const firstExitRun = 'p2-exit-measurement-20261119-01';
const firstExitTask = 'WB08-P2-EXIT-MEASUREMENT-20261119-01';
const secondExitRun = 'p2-exit-measurement-20261119-02';
const secondExitTask = 'WB08-P2-EXIT-MEASUREMENT-20261119-02';
const exitResult = 'received/result.json';
const exitClaim = 'received/measurement.claim.json';
const exitCleanup = 'received/cleanup.json';
export const firstExitRoot = path.join(artifactRoot,firstExitRun);
export const firstExitFiles = Object.freeze({
  [exitResult]:'544337f7ac2210019241962c396888555e9185a1bdf0a008ba7c10e7c60c43f1',
  [exitClaim]:'ed455c29d443efc42fef2be575e88338fdfbfaf539f9743ddc8b0193916d8e8d',
  [exitCleanup]:'e0a35aa8a4fb4c3e0ce5b57d0559ab29452263d4dd5ec7b2d19012deac6a4cf2',
});
export const secondExitRoot = path.join(artifactRoot,secondExitRun);
export const secondExitFiles = Object.freeze({
  [exitResult]:'00350378a8618a6ba89f4f80108dc98d50530c9313302b9751c13e58b1704190',
  [exitClaim]:'ad8749ce93f7f7f0016b026a4f36eb2cbcc505eb667aeff060d88efc59425002',
  [exitCleanup]:'3ab5477c7b00ab999d5370e3c190d4585a543a0b8541daf1465ff1bdfc1388d2',
});

const account = 'DESKTOP-NTBK127\\小李';
const executable = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const session = 'C:\\VMs\\WB08-Acceptance-20261113\\guest-connection-session-20261113';
const returnNames = ['result.json','measurement.claim.json'];
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const q = value => "'" + value.replaceAll("'", "''") + "'";
const isSha = value => typeof value==='string' && value.length===64 && /^[0-9a-f]{64}$/u.test(value);
const isNonce = value => typeof value==='string' && value.length===36 && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(value);
const jsonBytes = value => Buffer.from(JSON.stringify(value,null,2)+'\n');
const parse = bytes => JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
const save = (file,value) => fs.writeFileSync(file,jsonBytes(value),{flag:'wx'});
const own = (object,key) => Object.hasOwn(object,key);

function plainFile(file) {
  const leaf = fs.lstatSync(file);
  assert.ok(leaf.isFile() && !leaf.isSymbolicLink() && leaf.nlink===1 && leaf.size>0 && leaf.size<=1048576,'EXIT_FILE');
  for (let dir=path.dirname(file); ; dir=path.dirname(dir)) {
    const item = fs.lstatSync(dir);
    assert.ok(item.isDirectory() && !item.isSymbolicLink(),'EXIT_DIRECTORY');
    if (dir===path.dirname(dir)) break;
  }
  return fs.readFileSync(file);
}

function persist(file,bytes) {
  try { fs.writeFileSync(file,bytes,{flag:'wx'}); }
  catch (error) {
    if (error.code!=='EEXIST') throw error;
    assert.ok(plainFile(file).equals(bytes),'EXIT_RETURN_COLLISION');
  }
}

function pinnedOriginals(directory,files,code) {
  return Object.fromEntries(Object.entries(files).map(([name,digest]) => {
    const bytes = plainFile(path.join(directory,name));
    assert.equal(sha(bytes),digest,code);
    return [name,parse(bytes)];
  }));
}

export function original12Gate(directory = twelfthRoot) {
  const originals = pinnedOriginals(directory,priorFiles,'EXIT_TWELFTH_PIN');
  const {[priorResult]:result,[priorManifest]:manifest,[priorCleanup]:cleanup,[priorManualClose]:close} = originals;
  assert.ok(result.run===priorRun && result.status==='FAIL' && result.starts===1 && result.samples===0 &&
    result.anchor===null && result.verdict===null && result.close.status==='UNKNOWN' && result.recorder.frameCount===8 &&
    result.recorder.failure.code==='CAPTURE_UNPROVEN' && result.recorder.failure.stage==='EXIT' && result.recorder.cleanup.verified===true);
  assert.ok(manifest.schemaVersion===1 && manifest.kind==='WB08_P2_TOOL_MANIFEST' && manifest.run===priorRun);
  assert.ok(cleanup.run===priorRun && cleanup.task===priorTask && cleanup.status==='COMPLETED_TASK_REMOVED' &&
    cleanup.remaining===false && cleanup.forceUsed===false && cleanup.originalResultSha256===priorFiles[priorResult] &&
    cleanup.originalManifestSha256===priorFiles[priorManifest] && cleanup.originalStatus===result.status &&
    cleanup.originalCloseStatus===result.close.status && cleanup.productCloseSource==='USER_REPORTED_NORMAL_CLOSE' &&
    cleanup.processExitVerified===false && cleanup.productStartsAdded===0 && cleanup.uiaSamplesAdded===0);
  assert.ok(close.run===priorRun && close.source==='USER_MESSAGE_THIS_TURN' && close.normalClosed===true &&
    close.originalCloseStatus===result.close.status && close.samePidStartExitVerified===false);
}

function archivedExitResult(directory,files,error,archivedRun,archivedTask) {
  const {[exitResult]:result,[exitClaim]:claim,[exitCleanup]:cleanup} = pinnedOriginals(directory,files,error);
  assert.ok(result.schemaVersion===1 && result.kind==='WB08_P2_EXIT_MEASUREMENT_RESULT' &&
    result.run===archivedRun && result.task===archivedTask && result.status==='OBSERVED' && result.outcome==='FAIL' &&
    result.measurements===1 && result.maxMeasurements===1 && result.cleanupVerified===true && result.remainingHandles===0);
  assert.deepEqual([result.productStarts,result.uiaSamples,result.permits],[0,0,0]);
  assert.ok(isSha(result.manifestSha256) && isSha(result.authorizationSha256) && isNonce(result.stageNonce) && utc(result.claimUtc));
  assert.deepEqual(claim,{schemaVersion:1,run:archivedRun,task:archivedTask,manifestSha256:result.manifestSha256,
    authorizationSha256:result.authorizationSha256,stageNonce:result.stageNonce,maxMeasurements:1,
    productStarts:0,uiaSamples:0,permits:0,utc:result.claimUtc});
  assert.ok(isSha(cleanup.xmlSha256) && isSha(cleanup.taskArgumentSha256));
  assert.deepEqual(cleanup,{run:archivedRun,task:archivedTask,remaining:false,xmlSha256:cleanup.xmlSha256,
    resultSha256:files[exitResult],taskArgumentSha256:cleanup.taskArgumentSha256});
  return result;
}

export function original01Gate(directory = firstExitRoot) {
  const result = archivedExitResult(directory,firstExitFiles,'EXIT_FIRST_EXIT_PIN',firstExitRun,firstExitTask);
  assert.deepEqual([result.sampleStarts,result.errorCode,result.errorStage,result.reasonCode],
    [0,'WARMUP_UNPROVEN','WARMUP','P2_PROVIDER_WARMUP_TOTAL_LAGGED']);
}

export function original02Gate(directory = secondExitRoot) {
  const result = archivedExitResult(directory,secondExitFiles,'EXIT_SECOND_EXIT_PIN',secondExitRun,secondExitTask);
  assert.deepEqual([result.sampleStarts,result.sampleExited,result.baselineReady,result.captureFrames,result.exactFiletimeUtc],
    [1,true,true,1,false]);
  assert.deepEqual([result.errorCode,result.errorStage,result.reasonCode,result.substageCode,result.operationCode,result.fieldCode],
    ['CAPTURE_UNPROVEN','EXIT','P2_RECORDER_POLL_LAGGED','CALL_POSTCHECK','UTC_NOW','CAPTURE_BUDGET']);
}

function reviewedBlob(revision, file, digest) {
  const blob = spawnSync('git',['cat-file','blob',revision+':'+file],{
    cwd:sourceDir,windowsHide:true,timeout:10000,
  });
  assert.equal(blob.status,0,'EXIT_REVIEWED_SOURCE_UNAVAILABLE');
  assert.equal(sha(blob.stdout),digest,'EXIT_REVIEWED_SOURCE_PIN');
  return blob.stdout;
}

export function sourceInputs() {
  original12Gate();
  original01Gate();
  original02Gate();
  const probe = plainFile(path.join(sourceDir,'probe.ps1'));
  assert.equal(sha(probe),probePin,'EXIT_PROBE_PIN');
  const inputs = {'probe.ps1':probe};
  for (const [name,digest] of Object.entries(reviewedSourcePins)) {
    inputs[name] = reviewedBlob(reviewedCommit,'tools/wb08/p2-recorder/'+name,digest);
  }
  return inputs;
}

export function makeManifest(inputs) {
  return {schemaVersion:1,kind:'WB08_P2_EXIT_MEASUREMENT_MANIFEST',run,task,reviewedCommit,
    files:toolNames.map(name=>({name,bytes:inputs[name].length,sha256:sha(inputs[name])}))};
}

export function makeAuthorization(manifestSha256) {
  assert.ok(isSha(manifestSha256));
  return {schemaVersion:1,run,task,maxMeasurements:1,productStartsAllowed:0,uiaSamplesAllowed:0,permitAllowed:false,
    manifestSha256,priorResultSha256:priorFiles[priorResult],priorManifestSha256:priorFiles[priorManifest],
    priorCleanupSha256:priorFiles[priorCleanup],priorManualCloseSha256:priorFiles[priorManualClose],
    firstExitResultSha256:firstExitFiles[exitResult],firstExitClaimSha256:firstExitFiles[exitClaim],
    firstExitCleanupSha256:firstExitFiles[exitCleanup],secondExitResultSha256:secondExitFiles[exitResult],
    secondExitClaimSha256:secondExitFiles[exitClaim],secondExitCleanupSha256:secondExitFiles[exitCleanup]};
}

export function assertAuthorization(auth,manifestSha256) {
  assert.deepEqual(auth,makeAuthorization(manifestSha256));
}

function prepare(inputs,manifest) {
  const bytes = jsonBytes(manifest);
  const manifestSha256 = sha(bytes);
  fs.mkdirSync(hostRoot);
  fs.writeFileSync(path.join(hostRoot,'.gitattributes'),'* -text\n',{flag:'wx'});
  const tools = path.join(hostRoot,'tools');
  fs.mkdirSync(tools);
  for (const name of toolNames) fs.writeFileSync(path.join(tools,name),inputs[name],{flag:'wx'});
  fs.writeFileSync(path.join(tools,'manifest.json'),bytes,{flag:'wx'});
  save(path.join(hostRoot,'authorization.json'),makeAuthorization(manifestSha256));
  return {status:'EXIT_HOST_PREPARED',run,manifestSha256};
}

function authorizedPins(inputs,manifest) {
  const tools = path.join(hostRoot,'tools');
  const bytes = plainFile(path.join(tools,'manifest.json'));
  assert.ok(bytes.equals(jsonBytes(manifest)),'EXIT_LOCAL_MANIFEST');
  for (const name of toolNames) assert.ok(plainFile(path.join(tools,name)).equals(inputs[name]),'EXIT_LOCAL_SOURCE');
  const auth = plainFile(path.join(hostRoot,'authorization.json'));
  const manifestSha256 = sha(bytes);
  assertAuthorization(parse(auth),manifestSha256);
  return {manifestSha256,authorizationSha256:sha(auth),probeSha256:manifest.files[0].sha256};
}

const prefix = "$ErrorActionPreference='Stop';$r="+q(guestRoot)+';';
const plain = "function Plain($p){$i=Get-Item -LiteralPath $p -Force;while($i){if($i.Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'EXIT_REPARSE'};$i=if($i.PSIsContainer){$i.Parent}else{$i.Directory}}};";
const digest = "function Digest($p){$s=[IO.File]::OpenRead($p);try{$h=[Security.Cryptography.SHA256]::Create();try{[BitConverter]::ToString($h.ComputeHash($s)).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}}finally{$s.Dispose()}};";
const createNew = "function NewFile($p,[byte[]]$b){$s=[IO.File]::Open($p,'CreateNew','Write','None');try{$s.Write($b,0,$b.Length);$s.Flush($true)}finally{$s.Dispose()}};";
const guestJson = (name,value) => 'NewFile (Join-Path $r '+q(name)+') ([Text.UTF8Encoding]::new($false).GetBytes(('+value+'|ConvertTo-Json -Depth 5)));';
const writeClaim = (name,claim) => 'NewFile (Join-Path $r '+q(name)+') ([Convert]::FromBase64String('+q(jsonBytes(claim).toString('base64'))+'));';

export function makeStageClaim(pins,nonce,root=guestRoot) {
  assert.ok(isSha(pins.manifestSha256) && isSha(pins.authorizationSha256) && isNonce(nonce));
  return {schemaVersion:1,run,task,root,nonce,manifestSha256:pins.manifestSha256,authorizationSha256:pins.authorizationSha256};
}

export function makeDispatchClaim(pins,stageNonce,taskArgumentSha256) {
  assert.ok(isSha(pins.manifestSha256) && isSha(pins.authorizationSha256) && isNonce(stageNonce) && isSha(taskArgumentSha256));
  return {schemaVersion:1,run,task,stageNonce,manifestSha256:pins.manifestSha256,authorizationSha256:pins.authorizationSha256,taskArgumentSha256};
}

export function buildTaskSpec(pins,nonce) {
  assert.ok([pins.manifestSha256,pins.authorizationSha256,pins.probeSha256].every(isSha) && isNonce(nonce));
  const bootstrap = prefix+"try{$b=[IO.File]::ReadAllBytes((Join-Path $r 'probe.ps1'));$h=[Security.Cryptography.SHA256]::Create();"+
    "$d=[BitConverter]::ToString($h.ComputeHash($b)).Replace('-','');$h.Dispose();if($d-ine"+q(pins.probeSha256)+
    "){exit 1};& ([scriptblock]::Create([Text.UTF8Encoding]::new($false,$true).GetString($b))) $r "+
    [pins.manifestSha256,pins.authorizationSha256,nonce].map(q).join(' ')+"}catch{exit 1}";
  const argument = '-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand '+encodedCommand(bootstrap);
  return {bootstrap,argument,actionSha:sha(Buffer.from(argument))};
}

export function buildStageCreate(pins,nonce) {
  return prefix+plain+createNew+
    "Plain ([IO.Path]::GetDirectoryName($r));if(Test-Path -LiteralPath $r){throw 'EXIT_ROOT_COLLISION'};"+
    '$null=New-Item -ItemType Directory -Path $r;'+writeClaim('stage.claim.json',makeStageClaim(pins,nonce));
}

export function buildStageVerification(pins,nonce) {
  const proofSha = sha(jsonBytes(makeStageClaim(pins,nonce)));
  return prefix+plain+digest+"Plain $r;$m=Join-Path $r 'manifest.json';$a=Join-Path $r 'authorization.json';"+
    "$p=Join-Path $r 'stage.claim.json';Plain $m;Plain $a;Plain $p;"+
    'if((Digest $m)-cne'+q(pins.manifestSha256)+'-or(Digest $a)-cne'+q(pins.authorizationSha256)+'-or(Digest $p)-cne'+q(proofSha)+
    "){throw 'EXIT_STAGE_PIN'};"+
    "$rows=([IO.File]::ReadAllText($m)|ConvertFrom-Json).files;$names=@($rows.name)+@('manifest.json','authorization.json','stage.claim.json');"+
    "$i=@(Get-ChildItem -LiteralPath $r -Force);if($i.Count-ne$names.Count-or@($i|Where-Object{$_.PSIsContainer-or$_.Name-cnotin$names}).Count){throw 'EXIT_STAGE_FILES'};"+
    "foreach($f in $rows){$p=Join-Path $r $f.name;Plain $p;if((Get-Item -LiteralPath $p).Length-ne$f.bytes-or(Digest $p)-cne$f.sha256){throw 'EXIT_MEMBER_PIN'}}";
}

export function buildDispatchScript(pins,nonce,spec=buildTaskSpec(pins,nonce)) {
  assert.deepEqual(spec,buildTaskSpec(pins,nonce));
  return prefix+'$n='+q(task)+';'+
    "if(!(Test-Path -LiteralPath (Join-Path $r 'dispatch.claim.json') -PathType Leaf)-or(Test-Path -LiteralPath (Join-Path $r 'measurement.claim.json'))){throw 'EXIT_DISPATCH_CLAIM'};"+
    "if(@(Get-ScheduledTask -TaskPath '\\'|Where-Object TaskName -eq $n).Count){throw 'EXIT_TASK_COLLISION'};"+
    '$a=New-ScheduledTaskAction -Execute '+q(executable)+' -Argument '+q(spec.argument)+';'+
    '$p=New-ScheduledTaskPrincipal -UserId '+q(account)+' -LogonType Interactive -RunLevel Limited;'+
    "$null=Register-ScheduledTask -TaskName $n -TaskPath '\\' -Action $a -Principal $p;Start-ScheduledTask -TaskName $n -TaskPath '\\'";
}

function call(action,payload,label,allowMissing=false) {
  const response = spawnSync('pwsh',['-NoProfile','-File',path.join(session,'Invoke-GuestConnection.ps1'),
    '-Action',action,'-PayloadJson',JSON.stringify(payload),'-TimeoutSeconds','60'],
  {encoding:'utf8',windowsHide:true,timeout:65000});
  let value;
  try { value=JSON.parse(response.stdout.replace(/^\uFEFF/u,'')); }
  catch { value={ok:false}; }
  const missing = allowMissing && value.error==='VMWARE_COMMAND_FAILED' && value.data?.exitCode===-1 &&
    value.data?.output?.trim()==='The file does not exist.';
  const expected = ['run-guest','file-exists'].includes(action) ? -1 : 0;
  const ok = response.status===0 && value.ok===true && (value.data?.exitCode ?? expected)===0;
  save(path.join(hostRoot,'transport-'+label+'-'+randomUUID()+'.json'),{action,ok,missing:Boolean(missing)});
  if (missing) return false;
  assert.ok(ok,'EXIT_BROKER_'+label);
  return true;
}

function remote(code,label) {
  call('run-guest',{arguments:['-NoProfile','-NonInteractive','-EncodedCommand',encodedCommand(code)],wait:true},label);
}

function stageFile(bytes,name) {
  const hostPath = path.join(session,'outbox',randomUUID()+'-exit-'+name);
  fs.writeFileSync(hostPath,bytes,{flag:'wx'});
  call('stage-file',{hostPath,guestPath:guestRoot+'\\'+name},'stage-'+name);
}

function fetchFile(name) {
  const hostPath = path.join(session,'inbox',randomUUID()+'-exit-'+name);
  call('fetch-file',{hostPath,guestPath:guestRoot+'\\'+name},'fetch-'+name);
  return plainFile(hostPath);
}

const guestExists = name => call('file-exists',{guestPath:guestRoot+'\\'+name},'exists-'+name,true);

function stage(pins) {
  const nonce = randomUUID();
  const claim = makeStageClaim(pins,nonce);
  const create = buildStageCreate(pins,nonce);
  const verify = buildStageVerification(pins,nonce);
  for (const code of [create,verify]) encodedCommand(code);
  save(path.join(hostRoot,'stage.claim.json'),claim);
  remote(create,'create-root');
  assert.ok(fetchFile('stage.claim.json').equals(jsonBytes(claim)),'EXIT_STAGE_READBACK');
  for (const name of [...toolNames,'manifest.json']) stageFile(plainFile(path.join(hostRoot,'tools',name)),name);
  stageFile(plainFile(path.join(hostRoot,'authorization.json')),'authorization.json');
  remote(verify,'verify-stage');
  save(path.join(hostRoot,'stage-complete.json'),claim);
  return {status:'EXIT_STAGED',run,manifestSha256:pins.manifestSha256};
}

function stagedBinding(pins) {
  const claim = parse(plainFile(path.join(hostRoot,'stage.claim.json')));
  assert.deepEqual(claim,makeStageClaim(pins,claim.nonce));
  assert.deepEqual(parse(plainFile(path.join(hostRoot,'stage-complete.json'))),claim);
  return {nonce:claim.nonce,spec:buildTaskSpec(pins,claim.nonce)};
}

function dispatch(pins) {
  const {nonce,spec} = stagedBinding(pins);
  const claim = makeDispatchClaim(pins,nonce,spec.actionSha);
  const script = buildDispatchScript(pins,nonce,spec);
  const claimCode = prefix+plain+createNew+'Plain $r;'+writeClaim('dispatch.claim.json',claim);
  for (const code of [claimCode,script]) encodedCommand(code);
  save(path.join(hostRoot,'dispatch.claim.json'),claim);
  remote(buildStageVerification(pins,nonce),'verify-dispatch');
  remote(claimCode,'claim-dispatch');
  assert.ok(fetchFile('dispatch.claim.json').equals(jsonBytes(claim)),'EXIT_DISPATCH_READBACK');
  remote(script,'dispatch');
  return {status:'EXIT_TASK_DISPATCHED',run,task,maxMeasurements:1};
}

function dispatchedBinding(pins) {
  const binding = stagedBinding(pins);
  assert.deepEqual(parse(plainFile(path.join(hostRoot,'dispatch.claim.json'))),makeDispatchClaim(pins,binding.nonce,binding.spec.actionSha));
  return binding;
}

const bindingFields = ['schemaVersion','run','task','manifestSha256','authorizationSha256','stageNonce'];
const frameTimes = ['snapshotMs','pinMs','metadataMs','liveExitMs','liveUtcNowMs'];
const exitTimes = ['exitedExitMs','exitedUtcNowMs'];
const warmupTimes = ['warmupAcquirePinMs','warmupQueryMs','warmupOwnerMs','warmupWindowApiMs','warmupProviderMetadataMs',
  'warmupExitProofMs','warmupReleaseTemporaryPinMs','warmupInternalTotalMs'];
const timingFields = ['warmupMs',...warmupTimes,...frameTimes,'frameMs','frameGuardMs','stdinCloseWaitMs',...exitTimes];
const diagnostics = {
  errorCode:['CONTEXT_UNPROVEN','OFFLINE_UNPROVEN','NATIVE_SETUP_UNPROVEN','WARMUP_UNPROVEN','READINESS_UNPROVEN',
    'SAMPLE_START_UNPROVEN','CAPTURE_UNPROVEN','LIVE_PROOF_UNPROVEN','SAMPLE_EXIT_UNPROVEN','EXIT_PROOF_UNPROVEN','CLEANUP_UNPROVEN'],
  errorStage:['PREFLIGHT','SETUP','WARMUP','BASELINE','SAMPLE_START','SNAPSHOT','PIN','METADATA','EXIT','STDIN','CLEANUP'],
  reasonCode:['SOURCE_EXCEPTION','WARMUP_LIMIT','FRAME_LIMIT','RECORD_ORDER','PROOF_INVALID','SAMPLE_TIMEOUT',
    'P2_PROVIDER_WARMUP_CLOCK_INVALID','P2_PROVIDER_WARMUP_SOURCE_LAGGED','P2_PROVIDER_WARMUP_TOTAL_LAGGED',
    'P2_PROVIDER_WARMUP_EXIT_UNPROVEN','P2_RECORDER_CLOCK_INVALID','P2_RECORDER_PROVIDER_CONTRACT','P2_RECORDER_CALL_LAGGED',
    'P2_RECORDER_CAPTURE_DEADLINE','P2_RECORDER_POLL_LAGGED','P2_RECORDER_CAPABILITY_UNPROVEN','P2_RECORDER_SNAPSHOT_INCOMPLETE',
    'P2_RECORDER_ROW_INVALID','P2_RECORDER_PIN_IDENTITY_INVALID','P2_RECORDER_FRAME_LIMIT','P2_RECORDER_RECORD_LIMIT',
    'P2_RECORDER_EXIT_UNAVAILABLE','P2_PROVIDER_EXIT_CLOCK_INVALID','P2_PROVIDER_EXIT_FUTURE','P2_PROVIDER_EXIT_UNAVAILABLE',
    'P2_PROVIDER_PIN_REQUIRED','P2_PROVIDER_METADATA_INVALID','P2_PROVIDER_BIRTH_RACED','P2_PROVIDER_ROW_RACED',
    'P2_PROVIDER_WINDOW_RACED','P2_PROVIDER_ARGUMENTS_UNAVAILABLE','P2_PROVIDER_ROLE_UNAPPROVED','P2_RECORDER_PROPERTY_UNAVAILABLE',
    'P2_RECORDER_IDENTITY_INVALID','P2_RECORDER_SNAPSHOT_IDENTITY_RACED','P2_RECORDER_ROLE_INVALID'],
  substageCode:['CALL_PRECHECK','PROVIDER_CALL','CALL_POSTCHECK','PIN_PROOF','WALL_BRACKET','PROOF_VALIDATE','UTC_NOW','RECORD',
    'FRAME_POSTCHECK','SOURCE_QUERY','SOURCE_OWNER','SOURCE_SCHEMA','SOURCE_WINDOW','PROPERTY_READ','IDENTITY_BIND','ARGUMENT_ROLE','NODE_VALIDATE'],
  operationCode:['EXIT_PROOF','UTC_NOW'],
  fieldCode:['PROVIDER','CLOCK','CALL_DURATION','CAPTURE_BUDGET','PIN','CHECKED','EXITED','BIRTH_UTC','CHECKED_UTC','EXIT_UTC','UTC_NOW','RECORD',
    'BEFORE_CLOCK','AFTER_CLOCK','CLOCK_REVERSED','BEFORE_UTC','AFTER_UTC','UTC_REVERSED','UTC_DURATION','CLOCK_DRIFT','CHECKED_AFTER_NOW',
    'CHECKED_BEFORE_BIRTH','EXIT_BEFORE_BIRTH','EXIT_AFTER_CHECK','QUERY_ROWS','OWNER_STATUS','OWNER_DOMAIN','OWNER_USER','PID','PARENT_PID',
    'SESSION','ACCOUNT','EXE','ARGUMENT_TEXT','HWND','VISIBLE','WINDOW_PID','DEPENDENCIES','IDENTITY','ROW_BINDING','WINDOW_API','ARGUMENT_KIND','ROLE'],
  nativeReasonCode:['P2_QUERY_PIN_NOT_HELD','P2_QUERY_PIN_WAIT_FAILED','P2_QUERY_PIN_WAIT_UNEXPECTED','P2_QUERY_PIN_TIMES_FAILED',
    'P2_QUERY_PIN_IDENTITY_CHANGED','P2_QUERY_PIN_EXIT_INVALID','P2_QUERY_PIN_API_FAILED'],
};
const proofFlags = ['liveChecked','liveExited','exitChecked','exited','exactFiletimeUtc'];
const utcFields = ['claimUtc','liveCheckedUtc','exitUtc','checkedUtc'];
const resultKeys = [...bindingFields,'kind','status','outcome','measurements','maxMeasurements','sampleStarts','productStarts',
  'uiaSamples','permits','baselineFrames','baselineReady','captureFrames','sampleExited','cleanupVerified','remainingHandles',
  ...timingFields,...proofFlags,...utcFields,...Object.keys(diagnostics)];

function shape(value,keys) {
  assert.ok(value && Object.getPrototypeOf(value)===Object.prototype,'EXIT_OBJECT');
  assert.deepEqual(Object.keys(value).sort(),[...keys].sort(),'EXIT_CLOSED_KEYS');
}

function utc(value) {
  if (typeof value!=='string' || value.length!==28 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}Z$/u.test(value) || value.startsWith('0000')) return false;
  const millis = value.slice(0,23)+'Z';
  const parsed = Date.parse(millis);
  return Number.isFinite(parsed) && new Date(parsed).toISOString()===millis;
}

export function assertMeasurement(result,pins,stageNonce) {
  shape(result,resultKeys);
  assert.ok(isSha(pins.manifestSha256) && isSha(pins.authorizationSha256) && isNonce(stageNonce));
  assert.deepEqual(bindingFields.map(key=>result[key]),[1,run,task,pins.manifestSha256,pins.authorizationSha256,stageNonce]);
  assert.equal(result.kind,'WB08_P2_EXIT_MEASUREMENT_RESULT');
  assert.deepEqual([result.maxMeasurements,result.productStarts,result.uiaSamples,result.permits],[1,0,0,0]);
  for (const key of timingFields) assert.ok(result[key]===null || (Number.isFinite(result[key]) && result[key]>=0 && result[key]<=600000),key);
  assert.ok(warmupTimes.every(key=>result[key]===null || result.warmupMs!==null));
  assert.ok(result.warmupInternalTotalMs===null || result.warmupInternalTotalMs<=result.warmupMs);
  for (const key of utcFields) assert.ok(result[key]===null || utc(result[key]),key);
  for (const key of [...proofFlags,'cleanupVerified','sampleExited','baselineReady']) assert.equal(typeof result[key],'boolean',key);
  for (const key of ['measurements','sampleStarts','captureFrames']) assert.ok([0,1].includes(result[key]),key);
  assert.ok([0,1,2].includes(result.baselineFrames));
  assert.ok(result.remainingHandles===null || (Number.isSafeInteger(result.remainingHandles) && result.remainingHandles>=0));
  for (const [key,values] of Object.entries(diagnostics)) assert.ok(result[key]===null || values.includes(result[key]),key);
  assert.ok(!result.operationCode || result.errorStage==='EXIT');
  assert.ok(!result.nativeReasonCode || (result.errorStage==='EXIT' && result.substageCode==='PIN_PROOF' && result.operationCode==='EXIT_PROOF'));
  assert.ok(!result.baselineReady || result.baselineFrames===2);
  assert.ok(!result.captureFrames || (result.baselineReady && result.sampleStarts===1));
  assert.ok(!result.sampleExited || result.sampleStarts===1);
  assert.ok(!result.liveExited || result.liveChecked);
  assert.equal(result.liveChecked,result.liveCheckedUtc!==null);
  assert.equal(result.exitChecked,result.checkedUtc!==null);
  assert.equal(result.exited,result.exitUtc!==null);
  assert.ok(!result.exited || result.exitChecked);
  assert.ok(!result.exactFiletimeUtc || result.exited);
  if (result.exitChecked) {
    assert.ok(result.liveChecked && !result.liveExited && result.sampleExited && result.liveCheckedUtc<=result.checkedUtc);
    if (result.exited) assert.ok(result.liveCheckedUtc<=result.exitUtc && result.exitUtc<=result.checkedUtc);
  }
  if (result.measurements===0) {
    assert.deepEqual([result.status,result.outcome,result.sampleStarts,result.baselineFrames,result.captureFrames,result.cleanupVerified,
      result.remainingHandles,result.errorStage],['BLOCKED',null,0,0,0,false,null,'PREFLIGHT']);
    assert.ok(['CONTEXT_UNPROVEN','OFFLINE_UNPROVEN'].includes(result.errorCode));
    assert.ok([...utcFields,...timingFields].every(key=>result[key]===null));
    assert.ok(Object.keys(diagnostics).slice(2).every(key=>result[key]===null));
    return result;
  }
  assert.ok(utc(result.claimUtc));
  assert.ok(!result.liveChecked || result.claimUtc<=result.liveCheckedUtc);
  assert.equal(result.status,result.cleanupVerified?'OBSERVED':'CLEANUP_ERROR');
  if (result.cleanupVerified) assert.ok(result.remainingHandles===0 && (result.sampleStarts===0 || result.sampleExited));
  if (result.outcome==='PASS') {
    assert.ok(result.cleanupVerified && result.sampleExited && result.baselineReady && result.captureFrames===1 && result.exactFiletimeUtc);
    assert.ok(Object.keys(diagnostics).every(key=>result[key]===null));
    assert.ok(timingFields.every(key=>result[key]!==null));
    assert.ok(result.warmupMs<=300 && [result.frameGuardMs,...frameTimes.map(key=>result[key]),...exitTimes.map(key=>result[key])].every(ms=>ms<=100));
    assert.ok(result.frameMs>=Math.max(...frameTimes.map(key=>result[key])));
  } else {
    assert.equal(result.outcome,'FAIL');
    assert.ok(result.errorCode && result.errorStage && result.errorStage!=='PREFLIGHT' && result.reasonCode);
    assert.ok(!['CONTEXT_UNPROVEN','OFFLINE_UNPROVEN'].includes(result.errorCode));
    if (result.reasonCode==='WARMUP_LIMIT') {
      assert.ok(result.errorStage==='WARMUP' && result.warmupMs>300 && warmupTimes.every(key=>result[key]!==null));
    }
  }
  return result;
}

export function assertMeasurementClaim(claim,result) {
  if (result.measurements===0) assert.equal(claim,null);
  else assert.deepEqual(claim,{schemaVersion:1,run,task,manifestSha256:result.manifestSha256,
    authorizationSha256:result.authorizationSha256,stageNonce:result.stageNonce,maxMeasurements:1,
    productStarts:0,uiaSamples:0,permits:0,utc:result.claimUtc});
}

function readReturned(resultBytes,claimBytes,pins,binding) {
  const result = assertMeasurement(parse(resultBytes),pins,binding.nonce);
  assertMeasurementClaim(claimBytes===null ? null : parse(claimBytes),result);
  return result;
}

export function buildReturnInventory(nonce) {
  assert.ok(isNonce(nonce));
  const name = 'return-inventory-'+nonce+'.json';
  const code = prefix+plain+digest+createNew+'Plain $r;'+
    '$rows=@(foreach($name in @('+returnNames.map(q).join(',')+')){'+
    '$p=Join-Path $r $name;if(Test-Path -LiteralPath $p){Plain $p;$i=Get-Item -LiteralPath $p;'+
    "if($i.PSIsContainer-or$i.Length-le0-or$i.Length-gt131072){throw 'EXIT_RETURN_FILE'};"+
    '[ordered]@{name=$name;exists=$true;bytes=$i.Length;sha256=(Digest $p)}}else{[ordered]@{name=$name;exists=$false}}});'+
    guestJson(name,'[ordered]@{run='+q(run)+';files=$rows}');
  return {name,code};
}

export function assertReturnInventory(inventory,fetch) {
  shape(inventory,['run','files']);
  assert.equal(inventory.run,run);
  assert.ok(Array.isArray(inventory.files));
  assert.deepEqual(inventory.files.map(row=>row.name),returnNames);
  return inventory.files.map((row,index) => {
    if (index===1 && row.exists===false) {
      shape(row,['name','exists']);
      return null;
    }
    shape(row,['name','exists','sha256','bytes']);
    assert.equal(row.exists,true);
    assert.ok(isSha(row.sha256) && Number.isSafeInteger(row.bytes) && row.bytes>=1 && row.bytes<=131072);
    const bytes = fetch(row.name);
    assert.equal(bytes.length,row.bytes);
    assert.equal(sha(bytes),row.sha256);
    return bytes;
  });
}

function collect(pins) {
  const binding = dispatchedBinding(pins);
  if (!guestExists('result.json')) return {status:'EXIT_RESULT_PENDING',run};
  const {name,code} = buildReturnInventory(randomUUID());
  remote(code,'list-return');
  const inventory = fetchFile(name);
  const [resultBytes,claimBytes] = assertReturnInventory(parse(inventory),fetchFile);
  const result = readReturned(resultBytes,claimBytes,pins,binding);
  const received = path.join(hostRoot,'received');
  if (!fs.existsSync(received)) fs.mkdirSync(received);
  const dir = fs.lstatSync(received);
  assert.ok(dir.isDirectory() && !dir.isSymbolicLink());
  if (claimBytes!==null) persist(path.join(received,'measurement.claim.json'),claimBytes);
  else assert.ok(!fs.existsSync(path.join(received,'measurement.claim.json')));
  persist(path.join(received,'result.json'),resultBytes);
  persist(path.join(received,'return-inventory.json'),inventory);
  return {status:'EXIT_RESULT_VERIFIED',run,resultStatus:result.status,outcome:result.outcome,cleanupVerified:result.cleanupVerified};
}

export function buildCleanupScript(actionSha,resultSha,claimSha) {
  assert.ok(isSha(actionSha) && isSha(resultSha) && (claimSha===null || isSha(claimSha)));
  const claimPin = claimSha===null
    ? "if(Test-Path -LiteralPath $c){throw 'EXIT_UNEXPECTED_CLAIM'};"
    : 'Plain $c;if((Digest $c)-cne'+q(claimSha)+"){throw 'EXIT_CLAIM_PIN'};";
  return prefix+plain+digest+createNew+'$n='+q(task)+";Plain $r;$p=Join-Path $r 'result.json';Plain $p;if((Digest $p)-cne"+
    q(resultSha)+"){throw 'EXIT_RESULT_PIN'};$c=Join-Path $r 'measurement.claim.json';"+claimPin+
    "if(Test-Path -LiteralPath (Join-Path $r 'cleanup.json')){throw 'EXIT_CLEANUP_COLLISION'};"+
    "$t=Get-ScheduledTask -TaskName $n -TaskPath '\\';$i=Get-ScheduledTaskInfo -TaskName $n -TaskPath '\\';"+
    "if($t.TaskName-cne$n-or$t.TaskPath-cne'\\'-or$t.State-ne'Ready'-or$i.LastTaskResult-ne0-or"+
    "$t.Principal.RunLevel-ne'Limited'-or$t.Principal.LogonType-ne'Interactive'-or"+
    '$t.Principal.UserId-notin@('+[account,'小李','S-1-5-21-2495684262-3924623351-999977332-1001'].map(q).join(',')+')-or'+
    '$t.Actions.Count-ne1-or$t.Actions[0].Execute-ine'+q(executable)+"){throw 'EXIT_CLEANUP_BINDING'};"+
    '$h=[Security.Cryptography.SHA256]::Create();try{$a=[Text.Encoding]::UTF8.GetBytes($t.Actions[0].Arguments);'+
    "$d=[BitConverter]::ToString($h.ComputeHash($a)).Replace('-','').ToLowerInvariant();if($d-cne"+q(actionSha)+
    "){throw 'EXIT_ACTION_PIN'};$xml=Export-ScheduledTask -TaskName $n -TaskPath '\\';"+
    // Export-ScheduledTask declares UTF-16 in the XML header.
    "$e=[Text.UnicodeEncoding]::new($false,$true,$true);$b=[byte[]]($e.GetPreamble()+$e.GetBytes($xml));"+
    "$x=[BitConverter]::ToString($h.ComputeHash($b)).Replace('-','').ToLowerInvariant()}"+
    "finally{$h.Dispose()};$p=Join-Path $r 'task.xml';if(!(Test-Path -LiteralPath $p)){NewFile $p $b};Plain $p;"+
    "if((Digest $p)-cne$x){throw 'EXIT_XML_PIN'};Unregister-ScheduledTask -TaskName $n -TaskPath '\\' -Confirm:$false;"+
    "if(@(Get-ScheduledTask -TaskPath '\\'|Where-Object TaskName -eq $n).Count){throw 'EXIT_TASK_REMAINING'};"+
    guestJson('cleanup.json','[ordered]@{run='+q(run)+';task=$n;remaining=$false;xmlSha256=$x;resultSha256='+q(resultSha)+
      ';taskArgumentSha256='+q(actionSha)+'}');
}

function cleanup(pins) {
  const binding = dispatchedBinding(pins);
  const received = path.join(hostRoot,'received');
  const [resultBytes,claimBytes] = assertReturnInventory(parse(plainFile(path.join(received,'return-inventory.json'))),
    name=>plainFile(path.join(received,name)));
  const result = readReturned(resultBytes,claimBytes,pins,binding);
  assert.ok(result.cleanupVerified || result.measurements===0,'EXIT_RESOURCES_UNVERIFIED');
  const resultSha = sha(resultBytes);
  const actionSha = binding.spec.actionSha;
  if (!guestExists('cleanup.json')) {
    const name = 'cleanup-task.ps1';
    const bytes = Buffer.from(buildCleanupScript(actionSha,resultSha,claimBytes===null?null:sha(claimBytes)));
    persist(path.join(hostRoot,name),bytes);
    if (!guestExists(name)) stageFile(bytes,name);
    const bootstrap = prefix+plain+"Plain $r;$p=Join-Path $r "+q(name)+";Plain $p;$b=[IO.File]::ReadAllBytes($p);"+
      "$h=[Security.Cryptography.SHA256]::Create();try{$d=[BitConverter]::ToString($h.ComputeHash($b)).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()};"+
      'if($d-cne'+q(sha(bytes))+"){throw 'EXIT_COMMAND_PIN'};& ([scriptblock]::Create([Text.UTF8Encoding]::new($false,$true).GetString($b)))";
    remote(bootstrap,'cleanup');
  }
  const receiptBytes = fetchFile('cleanup.json');
  const xml = fetchFile('task.xml');
  const receipt = parse(receiptBytes);
  assert.deepEqual(receipt,{run,task,remaining:false,xmlSha256:sha(xml),resultSha256:resultSha,taskArgumentSha256:actionSha});
  persist(path.join(received,'task.xml'),xml);
  persist(path.join(received,'cleanup.json'),receiptBytes);
  return receipt;
}

if (process.argv[1] && fs.realpathSync(process.argv[1])===fs.realpathSync(here)) {
  const actions = {stage,dispatch,collect,cleanup};
  const name = process.argv[2];
  try {
    assert.ok(process.argv.length===3 && (name==='prepare' || own(actions,name)));
    const inputs = sourceInputs();
    const manifest = makeManifest(inputs);
    const output = name==='prepare' ? prepare(inputs,manifest) : actions[name](authorizedPins(inputs,manifest));
    console.log(JSON.stringify(output));
  } catch {
    console.error('P2_EXIT_TRANSPORT_BLOCKED');
    process.exitCode = 1;
  }
}
