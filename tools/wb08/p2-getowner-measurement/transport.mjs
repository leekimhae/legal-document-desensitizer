import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {encodedCommand} from '../p2-fifth/transport.mjs';

export const run = 'p2-getowner-measurement-20261119-01';
export const task = 'WB08-P2-GETOWNER-MEASUREMENT-20261119-01';
export const guestRoot = 'C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\' + run;
export const toolNames = ['probe.ps1', 'timing.ps1', 'query-pin.cs'];
const sourceDir = path.dirname(fileURLToPath(import.meta.url));
const hostRoot = path.resolve('artifacts/WB-08', run);
const ninth = path.resolve('artifacts/WB-08/p2-ninth-20261119');
const session = 'C:\\VMs\\WB08-Acceptance-20261113\\guest-connection-session-20261113';
const guestExe = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const expected09 = '4e032c560e29599b81e6b865252c0af16e2ad895c6a061881e2250b46fa6b183';
const expected09Manifest = 'ebd7a8fbfeebafdcfef899610b86203dc3d31cf3c657c916709e987810b54510';
const filesForReturn = ['result.json', 'measurement.claim.json'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const save = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', {flag:'wx'});
const q = s => "'" + s.replaceAll("'", "''") + "'";
const exactSha = value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);

export function buildTaskSpec(manifestSha, probeSha) {
  assert.ok(exactSha(manifestSha) && exactSha(probeSha));
  const prefix = "$ErrorActionPreference='Stop';$r=" + q(guestRoot) + ';';
  const pin = (name, digest) => "if((Get-FileHash -LiteralPath (Join-Path $r " + q(name) +
    ') -Algorithm SHA256).Hash.ToLowerInvariant()-cne' + q(digest) + "){throw 'GETOWNER_TOOL_PIN'};";
  const bootstrap = prefix + pin('probe.ps1',probeSha) +
    "$src=[IO.File]::ReadAllText((Join-Path $r 'probe.ps1'),[Text.UTF8Encoding]::new($false,$true));" +
    "& ([scriptblock]::Create($src)) -Root $r -ManifestSha256 " + q(manifestSha);
  const argument = '-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand ' + encodedCommand(bootstrap);
  const actionSha = sha(Buffer.from(argument));
  const dispatch = prefix + "$n=" + q(task) + ';' +
    "if(@(Get-ScheduledTask -TaskPath '\\' -ErrorAction Stop|Where-Object {$_.TaskName-ceq$n}).Count){throw 'GETOWNER_TASK_COLLISION'};" +
    "if(Test-Path -LiteralPath (Join-Path $r 'measurement.claim.json')){throw 'GETOWNER_ALREADY_CLAIMED'};" +
    '$a=New-ScheduledTaskAction -Execute ' + q(guestExe) + ' -Argument ' + q(argument) + ';' +
    "$p=New-ScheduledTaskPrincipal -UserId 'DESKTOP-NTBK127\\小李' -LogonType Interactive -RunLevel Limited;" +
    "$null=Register-ScheduledTask -TaskName $n -TaskPath '\\' -Action $a -Principal $p -ErrorAction Stop;" +
    "Start-ScheduledTask -TaskName $n -TaskPath '\\' -ErrorAction Stop";
  // Check the outer command before any claim is consumed.
  encodedCommand(dispatch);
  return {bootstrap, argument, actionSha, dispatch};
}

const priorRun = path.join(ninth, 'p2-readiness-diag-20261119-09');
const pinSha256='99a7b62709d06ffbe394d4b98f45a62b33d5f1f0279711d43d6a2f45d815694e';

function original09Gate() {
  const original = path.join(priorRun, 'received/result.json');
  assert.equal(sha(fs.readFileSync(original)), expected09);
  const result = read(original);
  assert.equal(result.run, 'p2-readiness-diag-20261119-09');
  assert.equal(result.starts,1);
  assert.equal(result.samples,0);
  assert.equal(result.recorder.failure.code,'CAPTURE_UNPROVEN');
  assert.equal(result.recorder.failure.stage,'METADATA');
  assert.equal(result.recorder.failure.pid,2280);
  assert.equal(result.recorder.failure.metadataSubstage,'SOURCE_OWNER');
  assert.equal(result.recorder.failure.reasonCode,'SOURCE_EXCEPTION');
  assert.equal(result.recorder.failure.fieldCode,'OWNER_STATUS');
  assert.equal(result.recorder.failure.errorType,'Microsoft.Management.Infrastructure.CimException');
  const closure=read(path.join(priorRun,'received/completed-task-cleanup.json'));
  assert.equal(closure.run,result.run);
  assert.equal(closure.originalResultSha256,expected09);
  assert.equal(closure.productCloseSource,'USER_REPORTED_NORMAL_CLOSE');
  assert.equal(closure.remaining,false);
}

function localPins() {
  const dir = path.join(hostRoot, 'tools');
  const bytes = fs.readFileSync(path.join(dir, 'manifest.json'));
  const manifest = JSON.parse(bytes);
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.kind, 'WB08_P2_GETOWNER_MEASUREMENT_MANIFEST');
  assert.equal(manifest.run, run);
  assert.deepEqual(manifest.files.map(row => row.name), toolNames);
  for (const f of manifest.files) {
    const file = path.join(dir, f.name);
    const stat = fs.lstatSync(file);
    assert.ok(stat.isFile() && !stat.isSymbolicLink());
    assert.equal(stat.size, f.bytes);
    assert.equal(sha(fs.readFileSync(file)), f.sha256);
    if(f.name==='query-pin.cs') assert.equal(f.sha256,pinSha256);
  }
  const digest = sha(bytes);
  return {manifest, digest, taskSpec:buildTaskSpec(digest, manifest.files[0].sha256)};
}

function call(action, payload, label, allowedMissing = false) {
  const r = spawnSync('pwsh', [
    '-NoProfile', '-File', path.join(session, 'Invoke-GuestConnection.ps1'),
    '-Action', action, '-PayloadJson', JSON.stringify(payload), '-TimeoutSeconds', '60',
  ], {encoding:'utf8', windowsHide:true, timeout:65000});
  let value;
  try { value = JSON.parse(r.stdout.replace(/^\uFEFF/u, '')); }
  catch { value = {ok:false, error:'P2_GETOWNER_INVALID_BROKER_RESPONSE'}; }
  save(path.join(hostRoot, 'transport-' + label + '-' + randomUUID() + '.json'), {exitCode:r.status, value});
  if (allowedMissing && value.error === 'VMWARE_COMMAND_FAILED' && value.data?.exitCode === -1 &&
      value.data?.output?.trim() === 'The file does not exist.') return false;
  assert.ok(r.status === 0 && value.ok === true, 'P2_GETOWNER_BROKER_' + label);
  if (action === 'run-guest' || action === 'file-exists') assert.equal(value.data?.exitCode, 0, label);
  else assert.equal(value.data?.exitCode ?? 0, 0, label);
  return value;
}
function remote(code, label) {
  return call('run-guest', {arguments:['-NoProfile','-NonInteractive','-EncodedCommand',encodedCommand(code)], wait:true}, label);
}
function stageFile(file, name) {
  const host = path.join(session, 'outbox', randomUUID() + '-getowner-' + name);
  fs.copyFileSync(file, host, fs.constants.COPYFILE_EXCL);
  call('stage-file', {hostPath:host, guestPath:guestRoot+'\\'+name}, 'stage-'+name);
}
function fetchFile(name, target) {
  const host = path.join(session, 'inbox', randomUUID() + '-getowner-' + name);
  call('fetch-file', {guestPath:guestRoot+'\\'+name, hostPath:host}, 'fetch-'+name);
  fs.copyFileSync(host, target, fs.constants.COPYFILE_EXCL);
}
const guestPrefix = "$ErrorActionPreference='Stop';$r=" + q(guestRoot) + ';';
function guestWrite(name, value) {
  return '$b=[Text.UTF8Encoding]::new($false).GetBytes((' + value + '|ConvertTo-Json -Depth 12));' +
    '$s=[IO.File]::Open((Join-Path $r ' + q(name) + '),[IO.FileMode]::CreateNew);' +
    'try{$s.Write($b,0,$b.Length);$s.Flush($true)}finally{$s.Dispose()}';
}

function prepare() {
  original09Gate();
  const before = path.join(priorRun, 'tools');
  assert.equal(sha(fs.readFileSync(path.join(before, 'manifest.json'))), expected09Manifest);
  const previous = read(path.join(before, 'manifest.json'));
  const inputs = toolNames.map((name, i) => {
    const source = i < 2 ? path.join(sourceDir,name) : path.join(before,name);
    const bytes = fs.readFileSync(source);
    const digest = sha(bytes);
    if(i>=2){assert.equal(digest,pinSha256,name);assert.equal(digest,previous.files.find(f=>f.name===name)?.sha256,name);}
    return {name,bytes,digest};
  });
  fs.mkdirSync(hostRoot);
  const dir = path.join(hostRoot, 'tools');
  fs.mkdirSync(dir);
  const files = inputs.map(({name,bytes,digest})=>{
    fs.writeFileSync(path.join(dir,name),bytes,{flag:'wx'});
    return {name,bytes:bytes.length,sha256:digest};
  });
  save(path.join(dir,'manifest.json'), {schemaVersion:1,kind:'WB08_P2_GETOWNER_MEASUREMENT_MANIFEST',run,files});
  fs.writeFileSync(path.join(hostRoot,'.gitattributes'), '* -text\n',{flag:'wx'});
  const pins = localPins();
  save(path.join(hostRoot,'authorization.json'),{run,maxMeasurements:1,maxSpecimens:1,maxCimQueries:1,maxGetOwnerCalls:2,permitAllowed:false,productStartsAllowed:0,uiaSamplesAllowed:0,
    manifestSha256:pins.digest,priorResultSha256:expected09});
  return {status:'GETOWNER_HOST_PREPARED',manifestSha256:pins.digest};
}

export function assertAuthorization(auth, manifestSha256) {
  assert.deepEqual(auth,{run,maxMeasurements:1,maxSpecimens:1,maxCimQueries:1,maxGetOwnerCalls:2,permitAllowed:false,productStartsAllowed:0,uiaSamplesAllowed:0,
    manifestSha256,priorResultSha256:expected09});
}
function authorizedPins() {
  const pins = localPins();
  assertAuthorization(read(path.join(hostRoot,'authorization.json')),pins.digest);
  return pins;
}
function assertDispatch(pins) {
  const claim = read(path.join(hostRoot,'dispatch.claim.json'));
  assert.equal(claim.run,run);
  assert.equal(claim.task,task);
  assert.equal(claim.manifestSha256,pins.digest);
  assert.equal(claim.taskArgumentSha256,pins.taskSpec.actionSha);
}

function stage(pins) {
  const nonce = randomUUID();
  save(path.join(hostRoot,'stage.claim.json'),{run,nonce,manifestSha256:pins.digest,utc:new Date().toISOString()});
  const create = guestPrefix + "if(Test-Path -LiteralPath $r){throw 'GETOWNER_REMOTE_COLLISION'};" +
    "$p=Get-Item -LiteralPath ([IO.Path]::GetDirectoryName($r));while($p){if($p.Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'GETOWNER_REPARSE'};$p=$p.Parent};" +
    '$null=New-Item -ItemType Directory -Path $r;' +
    guestWrite('remote-root-proof.json','[ordered]@{run='+q(run)+';nonce='+q(nonce)+';root=$r}');
  remote(create,'create-root');
  const proofFile=path.join(hostRoot,'remote-root-proof.json');
  fetchFile('remote-root-proof.json',proofFile);
  assert.deepEqual(read(proofFile),{run,nonce,root:guestRoot});
  const dir = path.join(hostRoot,'tools');
  for (const name of [...toolNames,'manifest.json']) stageFile(path.join(dir,name),name);
  const verify = guestPrefix +
    "$mp=Join-Path $r 'manifest.json';if((Get-FileHash -LiteralPath $mp -Algorithm SHA256).Hash.ToLowerInvariant()-cne"+q(pins.digest)+"){throw 'GETOWNER_MANIFEST_PIN'};" +
    "$m=[IO.File]::ReadAllText($mp,[Text.Encoding]::UTF8)|ConvertFrom-Json;foreach($f in $m.files){$p=Join-Path $r $f.name;$i=Get-Item -LiteralPath $p;if($i.PSIsContainer-or($i.Attributes-band[IO.FileAttributes]::ReparsePoint)-or$i.Length-ne$f.bytes-or(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()-cne$f.sha256){throw 'GETOWNER_SOURCE_PIN'}}";
  const response = remote(verify,'verify');
  save(path.join(hostRoot,'stage-complete.json'),{run,files:toolNames.length+1,manifestSha256:pins.digest,response});
  return {status:'GETOWNER_STAGED',manifestSha256:pins.digest};
}

function dispatch(pins) {
  const staged = read(path.join(hostRoot,'stage-complete.json'));
  assert.equal(staged.run,run);
  assert.equal(staged.manifestSha256,pins.digest);
  assert.equal(staged.response.data.exitCode,0);
  save(path.join(hostRoot,'dispatch.claim.json'),{run,task,manifestSha256:pins.digest,taskArgumentSha256:pins.taskSpec.actionSha,utc:new Date().toISOString()});
  remote(pins.taskSpec.dispatch,'dispatch');
  return {status:'GETOWNER_TASK_DISPATCHED',run,task,maxMeasurements:1};
}

function fetch(pins) {
  assertDispatch(pins);
  if (!call('file-exists',{guestPath:guestRoot+'\\result.json'},'result-exists',true)) return {status:'GETOWNER_RESULT_PENDING'};
  const inventoryName = 'return-inventory-' + randomUUID() + '.json';
  const inspect = guestPrefix + '$rows=@(foreach($name in @(' + filesForReturn.map(q).join(',') + ')){' +
    "$p=Join-Path $r $name;if(Test-Path -LiteralPath $p){$i=Get-Item -LiteralPath $p;if($i.PSIsContainer-or($i.Attributes-band[IO.FileAttributes]::ReparsePoint)){throw 'GETOWNER_RETURN_NOT_PLAIN'};" +
    "[ordered]@{name=$name;exists=$true;bytes=$i.Length;sha256=(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()}}else{[ordered]@{name=$name;exists=$false}}});" +
    guestWrite(inventoryName, '[ordered]@{run='+q(run)+';files=$rows}');
  remote(inspect,'list-return');
  const received = path.join(hostRoot,'received');
  fs.mkdirSync(received,{recursive:true});
  const inventory = path.join(received,inventoryName);
  fetchFile(inventoryName,inventory);
  const meta = read(inventory);
  assert.equal(meta.run,run);
  assert.deepEqual(meta.files.map(row=>row.name),filesForReturn);
  for (const f of meta.files) {
    assert.equal(typeof f.exists,'boolean');
    if (!f.exists) continue;
    assert.ok(exactSha(f.sha256) && Number.isSafeInteger(f.bytes) && f.bytes>=0);
    const target=path.join(received,f.name);
    if (!fs.existsSync(target)) fetchFile(f.name,target);
    const bytes=fs.readFileSync(target);
    assert.equal(bytes.length,f.bytes);
    assert.equal(sha(bytes),f.sha256);
  }
  const result=read(path.join(received,'result.json'));
  assertMeasurement(result);
  if(result.measurement!==null) {
    const claim=read(path.join(received,'measurement.claim.json'));
    assert.equal(claim.schemaVersion,1);
    assert.equal(claim.run,run);
    assert.equal(claim.maxMeasurements,1);
    assert.equal(claim.scope,'SAME_CMD_GETOWNER_PAIR');
    assert.equal(claim.productStarts,0);
    assert.equal(claim.uiaSamples,0);
    assert.equal(claim.permits,0);
    assert.equal(claim.utc,result.startedUtc);
  }
  return {status:'GETOWNER_RESULT_VERIFIED',resultStatus:result.status,measurements:result.measurements};
}

export function assertMeasurement(result){
  assert.equal(result.schemaVersion,1);
  assert.equal(result.kind,'WB08_P2_GETOWNER_MEASUREMENT_RESULT');
  assert.equal(result.run,run);
  assert.equal(result.productStarts,0);
  assert.equal(result.uiaSamples,0);
  assert.equal(result.permits,0);
  assert.ok([0,1].includes(result.measurements));
  assert.equal(result.maxMeasurements,1);
  assert.ok(['OBSERVED','BLOCKED','CLEANUP_ERROR'].includes(result.status));
  assert.equal(result.scope,'SAME_CMD_GETOWNER_PAIR');
  assert.equal(result.nextP2Allowed,false);
  assert.equal(result.nextStageAllowed,false);
  assert.equal(result.owner,null);
  assert.doesNotMatch(JSON.stringify(result),/"(?:commandLine|windowTitle|title|value|message|innerException|errorData|rows|handle|domain|user)"\s*:/iu);
  if(result.measurement!==null) {
    const c=result.context;
    assert.equal(c.identity,'DESKTOP-NTBK127\\小李');
    assert.equal(c.session,1);
    assert.equal(c.elevated,false);
    assert.ok(typeof c.psVersion==='string' && c.psVersion.startsWith('5.1.'));
    assert.equal(c.apartment,'STA');
    assert.equal(c.effectivePolicy,'Restricted');
    assert.equal(c.processPolicy,null);
    const scopes=['CurrentUser','LocalMachine','MachinePolicy','Process','UserPolicy'];
    assert.deepEqual(c.scopes.map(row=>row.scope).sort(),scopes);
    assert.ok(c.scopes.every(row=>row.policy==='Undefined'));
    assert.equal(result.network.filter(row=>row.name==='Ethernet0').length,1);
    assert.ok(result.network.every(row=>row.status==='Disconnected'));
    if(result.measurement) {
      assert.ok([0,1].includes(result.measurement.sampleStarts));
      assert.ok([0,1].includes(result.measurement.coreAttempts));
      assert.equal(result.measurement.coreAttempts,result.measurements);
    }
    if(result.measurement?.observation) {
      const {observation:m,sample,sampleStarts,coreAttempts}=result.measurement;
      assert.equal(sampleStarts,1);
      assert.equal(coreAttempts,1);
      assert.equal(sample.pid,m.identity.pid);
      assert.equal(sample.startedUtc,m.identity.startedUtc);
      assert.equal(sample.session,1);
      assert.equal(sample.pinSource,'OPEN_PROCESS_QUERY_LIMITED_SYNCHRONIZE');
      for(const key of ['query','ownerActive','requestExit','ownerExited']) assert.ok([0,1].includes(m.calls[key]),key);
      assert.ok(Number.isSafeInteger(m.calls.checkLive)&&m.calls.checkLive>=0&&m.calls.checkLive<=4);
      if(m.calls.ownerExited===1) {
        assert.equal(m.calls.query,1);
        assert.equal(m.calls.ownerActive,1);
        assert.equal(m.identity.queryPidMatched,true);
        assert.equal(m.identity.queryBirthMatched,true);
        assert.equal(m.exited.before.checked,true);
        assert.equal(m.exited.before.exited,true);
      }
    }
  }
  if(result.status==='OBSERVED') {
    assert.equal(result.measurements,1);
    const observed=result.measurement.observation;
    assert.equal(observed.status,'OBSERVED');
    assert.deepEqual(observed.calls,{query:1,ownerActive:1,requestExit:1,ownerExited:1,checkLive:4});
    assert.equal(observed.active.before.checked,true);
    assert.equal(observed.active.before.exited,false);
    assert.equal(observed.exited.after.checked,true);
    assert.equal(observed.exited.after.exited,true);
    assert.equal(result.cleanup.verified,true);
    assert.equal(result.cleanup.processExitConfirmed,true);
    assert.equal(result.cleanup.pinExitConfirmed,true);
    assert.equal(result.cleanup.pinReleased,true);
    assert.equal(result.cleanup.wrapperDisposed,true);
  }
  return result;
}

function cleanup(pins){
  assertDispatch(pins);
  const received=path.join(hostRoot,'received');
  const resultFile=path.join(received,'result.json');
  const result=read(resultFile);
  assertMeasurement(result);
  assert.equal(result.cleanup?.verified,true,'GETOWNER_RESOURCES_UNVERIFIED');
  const resultSha=sha(fs.readFileSync(resultFile));
  const script=guestPrefix + '$n='+q(task)+';' +
    "if((Get-FileHash -LiteralPath (Join-Path $r 'result.json') -Algorithm SHA256).Hash.ToLowerInvariant()-cne"+q(resultSha)+"){throw 'GETOWNER_RESULT_PIN'};" +
    "$t=Get-ScheduledTask -TaskName $n -TaskPath '\\' -ErrorAction Stop;$i=Get-ScheduledTaskInfo -TaskName $n -TaskPath '\\' -ErrorAction Stop;" +
    "$h=[Security.Cryptography.SHA256]::Create();try{$aSha=([BitConverter]::ToString($h.ComputeHash([Text.Encoding]::UTF8.GetBytes($t.Actions[0].Arguments)))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()};" +
    "if($t.TaskName-cne$n-or$t.TaskPath-cne'\\'-or$t.State-ne'Ready'-or$i.LastTaskResult-ne0-or$t.Principal.RunLevel-ne'Limited'-or$t.Principal.LogonType-ne'Interactive'-or$t.Principal.UserId-notin@('DESKTOP-NTBK127\\小李','小李','S-1-5-21-2495684262-3924623351-999977332-1001')-or$t.Actions.Count-ne1-or$t.Actions[0].Execute-ine"+q(guestExe)+"-or$aSha-cne"+q(pins.taskSpec.actionSha)+"){throw 'GETOWNER_CLEANUP_BINDING'};" +
    "$xml=Export-ScheduledTask -TaskName $n -TaskPath '\\' -ErrorAction Stop;$p=Join-Path $r 'task.xml';$b=[Text.UTF8Encoding]::new($false).GetBytes($xml);" +
    "$h=[Security.Cryptography.SHA256]::Create();try{$xs=([BitConverter]::ToString($h.ComputeHash($b))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()};" +
    "$s=[IO.File]::Open($p,[IO.FileMode]::CreateNew);try{$s.Write($b,0,$b.Length);$s.Flush($true)}finally{$s.Dispose()};" +
    "if((Get-FileHash -LiteralPath $p -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()-cne$xs){throw 'GETOWNER_XML_PIN'};" +
    "Unregister-ScheduledTask -TaskName $n -TaskPath '\\' -Confirm:$false -ErrorAction Stop;" +
    "if(@(Get-ScheduledTask -TaskPath '\\' -ErrorAction Stop|Where-Object {$_.TaskName-ceq$n}).Count){throw 'GETOWNER_TASK_REMAINING'};" +
    guestWrite('cleanup.json','[ordered]@{run='+q(run)+';task=$n;remaining=$false;xmlSha256=$xs;resultSha256='+q(resultSha)+'}');
  const name='cleanup-task.ps1';
  const scriptPath=path.join(hostRoot,name);
  fs.writeFileSync(scriptPath,script,{flag:'wx'});
  stageFile(scriptPath,name);
  const scriptSha=sha(Buffer.from(script));
  const bootstrap=guestPrefix+"$p=Join-Path $r 'cleanup-task.ps1';if((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()-cne"+q(scriptSha)+"){throw 'GETOWNER_CLEANUP_SCRIPT_PIN'};& ([scriptblock]::Create([IO.File]::ReadAllText($p,[Text.UTF8Encoding]::new($false,$true))))";
  remote(bootstrap,'cleanup');
  for(const name of ['cleanup.json','task.xml'])fetchFile(name,path.join(received,name));
  const receipt=read(path.join(received,'cleanup.json'));
  assert.deepEqual(receipt,{run,task,remaining:false,xmlSha256:sha(fs.readFileSync(path.join(received,'task.xml'))),resultSha256:resultSha});
  return receipt;
}

if(process.argv[1]&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))){
  const actions={prepare,stage,dispatch,fetch,cleanup};
  const name=process.argv[2];
  assert.ok(Object.hasOwn(actions,name));
  original09Gate();
  console.log(JSON.stringify(actions[name](name==='prepare'?undefined:authorizedPins())));
}
