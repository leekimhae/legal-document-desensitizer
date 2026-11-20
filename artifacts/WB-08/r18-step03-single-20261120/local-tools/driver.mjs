import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {prepareR18Step03,readR18Auditors,verifyR18Package} from '../../../../tools/wb08/r4-round18/prepare-step03.mjs';
import {runR18SingleMaterialStep03} from '../../../../tools/wb08/r4-round18/single-material-step03.mjs';
import {chainDynamic,hostProtection,makeBindings,pendingSealSha,prepareDeployment} from '../build.mjs';
import {offlineEvidence} from './network.mjs';
import {account,assertAuthorization,bytes,chainRoot,cleanupCommand,createTransport,digest,guestRoot,json,liveBroker,
  outputRoot,pin,plainRootCommand,quote,read,repo,root,run,save,sha256,task,verifyBytes} from './common.mjs';

const directory=path.join(root,'state','main');
const payload=path.join(root,'payload');
const approval=path.join(root,'authorization.json');
const guestFile=name=>path.win32.join(guestRoot,name);
const stateFile=name=>path.join(directory,name);
const parse=data=>JSON.parse(data.toString('utf8'));
const factNames=['product-bound.json','product-launch.intent.json','step01-materials.json','parse-proof.json'];
const evidencePattern=/^(?:review-capture|step02-settled)-\d{8}T\d{13}Z\.json$/u;
const fileTimeUtc=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}Z$/u;

function archive(file,data) {
  if(fs.existsSync(file)) assert(bytes(file).equals(data),'R18_RECEIVED_BYTES_CHANGED '+file);
  else {
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,data,{flag:'wx'});
  }
  return data;
}
function remoteManifest(target, manifestSha256) {
  return `$ErrorActionPreference='Stop';$r=${quote(target)};$p=Join-Path $r 'manifest.json';`
    + `if((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()-cne${quote(manifestSha256)}){throw 'R18_REMOTE_MANIFEST_PIN'};`
    + "$m=[IO.File]::ReadAllText($p,[Text.Encoding]::UTF8)|ConvertFrom-Json;foreach($row in $m.files){if($row.name-cnotmatch'^[a-z][a-z0-9-]*\.(ps1|json)$'){throw 'R18_REMOTE_FILE_NAME'};"
    + "$i=Get-Item -LiteralPath (Join-Path $r $row.name) -Force -ErrorAction Stop;if($i.PSIsContainer-or($i.Attributes-band[IO.FileAttributes]::ReparsePoint)-or$i.Length-ne$row.bytes-or(Get-FileHash -LiteralPath $i.FullName -Algorithm SHA256).Hash.ToLowerInvariant()-cne$row.sha256){throw 'R18_REMOTE_PIN'}}";
}

function stageBasic(transport,offline,manifest) {
  transport.ping();
  transport.remote(plainRootCommand(guestRoot,task,outputRoot)+
    ";$null=New-Item -ItemType Directory -Path (Join-Path $r 'mailbox') -ErrorAction Stop");
  for(const folder of ['basic/transfer','runner']) {
    for(const name of fs.readdirSync(path.join(payload,folder))) {
      transport.stage(guestFile(name),bytes(path.join(payload,folder,name)));
    }
  }
  transport.publish(guestFile('offline-proof.json'),offline.bytes);
  transport.remote(remoteManifest(guestRoot,manifest.basic.manifestSha256));
  const configBytes=bytes(path.join(payload,'runner','runner-config.json'));
  const configSha=digest(configBytes);
  transport.remote(`$ErrorActionPreference='Stop';$r=${quote(guestRoot)};$p=Join-Path $r 'runner-config.json';`
    + `if((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()-cne${quote(configSha)}){throw 'R18_CONFIG_PIN'};`
    + "$c=[IO.File]::ReadAllText($p,[Text.Encoding]::UTF8)|ConvertFrom-Json;foreach($row in $c.initialFiles){$i=Get-Item -LiteralPath (Join-Path $r $row.name) -Force -ErrorAction Stop;if($i.PSIsContainer-or($i.Attributes-band[IO.FileAttributes]::ReparsePoint)-or$i.Length-ne$row.bytes-or(Get-FileHash -LiteralPath $i.FullName -Algorithm SHA256).Hash.ToLowerInvariant()-cne$row.sha256){throw 'R18_INITIAL_FILE_PIN'}}");
}

export function verifyLiveChain(chainDir, chain, template) {
  assert.deepEqual(chain.manifest.files.map(row=>row.name),template.map(row=>row.name),'R18_CHAIN_MEMBER_SET');
  const seal=chain.manifest.files.find(row=>row.name==='runtime-facts-seal.json').sha256;
  assert.match(seal,sha256);
  assert.notEqual(seal,pendingSealSha,'R18_LIVE_RUNTIME_FACTS_REQUIRED');
  for(const [index,row] of chain.manifest.files.entries()) {
    const expected=template[index];
    if(chainDynamic.includes(row.name)) {
      assert.deepEqual(expected,{name:row.name,runtime:true});
    } else if(row.name==='review-ui.ps1') {
      const source=bytes(path.join(chainDir,'transfer',row.name)).toString('utf8');
      assert(source.includes(seal),'R18_REVIEW_SEAL_PIN_MISSING');
      assert.deepEqual({...row,...pin(Buffer.from(source.replaceAll(seal,pendingSealSha)))},expected,'R18_REVIEW_TEMPLATE_DRIFT');
    } else {
      assert.deepEqual(row,expected,'R18_CHAIN_TEMPLATE_DRIFT '+row.name);
    }
  }
}

async function prepareLiveChain(transport,manifest,workRoot,workspace) {
  const factsRoot=path.join(workRoot,'facts');
  assert.equal(read(path.join(factsRoot,'step01-materials.json')).workspace.workspaceId,workspace);
  for(const {file,...row} of manifest.sources) verifyBytes(bytes(path.join(repo,file)),row);
  const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-r18-live-chain-'));
  try {
    const staging=path.join(temporary,'chain');
    const chain=await prepareR18Step03(staging,{phase:'chain',factsRoot});
    verifyLiveChain(staging,chain,manifest.chainTemplate);
    const chainDir=path.join(workRoot,'chain');
    assert(!fs.existsSync(chainDir),'R18_CHAIN_ALREADY_BUILT');
    fs.cpSync(staging,chainDir,{recursive:true,errorOnExist:true,force:false});
    verifyR18Package(chainDir,chain.tableSha256);
    const audit=await readR18Auditors(chainDir,chain.tableSha256);
    transport.remote(`$ErrorActionPreference='Stop';$d=${quote(chainRoot)};if(Test-Path -LiteralPath $d){throw 'R18_CHAIN_ROOT_COLLISION'};$null=New-Item -ItemType Directory -Path $d -ErrorAction Stop`);
    for(const row of chain.manifest.files) {
      const data=bytes(path.join(chainDir,'transfer',row.name));
      verifyBytes(data,row);
      transport.stage(path.win32.join(chainRoot,row.name),data);
    }
    transport.stage(path.win32.join(chainRoot,'manifest.json'),bytes(path.join(chainDir,'transfer','manifest.json')));
    transport.remote(remoteManifest(chainRoot,chain.table.manifestSha256));
    return {audit,manifestSha256:chain.table.manifestSha256};
  } finally {
    const actual=fs.realpathSync(temporary);
    assert.equal(path.dirname(actual),fs.realpathSync(os.tmpdir()));
    assert(path.basename(actual).startsWith('wb08-r18-live-chain-'));
    fs.rmSync(actual,{recursive:true});
  }
}

export async function driveStagedRun({transport,manifest,workRoot,configSha,
  buildLiveChain=prepareLiveChain,runFlow=runR18SingleMaterialStep03}) {
  const dir=name=>path.join(workRoot,name);
  const mailbox=name=>guestFile('mailbox\\'+name);
  const fetch=(remote,local,row)=>archive(dir(local),transport.fetch(remote,row));
  transport.awaitFile(mailbox('ready.json'));
  assert.deepEqual(parse(fetch(mailbox('ready.json'),'received/ready.json')),{run,configSha,productStarts:0});
  fetch(guestFile('before.json'),'received/before.json');
  let index=0;
  let chain;
  const captures=new Map();
  function request(phase,id) {
    index++;
    assert(index<=300,'R18_REQUEST_BUDGET');
    const token=String(index).padStart(4,'0');
    const manifestSha256=phase==='basic'?manifest.basic.manifestSha256:chain?.manifestSha256;
    assert.match(manifestSha256,sha256);
    const request={run,index,phase,id,manifestSha256,configSha};
    save(dir('request-'+token+'.json'),request);
    transport.publish(mailbox('request-'+token+'.json'),json(request));
    return token;
  }
  function invoke(phase,id) {
    const token=request(phase,id);
    const file='response-'+token+'.json';
    transport.awaitFile(mailbox(file));
    const response=parse(fetch(mailbox(file),'received/'+file));
    assert(response.run===run && response.index===index && response.phase===phase && response.id===id &&
      response.report && Array.isArray(response.files),'R18_RESPONSE_BINDING');
    if(id==='observeParse' && response.report.specialStatus==='TXT_PARSE_PASS_NO_OCR') {
      assert.deepEqual(response.files.map(row=>row.path),factNames.map(guestFile),'R18_RUNTIME_FACT_PATH');
      for(const [i,row] of response.files.entries())fetch(row.path,'facts/'+factNames[i],row);
    } else if (id==='capture' || id==='exportSettled') {
      const [row]=response.files;
      const name=path.win32.basename(row?.path??'');
      assert(response.files.length===1 && row.path===response.report.path &&
        row.path===path.win32.join(chainRoot,name) && evidencePattern.test(name) &&
        name.startsWith(id==='capture'?'review-capture-':'step02-settled-'),'R18_RETURN_FILE_SCOPE');
      captures.set(row.path,fetch(row.path,'received/'+name,row));
    } else assert.deepEqual(response.files,[]);
    return response.report;
  }
  const report=await runFlow({
    invoke,prepareChain:async workspace=>{chain=await buildLiveChain(transport,manifest,workRoot,workspace);},
    readEvidence:(capture,settled)=>({captureBytes:captures.get(capture.path),settledBytes:captures.get(settled.path)}),
    audit:Object.fromEntries(['scan','resolve','snapshot'].map(key=>[key,evidence=>chain.audit[key](evidence)])),
    stageProof:(name,data)=>{
      assert(['step03-current-scan-valid.json','step03-resolve-valid.json'].includes(name),'R18_PROOF_SCOPE');
      archive(dir('proofs/'+name),data);
      const destination=path.win32.join(chainRoot,name);
      transport.publish(destination,data);
      archive(dir('received/'+name),transport.fetch(destination,pin(data)));
      return {name,sha256:digest(data)};
    },
  });
  assert(report.run===run && report.step3Pass===true && report.fullR4Allowed===false && report.ocrAllowed===false);
  save(dir('host-chain-result.json'),report);
  request('chain','finish');
  transport.awaitFile(guestFile('result.json'));
  return report;
}

export function assertNormalClose(result,close) {
  assert(result.run===run && result.fullR4Allowed===false && result.ocrAllowed===false,'R18_RESULT_SCOPE');
  assert.deepEqual(close,result.close,'R18_CLOSE_RECEIPT_DRIFT');
  assert(close.forceUsed===false,'R18_CLOSE_FORCE_FORBIDDEN');
  if(result.starts===0) {
    assert(close.status==='NOT_STARTED' && close.closeCalls===0,'R18_CLOSE_NOT_PROVEN');
    return;
  }
  const anchor=result.anchor;
  const proof=close.exitProof;
  assert(result.starts===1 && close.status==='CLOSED' && close.closeCalls===1 && close.normalCloseRequested===true &&
    close.remainingChecked===true && Array.isArray(close.remaining) && close.remaining.length===0 && close.error===null &&
    anchor?.account===account && anchor.session===1 && anchor.windowClass==='Chrome_WidgetWin_1' &&
    Number.isSafeInteger(anchor.mainPid) && anchor.mainPid>0 &&
    proof?.checked===true && proof.exited===true && proof.pid===anchor.mainPid && proof.startedUtc===anchor.startedUtc &&
    proof.source==='GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE' && fileTimeUtc.test(proof.startedUtc) &&
    fileTimeUtc.test(proof.exitUtc) && Number.isFinite(Date.parse(proof.exitUtc)) &&
    proof.exitUtc>=proof.startedUtc,'R18_CLOSE_NOT_PROVEN');
}

function collect(transport) {
  const result=parse(archive(stateFile('received/result.json'),transport.fetch(guestFile('result.json'))));
  assert(result.run===run && result.close?.forceUsed===false,'R18_RESULT_SCOPE');
  archive(stateFile('received/close-proof.json'),transport.fetch(guestFile('close-proof.json')));
  for (const phase of ['before','after']) {
    if(result[phase+'Present']===true) archive(stateFile('received/'+phase+'.json'),transport.fetch(guestFile(phase+'.json')));
  }
  if(result.anchor) archive(stateFile('received/anchor.json'),transport.fetch(guestFile('anchor.json')));
  return result;
}

export async function driverAction(mode,{broker=liveBroker,transportFactory=createTransport}={}) {
  const locked=await prepareDeployment();
  const {manifest,manifestSha256}=locked;
  if(mode==='preflight') return {run,task,manifestSha256,guestProtection:manifest.guestProtection,vmActions:0};
  assert(['stage','run','fetch','cleanup'].includes(mode),'R18_DRIVER_MODE');
  assertAuthorization(approval,manifestSha256);
  const stage=()=>read(stateFile('stage-complete.json'));
  const claim={run,task,manifestSha256};
  const offline=offlineEvidence(manifestSha256);
  const binding=makeBindings().main;
  if(mode==='stage') {
    fs.mkdirSync(directory);
    save(stateFile('stage.claim.json'),claim);
    save(stateFile('host-protection-before.json'),hostProtection());
  } else {
    assert.deepEqual(stage(),{...claim,networkSnapshotSha256:offline.snapshotSha256},'R18_STAGE_RECEIPT');
    if(mode==='run') {
      assert.deepEqual(hostProtection(),read(stateFile('host-protection-before.json')),'R18_HOST_PROTECTION_DRIFT');
      save(stateFile('run-dispatch.claim.json'),claim);
    } else assert.deepEqual(read(stateFile('run-dispatch.claim.json')),claim);
  }
  const transport=transportFactory(stateFile('transport'),broker);
  if(mode==='stage') {
    stageBasic(transport,offline,manifest);
    save(stateFile('stage-complete.json'),{...claim,networkSnapshotSha256:offline.snapshotSha256});
  } else if(mode==='run') {
    try {
      transport.remote(binding.script);
      const configSha=digest(bytes(path.join(payload,'runner','runner-config.json')));
      await driveStagedRun({transport,manifest,workRoot:directory,configSha});
    } catch (error) {
      save(stateFile('host-terminated.json'),{run,status:'FAIL',firstFault:error.message,retryAllowed:false,forceUsed:false});
      throw error;
    }
    const result=collect(transport);
    assertNormalClose(result,read(stateFile('received/close-proof.json')));
    assert(result.status==='PASS' && result.chainFinished===true && result.protectionUnchanged===true &&
      result.networkUnchanged===true && result.beforePresent===true && result.afterPresent===true,'R18_GUEST_RESULT_FAIL');
    assert.deepEqual(hostProtection(),read(stateFile('host-protection-before.json')),'R18_HOST_PROTECTION_DRIFT');
    assert.equal(offlineEvidence(manifestSha256).snapshotSha256,offline.snapshotSha256,'R18_OFFLINE_MIRROR_DRIFT');
    return {run,task,status:'PASS',vmActions:transport.vmActions};
  } else if(mode==='fetch') {
    const result=collect(transport);
    return {run,task,status:result.status,close:result.close,vmActions:transport.vmActions};
  } else {
    assertNormalClose(read(stateFile('received/result.json')),read(stateFile('received/close-proof.json')));
    save(stateFile('cleanup.claim.json'),claim);
    transport.remote(cleanupCommand(binding));
    const cleanup=archive(stateFile('received/cleanup.json'),transport.fetch(guestFile('cleanup.json')));
    const xml=archive(stateFile('received/task.xml'),transport.fetch(guestFile('task.xml')));
    assert.deepEqual(parse(cleanup),{task,remaining:false,forceUsed:false,xmlSha256:digest(xml)});
  }
  return {run,task,mode,vmActions:transport.vmActions};
}

if(process.argv[1] && fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))) {
  console.log(JSON.stringify(await driverAction(process.argv[2])));
}
