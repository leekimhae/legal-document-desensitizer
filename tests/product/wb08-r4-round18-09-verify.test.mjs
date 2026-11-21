import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {win32} from 'node:path';
import test from 'node:test';
import {assertAuthorization} from '../../artifacts/WB-08/r4-round18-20261121-09/local-tools/common.mjs';
import {validateOfflineResult} from '../../artifacts/WB-08/r4-round18-20261121-09/local-tools/network.mjs';

const dir=new URL('../../artifacts/WB-08/r4-round18-20261121-09/',import.meta.url);
const bytes=name=>readFileSync(new URL(name,dir));
const json=name=>JSON.parse(bytes(name).toString('utf8').replace(/^\uFEFF/u,''));
const sha=data=>createHash('sha256').update(data).digest('hex');
const main=name=>json('state/main/'+name);
const summary=json('execution-verification.json');
const manifest=json('manifest.json');
const terminal=main('result.json');
const readback=main('administrative-readback.json');
const offline=json('state/network/network-result.json');

test('only the authorized manifest was dispatched and the offline task is unregistered',()=>{
  const sha256=sha(bytes('manifest.json'));
  assert.equal(summary.manifestSha256,sha256);
  assertAuthorization(new URL('authorization.json',dir),sha256);
  assert.deepEqual(summary.bridge,json('state/bridge-ready.json'));
  assert.equal(summary.bridge.state,'READY');
  assert(Date.parse(summary.bridge.checkedAt)<Date.parse(summary.bridge.expiresAt));
  assert.equal(manifest.businessSteps.length,113);
  validateOfflineResult(offline);
  for(const [folder,name,scope] of [
    ['network','dispatch.claim.json',summary.network],['main','dispatch.claim',summary.main],
  ]){
    assert.deepEqual(json('state/'+folder+'/'+name),{run:manifest.run,task:scope.task,manifestSha256:sha256});
    assert.equal(scope.dispatches,1);
  }
  const networkXml=bytes('state/network/task.xml');
  assert.deepEqual(json('state/network/cleanup.json'),{
    task:manifest.networkTask,remaining:false,forceUsed:false,xmlSha256:sha(networkXml),
  });
  assert.equal(summary.network.remaining,false);
  assert.equal(main('verified.json').manifestSha256,sha256);
  for(const [name,digest] of Object.entries(summary.evidence)){
    assert.match(name,/^(?:authorization\.json|manifest\.json|state\/[a-zA-Z0-9./_-]+)$/u);
    assert(!name.split('/').includes('..'));
    assert.equal(sha(bytes(name)),digest,name);
  }
});

test('the terminal record and administrative state substantiate close and cleanup',()=>{
  assert.equal(summary.main.status,terminal.status);
  assert.deepEqual(summary.main.fault,terminal.fault);
  assert.equal(summary.main.starts,readback.launchDirectories.length);
  assert.equal(summary.main.forceUsed,false);
  assert.equal(readback.tasks[0].name,manifest.task);
  assert.deepEqual(readback.tasks[1],{name:manifest.networkTask,remaining:false});
  assert(terminal.closes.every(close=>close.forceUsed===false));
  if(summary.main.closeStatus==='CLOSED'){
    assert(terminal.closes.length>0);
    for(const close of terminal.closes){
      assert.equal(close.status,'CLOSED');
      assert.equal(close.closeCalls,1);
      assert.equal(close.normalCloseRequested,true);
      assert.equal(close.remainingChecked,true);
      assert.deepEqual(close.remaining,[]);
      const exit=close.exitProof;
      assert(exit.checked&&exit.exited&&exit.source==='GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE');
      assert(Date.parse(exit.exitUtc)>Date.parse(exit.startedUtc));
    }
    const product=main('guest-product-bound.json');
    assert.equal(terminal.closes[0].exitProof.pid,product.mainPid);
    assert.equal(terminal.closes[0].exitProof.startedUtc,product.startedUtc);
    const xml=bytes('state/main/task.xml');
    assert(xml.toString('utf8').includes('<URI>\\'+manifest.task+'</URI>'));
    assert.deepEqual(main('cleanup.json'),{task:manifest.task,remaining:false,forceUsed:false,xmlSha256:sha(xml)});
    assert.equal(summary.main.remaining,false);
  }else{
    assert.equal(summary.main.closeStatus,'UNKNOWN');
    assert.equal(summary.main.remaining,true);
    assert(terminal.closes.some(close=>close.status==='UNKNOWN'));
  }
});

test('the completed checks, starting snapshot and captured startup timings match the archived bytes',()=>{
  for(const id of summary.completed){
    const completed=main('completed-'+id+'.json');
    assert.equal(completed.sha256,sha(bytes('state/main/response-'+completed.seq+'.json')));
  }
  assert.deepEqual(Object.keys(summary.checkpoints),['B01','B02','B03','B04','B05','B06','B07','B08','B09']);
  const before=bytes('state/main/guest-before.json');
  const after=bytes('state/main/guest-after.json');
  assert(before.equals(after));
  assert(bytes('state/main/before.json').equals(bytes('state/main/after.json')));
  assert.equal(summary.protection.guestSha256,sha(before));
  assert.equal(summary.protection.host,'MATCH');
  assert.equal(summary.protection.guest,'MATCH');
  assert.equal(terminal.protectionUnchanged,true);
  assert.equal(JSON.parse(before).releaseSnapshotAlgorithm,'WB08-RELEASE-TREE-METADATA-V1');
  assert.deepEqual(readback.flatEvidence,offline.flatEvidenceFiles);
  const file=name=>readback.files.find(row=>row.name===name);
  const timing=summary.snapshot;
  assert.equal(timing.startedUtc,readback.tasks[0].lastRunUtc);
  assert.equal(timing.beforeUtc,file('before.json').updatedUtc);
  assert.equal(timing.beforeMs,Date.parse(timing.beforeUtc)-Date.parse(timing.startedUtc));
  assert.equal(timing.guestDispatchToBeforeMs,Date.parse(timing.beforeUtc)-Date.parse(file('task-dispatch.claim').createdUtc));
  assert.equal(timing.bytesEach,before.length);
  const startup=readback.recovery.find(row=>row.key==='productName');
  const raw=bytes('state/main/workspace-recovery.json');
  assert.deepEqual(raw,Buffer.from(startup.base64,'base64'));
  assert.equal(sha(raw),startup.sha256);
  assert(Date.parse(startup.updatedUtc)>Date.parse(main('guest-product-bound.json').startedUtc));
  assert.deepEqual(JSON.parse(raw),summary.workspaceRecovery.phases);
  const packet=main('guest-evidence-packet.json');
  assert.equal(packet.allCrcVerified,true);
  assert.equal(packet.sha256,sha(bytes('state/main/guest-evidence-packet.zip')));
  assert.equal(packet.sha256,summary.guestPacket.sha256);
  assert.equal(Object.keys(packet.members).length,21);
  assert.deepEqual(packet.members['before.json'],{bytes:before.length,sha256:sha(before)});
  assert.deepEqual(packet.members['after.json'],{bytes:after.length,sha256:sha(after)});
});

test('B01 submitted directory confirmation, stopped while observing the workspace and never reached import',()=>{
  assert.equal(summary.overall,'STOPPED_AT_B01_CREATE_WORKSPACE_OBSERVE_FAILED');
  assert.deepEqual(summary.completed,['start']);
  assert.equal(main('response-1.json').report.status,'STARTED');
  assert.equal(main('guest-r18-pre-create-first.json').status,'READY_TO_FILL');
  assert.equal(main('guest-r18-pre-create-filled.json').status,'READY_TO_CREATE');
  assert.equal(main('guest-parent-intent.json').selected,win32.join(manifest.outputRoot,'positive'));
  assert.equal(main('guest-create-intent.json').expectedPublishRoot,
    win32.join(manifest.outputRoot,'positive','02_Agent脱敏材料'));
  assert.deepEqual(main('guest-request-2.json'),{run:manifest.run,id:'create',seq:2});
  assert.deepEqual(terminal.fault,{
    stage:'create',phase:'workspace-observe',code:'R18_CREATE_WORKSPACE_OBSERVE_FAILED',
    exceptionType:'System.Management.Automation.RuntimeException',hresult:-2146233087,
    createDialogCancellation:'DIALOG_ABSENT',
  });
  assert.equal(terminal.requests,2);
  assert.equal(summary.preCreate.parentSelectionIntentRecorded,true);
  assert.deepEqual(summary.preCreate.workspaceObservation,readback.createObservation);
  assert.deepEqual(readback.createObservation,{
    status:'SCOPED_WORKSPACE_NOT_VERIFIED',newCaseCandidates:0,verified:[],publishRootPresent:false,
  });
  assert.deepEqual(summary.import,{created:false,confirmationIntentRecorded:false,submitted:false,receiptVerified:false});
  assert.equal(summary.checkpoints.B01,'CREATE_WORKSPACE_OBSERVE_STOPPED');
  for(const id of ['B02','B03','B04','B05','B06','B07','B08','B09']){
    assert.equal(summary.checkpoints[id],'NOT_RUN');
  }
  assert.deepEqual(main('host-run-fault.json'),{
    code:'R18_TERMINAL_STOP',dispatchedOnce:true,businessRerun:false,operatorRequests:0,
  });
  assert(readback.files.every(row=>![
    'positive-case.json','response-2.json','request-3.json','import-intent.json','step01-materials.json',
  ].includes(row.name)));
});

