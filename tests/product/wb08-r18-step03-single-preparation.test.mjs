import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {makeBindings,prepareDeployment} from '../../artifacts/WB-08/r18-step03-single-20261120/build.mjs';
import {account,assertAuthorization,chainRoot,cleanupCommand,digest,guestRoot,json,networkRoot,networkTask,pin,read,repo,root,run,task,verifyBytes}
  from '../../artifacts/WB-08/r18-step03-single-20261120/local-tools/common.mjs';
import {assertNormalClose,driveStagedRun,driverAction} from '../../artifacts/WB-08/r18-step03-single-20261120/local-tools/driver.mjs';
import {networkAction,validateOfflineResult} from '../../artifacts/WB-08/r18-step03-single-20261120/local-tools/network.mjs';

const locked=read(path.join(root,'manifest.json'));
const runner=read(path.join(root,'payload/runner/runner-config.json'));
const lock=fs.readFileSync(path.join(root,'manifest.sha256'),'utf8').trim();
const baseline='e4c94a3b9d56f25b89e22d64e02c47e759ea2d61';
const sources=['desktop','package.json','pnpm-lock.yaml'];
const drift=spawnSync('git',['diff','--quiet',baseline,'--',...sources],{cwd:repo});
assert.ok(drift.status===0||drift.status===1,drift.stderr?.toString());
const originalSourceError=error=>error.status===1&&
  error.message.includes(`git diff --exit-code ${baseline} -- ${sources.join(' ')}`);
const runtimeState=()=>['authorization.json','state',run].map(name=>{
  const file=path.join(root,name);
  return fs.existsSync(file)?fs.statSync(file).mtimeMs:null;
});

test('local preparation binds the archived package to its original product sources and preserves the run state',async()=>{
  const before=runtimeState();
  if(drift.status===0){
    const {manifest,manifestSha256,parser,vmActions}=await prepareDeployment();
    assert.deepEqual(manifest,locked);
    assert.equal(manifestSha256,lock);
    assert.equal(vmActions,0);
    assert.match(parser.version,/^5\.1\./u);
    assert(parser.files>=50);
  }else{
    await assert.rejects(prepareDeployment(),originalSourceError);
  }
  const manifest=locked;
  assert.equal(digest(fs.readFileSync(path.join(root,'manifest.json'))),lock);
  const receipt=read(path.join(root,'local-preflight.json'));
  assert.deepEqual([receipt.run,receipt.manifestSha256,receipt.vmActions],[run,lock,0]);
  assert.deepEqual([manifest.run,manifest.task,manifest.networkTask,manifest.guestRoot,manifest.networkRoot],
    [run,task,networkTask,guestRoot,networkRoot]);
  assert.deepEqual(manifest.guestProtection,{additionalRoots:63,protectionPaths:917,flatEvidenceFiles:10,absentPaths:1});
  assert.deepEqual([manifest.hostProtection.roots,manifest.hostProtection.flatEvidenceFiles],[43,109]);
  assert.deepEqual([manifest.closeout.commit,manifest.closeout.files,manifest.closeout.remaining,manifest.closeout.originalCloseStatus],
    ['87031f991015f26c13786f00636f5dd1b03c5d18',92,false,'UNKNOWN']);
  assert.equal(manifest.closeout.frozenR17Sha256,'6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850');
  assert.deepEqual([runner.preCreateBudgetMs,runner.maxStarts,runner.fullR4Allowed,runner.ocrAllowed],[30000,1,false,false]);
  assert.equal(manifest.chainTemplate.find(row=>row.name==='runtime-facts-seal.json').runtime,true);
  const basic=read(path.join(root,'payload/basic/transfer/special-config.json'));
  assert.deepEqual([basic.expectedMaterialCount,basic.input.bytes,basic.input.sha256],
    [1,212,'2add9ce65f44b66be2245d8a9685d22379b7b0f45f87b1d41af138e24537a1a2']);
  assert.equal(manifest.materialPins.length,2);
  for(const row of manifest.materialPins) assert.deepEqual([row.bytes,row.sha256],[212,basic.input.sha256]);
  assert.deepEqual(runtimeState(),before);
});

test('both local preflights leave run state intact and the authorization gate rejects missing approval',async t=>{
  const before=runtimeState();
  const noTransport=()=>assert.fail('transport accessed during local preparation');
  for(const action of [networkAction,driverAction]) {
    const preflight=action('preflight',{broker:noTransport,transportFactory:noTransport});
    if(drift.status===0){
      const local=await preflight;
      assert.deepEqual([local.vmActions,local.manifestSha256],[0,lock]);
    }else{
      await assert.rejects(preflight,originalSourceError);
    }
  }
  assert.throws(()=>assertAuthorization(path.join(temporary(t),'authorization.json'),lock),/ENOENT.*authorization\.json/u);
  assert.deepEqual(runtimeState(),before);
});

test('offline evidence requires exactly one disconnected Ethernet0, independent task cleanup and no actions',()=>{
  const receipt=read(path.resolve(root,'../p3-readiness-verify-20261120/network-prerequisite/network-result.json'));
  receipt.run=run;
  receipt.kind='WB08_R18_NETWORK_PREREQUISITE';
  receipt.status='R18_OFFLINE_CONTEXT_PASS';
  assert.equal(validateOfflineResult(receipt),receipt);
  for(const change of [
    item=>{item.network[0].status='Up';},item=>{item.network[0].name='Ethernet1';},
    item=>{item.network.push({...item.network[0]});},item=>{item.productStarts=1;},
    item=>{item.diagnosticGuestRootExists=true;},item=>{item.flatEvidenceFiles[0].sha256='0'.repeat(64);},
  ]) {
    const bad=structuredClone(receipt);
    change(bad);
    assert.throws(()=>validateOfflineResult(bad),/R18_OFFLINE/u);
  }
  const {main,net}=makeBindings();
  for (const [binding,expected] of [[main,locked.taskArguments.main],[net,locked.taskArguments.network]]) {
    assert.equal(digest(binding.argument),expected);
    assert.match(binding.script,/-LogonType Interactive -RunLevel Limited/u);
    assert.match(binding.script,/-MultipleInstances IgnoreNew/u);
    assert(binding.script.indexOf('task-dispatch.claim')<binding.script.indexOf('Register-ScheduledTask'));
    assert.equal([...binding.script.matchAll(/\bStart-ScheduledTask\b/gu)].length,1);
    const cleanup=cleanupCommand(binding);
    assert(cleanup.indexOf('Export-ScheduledTask')<cleanup.indexOf('Unregister-ScheduledTask'));
    assert.doesNotMatch(cleanup,/Stop-ScheduledTask|Stop-Process|CloseMainWindow/u);
  }
});

function temporary(t) {
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-r18-package-test-'));
  t.after(()=>{
    const actual=fs.realpathSync(folder);
    assert.equal(path.dirname(actual),fs.realpathSync(os.tmpdir()));
    assert(path.basename(actual).startsWith('wb08-r18-package-test-'));
    fs.rmSync(actual,{recursive:true});
  });
  return folder;
}

const workspaceId='1677d2e9-974e-4962-9c35-8c48849bcfca';
const configSha='1'.repeat(64), scanSha='a'.repeat(64), resolveSha='b'.repeat(64), chainSha='c'.repeat(64);
const reports={
  admission:{status:'READ_ONLY_ADMISSION_PASS'},start:{status:'SPECIAL_PRODUCT_STARTED'},
  create:{status:'SINGLE_CASE_CREATED',workspace:{workspaceId}},
  import:{stage:'confirmed-once',selected:['TXT']},verifyImport:{status:'PASS'},
  parse:{status:'NOT_EXECUTED',reason:'SPECIAL_STAY02_NO_OCR_NO03',remainedOnPage:'02'},
  observeParse:{specialStatus:'TXT_PARSE_PASS_NO_OCR',workspaceId},exportSettled:{complete:true,materials:1},
  categories:{status:'POLICY_READ_ON02',policyValidationPassed:true,entered03:false},
  detect:{status:'SUBMITTED_ON02_ONCE',entered03:false},recognize:{status:'RECEIPT_OBSERVED'},capture:{complete:true},
  review:{status:'GROUP_PREPARATION_VIEW_ONLY'},group:{status:'SUBMITTED_REQUIRES_RESOLVE_AUDIT',submitted:true},
  resolve:{status:'RESOLVE_OBSERVED_REQUIRES_AUDIT',scanSha256:scanSha,resolveSha256:resolveSha},
  snapshot:{status:'READ_REVIEW_DATA_REFRESH_SUBMITTED',scanContainerSha256:scanSha,resolveContainerSha256:resolveSha},
};

function replay(t,fault) {
  const workRoot=temporary(t);
  const file=name=>path.win32.join(guestRoot,name);
  const store=new Map([
    [file('mailbox/ready.json'),json({run,configSha,productStarts:0})],
    [file('before.json'),json({run})],
    [file('result.json'),json({run})],
  ]);
  const seen=[];
  const proved=[];
  function put(name,data) {
    assert(!store.has(name),'would overwrite '+name);
    store.set(name,data);
    return {path:name,...pin(data)};
  }
  const transport={
    publish(name,data) {
      put(name,data);
      const requestToken=path.win32.basename(name).match(/^request-(\d{4})\.json$/u);
      if(!requestToken) {proved.push(path.win32.basename(name));return;}
      const {id,phase,index,manifestSha256}=JSON.parse(data);
      assert.equal(manifestSha256,phase==='basic'?locked.basic.manifestSha256:chainSha);
      assert.equal(index,seen.length+1);
      seen.push(id);
      if(id==='finish')return;
      const report=structuredClone(reports[id]);
      if(id===fault)report.status='SUBMISSION_UNKNOWN';
      const files=[];
      if(id==='observeParse') {
        for(const leaf of ['product-bound.json','product-launch.intent.json','step01-materials.json','parse-proof.json']) {
          files.push(put(file(leaf),json({id,leaf,workspace:{workspaceId}})));
        }
      }
      if(id==='capture'||id==='exportSettled'){
        const name=(id==='capture'?'review-capture-':'step02-settled-')+'20261120T'+String(index).padStart(13,'0')+'Z.json';
        report.path=path.win32.join(chainRoot,name);
        files.push(put(report.path,json({id,index})));
      }
      put(file('mailbox/response-'+requestToken[1]+'.json'),json({run,index,phase,id,report,files}));
    },
    awaitFile(name){assert(store.has(name),name);},
    fetch(name,row) {
      assert(store.has(name),name);
      const data=store.get(name);
      if(row)verifyBytes(data,row);
      return data;
    },
  };
  const live=async (_transport,_manifest,work,requestedWorkspace)=>{
    assert.equal(requestedWorkspace,workspaceId);
    assert.equal(fs.readdirSync(path.join(work,'facts')).length,4);
    return {manifestSha256:chainSha,audit:{
      scan(evidence){
        assert.equal(JSON.parse(evidence.captureBytes).id,'capture');
        assert.equal(JSON.parse(evidence.settledBytes).id,'exportSettled');
        return {run,status:'CURRENT_SCAN_VALID',valid:true,workspaceId,sourceBindings:[{}],scanContainerSha256:scanSha};
      },
      resolve:()=>({run,status:'CURRENT_RESOLVE_VALID',workspaceId,scanSha256:scanSha,resolveSha256:resolveSha}),
      snapshot:()=>({step3Pass:true,workspaceId,completion:{valid:true,resolveContainerSha256:resolveSha}}),
    }};
  };
  return {seen,proved,workRoot,promise:driveStagedRun({transport,manifest:locked,workRoot,configSha,buildLiveChain:live})};
}

test('mock transport sends one complete checked flow and round-trips both independent proofs',async t=>{
  const replayed=replay(t);
  const outcome=await replayed.promise;
  assert.equal(outcome.step3Pass,true);
  assert.deepEqual(replayed.seen,[...runner.sequence.map(row=>row.id),'finish']);
  assert.deepEqual(replayed.proved,['step03-current-scan-valid.json','step03-resolve-valid.json']);
  assert.equal(replayed.seen.filter(name=>name==='start').length,1);
  assert.equal(read(path.join(replayed.workRoot,'host-chain-result.json')).ocrAllowed,false);
});

test('unknown recognition submission ends the mock drive without another request, audit proof or finish',async t=>{
  const replayed=replay(t,'detect');
  await assert.rejects(replayed.promise,/R18_FAILED_DETECT/u);
  assert.equal(replayed.seen.at(-1),'detect');
  assert.equal(replayed.seen.filter(name=>name==='detect').length,1);
  assert.deepEqual(replayed.proved,[]);
  assert(!fs.existsSync(path.join(replayed.workRoot,'host-chain-result.json')));
});

test('a launched process is eligible for task cleanup only with same-instance non-forced normal close proof',()=>{
  const anchor={mainPid:6524,startedUtc:'2026-11-20T00:00:00.0000000Z',session:1,account,windowClass:'Chrome_WidgetWin_1'};
  const close={status:'CLOSED',forceUsed:false,closeCalls:1,normalCloseRequested:true,remainingChecked:true,remaining:[],error:null,
    exitProof:{checked:true,exited:true,pid:6524,startedUtc:anchor.startedUtc,exitUtc:'2026-11-20T00:00:01.0000000Z',
      source:'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE'}};
  const result={run,anchor,close,starts:1,fullR4Allowed:false,ocrAllowed:false};
  assert.doesNotThrow(()=>assertNormalClose(result,structuredClone(close)));
  for (const change of [
    item=>{item.status='UNKNOWN';},item=>{item.forceUsed=true;},item=>{item.exitProof.pid++;},
    item=>{item.exitProof.startedUtc=item.exitProof.exitUtc;},item=>{item.remaining=[{ProcessId:123}];},
  ]) {
    const rejected=structuredClone(close);
    change(rejected);
    assert.throws(()=>assertNormalClose({...result,close:rejected},rejected),/R18_CLOSE/u);
  }
});
