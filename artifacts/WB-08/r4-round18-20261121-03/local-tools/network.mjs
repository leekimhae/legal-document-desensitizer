import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {makeBindings,prepareDeployment} from '../build.mjs';
import {snapshotTrees} from '../../p3-readiness-verify-20261120/local-tools/prepare.mjs';
import {assertAuthorization,bytes,cleanupCommand,createTransport,digest,guestRoot,liveBroker,networkRoot,networkTask,
  outputRoot,plainRootCommand,quote,read,root,run,save,account} from './common.mjs';

const directory=path.join(root,'state','network');
const staticRoot=path.join(root,'payload','network');
const guestFile=name=>path.win32.join(networkRoot,name);
const runtimeFile=name=>path.join(directory,name);
const approval=path.join(root,'authorization.json');
const config=()=>read(path.join(root,'payload','runner','runner-config.json'));
const scoped=receipt => receipt?.kind==='WB08_R18_NETWORK_PREREQUISITE' && receipt.run===run &&
  receipt.productStarts===0 && receipt.uiaSamples===0 && receipt.networkChanged===false;

export function validateOfflineResult(receipt) {
  assert(scoped(receipt) && receipt.status==='R18_OFFLINE_CONTEXT_PASS' && receipt.error===null &&
    receipt.diagnosticGuestRootExists===false && receipt.outputRootExists===false,'R18_OFFLINE_RESULT_REQUIRED');
  const context=receipt.context;
  assert(context?.identity===account && context.session===1 && context.elevated===false && /^5\.1\./u.test(context.psVersion) &&
    context.apartment==='STA' && context.effectivePolicy==='Restricted' && context.processPolicy===null &&
    Array.isArray(context.scopes) && context.scopes.length===5 && context.scopes.every(row=>row.policy==='Undefined') &&
    context.scopes.map(row=>row.scope).sort().join(',')==='CurrentUser,LocalMachine,MachinePolicy,Process,UserPolicy','R18_OFFLINE_CONTEXT');
  assert(Array.isArray(receipt.network) && receipt.network.filter(row=>row.name==='Ethernet0').length===1 &&
    receipt.network.every(row=>row.status==='Disconnected'),'R18_OFFLINE_ETHERNET0');
  assert.deepEqual(receipt.candidateProcesses,[],'R18_OFFLINE_PRODUCT_PRESENT');
  assert.deepEqual(receipt.flatEvidenceFiles,config().protection.flatEvidenceFiles,'R18_OFFLINE_FLAT_EVIDENCE_DRIFT');
  return receipt;
}

function verifyCleanup(cleanup,xml) {
  assert.deepEqual(cleanup,{task:networkTask,remaining:false,forceUsed:false,xmlSha256:digest(xml)},'R18_OFFLINE_TASK_REMAINS');
}
export function offlineEvidence(manifestSha256, stateRoot=directory) {
  const file=name=>path.join(stateRoot,name);
  const expected={run,task:networkTask,manifestSha256};
  assert.deepEqual(read(file('dispatch.claim.json')),expected,'R18_OFFLINE_DISPATCH_CLAIM');
  const resultBytes=bytes(file('network-result.json'));
  const result=validateOfflineResult(JSON.parse(resultBytes.toString('utf8')));
  const cleanup=read(file('cleanup.json'));
  verifyCleanup(cleanup,bytes(file('task.xml')));
  return {result,bytes:resultBytes,snapshotSha256:digest(JSON.stringify(snapshotTrees([stateRoot])))};
}

export async function networkAction(mode,{broker=liveBroker,transportFactory=createTransport}={}) {
  const {manifestSha256,vmActions}=await prepareDeployment();
  if(mode==='preflight') return {run,task:networkTask,guestRoot:networkRoot,manifestSha256,vmActions};
  assert(['stage','run','fetch','cleanup'].includes(mode),'R18_NETWORK_MODE');
  assertAuthorization(approval,manifestSha256);
  const binding=makeBindings().net;
  const claim={run,task:networkTask,manifestSha256};
  if(mode==='stage') {
    fs.mkdirSync(path.dirname(directory),{recursive:true});
    fs.mkdirSync(directory);
    save(runtimeFile('stage.claim.json'),claim);
  } else {
    assert.deepEqual(read(runtimeFile('stage-complete.json')),claim);
    if(mode==='run') save(runtimeFile('dispatch.claim.json'),claim);
    else assert.deepEqual(read(runtimeFile('dispatch.claim.json')),claim);
  }
  const transport=transportFactory(path.join(directory,'transport'),broker);
  if(mode==='stage') {
    transport.ping();
    transport.remote(`$ErrorActionPreference='Stop';if(Test-Path -LiteralPath ${quote(guestRoot)}){throw 'R18_MAIN_ROOT_COLLISION'};`+
      plainRootCommand(networkRoot,networkTask,outputRoot));
    for(const file of ['context-source.ps1','probe.ps1']) {
      const data=bytes(path.join(staticRoot,file));
      transport.stage(guestFile(file),data);
      transport.remote(`$ErrorActionPreference='Stop';if((Get-FileHash -LiteralPath ${quote(guestFile(file))} -Algorithm SHA256).Hash.ToLowerInvariant()-cne${quote(digest(data))}){throw 'R18_OFFLINE_STAGE_PIN'}`);
    }
    save(runtimeFile('stage-complete.json'),claim);
  } else if(mode==='run') {
    transport.remote(binding.script);
  } else if(mode==='fetch') {
    const response=transport.fetch(guestFile('network-result.json'));
    const result=JSON.parse(response.toString('utf8'));
    assert(scoped(result),'R18_OFFLINE_RESULT_SCOPE');
    const file=runtimeFile('network-result.json');
    if(fs.existsSync(file)) assert(response.equals(bytes(file)),'R18_OFFLINE_READBACK_DRIFT');
    else fs.writeFileSync(file,response,{flag:'wx'});
    if(result.status==='R18_OFFLINE_CONTEXT_PASS') validateOfflineResult(result);
    return {run,task:networkTask,status:result.status,vmActions:transport.vmActions};
  } else {
    const result=read(runtimeFile('network-result.json'));
    assert(scoped(result),'R18_OFFLINE_RESULT_SCOPE');
    save(runtimeFile('cleanup.claim.json'),claim);
    transport.remote(cleanupCommand(binding));
    const cleanup=transport.fetch(guestFile('cleanup.json'));
    const xml=transport.fetch(guestFile('task.xml'));
    verifyCleanup(JSON.parse(cleanup),xml);
    fs.writeFileSync(runtimeFile('cleanup.json'),cleanup,{flag:'wx'});
    fs.writeFileSync(runtimeFile('task.xml'),xml,{flag:'wx'});
  }
  return {run,task:networkTask,mode,vmActions:transport.vmActions};
}

if(process.argv[1] && fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))) {
  console.log(JSON.stringify(await networkAction(process.argv[2])));
}
