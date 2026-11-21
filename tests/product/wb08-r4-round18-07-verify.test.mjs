import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {win32} from 'node:path';
import test from 'node:test';
import {assertAuthorization} from '../../artifacts/WB-08/r4-round18-20261121-07/local-tools/common.mjs';
import {validateOfflineResult} from '../../artifacts/WB-08/r4-round18-20261121-07/local-tools/network.mjs';

const dir=new URL('../../artifacts/WB-08/r4-round18-20261121-07/',import.meta.url);
const bytes=name=>readFileSync(new URL(name,dir));
const json=name=>JSON.parse(bytes(name).toString('utf8').replace(/^\uFEFF/u,''));
const sha256=data=>createHash('sha256').update(data).digest('hex');
const main=name=>json('state/main/'+name);
const summary=json('execution-verification.json');
const terminal=main('result.json');
const readback=main('administrative-readback.json');
const offline=json('state/network/network-result.json');
const manifest=json('manifest.json');

test('one approved manifest binds the ready bridge, each single dispatch and all archived evidence', () => {
  const checksum=sha256(bytes('manifest.json'));
  assert.equal(summary.manifestSha256,checksum);
  assertAuthorization(new URL('authorization.json',dir),checksum);
  assert.deepEqual(summary.bridge,json('state/bridge-ready.json'));
  assert.equal(summary.bridge.state,'READY');
  assert(Date.parse(summary.bridge.checkedAt)<Date.parse(summary.bridge.expiresAt));
  assert.equal(manifest.businessSteps.length,113);
  for(const [name,digest] of Object.entries(summary.evidence)){
    assert.match(name,/^(?:authorization\.json|manifest\.json|state\/[a-zA-Z0-9./_-]+)$/u);
    assert(!name.split('/').includes('..'));
    assert.equal(sha256(bytes(name)),digest,name);
  }
  for(const [name,scope] of [['state/network/dispatch.claim.json',summary.network],['state/main/dispatch.claim',summary.main]]){
    assert.deepEqual(json(name),{run:summary.run,task:scope.task,manifestSha256:checksum});
    assert.equal(scope.dispatches,1);
  }
  assert.equal(main('verified.json').manifestSha256,checksum);
});

test('a retained query handle proves normal exit and both scheduled tasks are unregistered', () => {
  validateOfflineResult(offline);
  for(const [branch,record] of [['network',summary.network],['main',summary.main]]){
    const prefix='state/'+branch+'/';
    const xml=bytes(prefix+'task.xml');
    assert(xml.toString('utf8').includes('<URI>\\'+record.task+'</URI>'));
    assert.deepEqual(json(prefix+'cleanup.json'),{task:record.task,remaining:false,forceUsed:false,xmlSha256:sha256(xml)});
    assert.equal(record.remaining,false);
    assert.equal(record.forceUsed,false);
  }
  assert.equal(summary.main.xmlSha256,sha256(bytes('state/main/task.xml')));
  assert.equal(main('cleanup.claim').task,summary.main.task);
  assert.deepEqual(readback.tasks[1],{name:summary.network.task,remaining:false});
  assert.equal(readback.tasks[0].name,summary.main.task);
  assert.equal(readback.tasks[0].state,'Ready');
  assert.equal(readback.tasks[0].remaining,true);
  assert.equal(summary.main.manualCloseConfirmationPending,false);
  assert.equal(summary.main.closeStatus,'CLOSED');
  assert.equal(terminal.closes.length,1);
  const close=terminal.closes[0];
  assert.equal(close.status,'CLOSED');
  assert.equal(close.normalCloseRequested,true);
  assert.equal(close.closeCalls,1);
  assert.equal(close.forceUsed,false);
  assert.equal(close.remainingChecked,true);
  assert.deepEqual(close.remaining,[]);
  const product=main('guest-product-bound.json');
  const exit=close.exitProof;
  assert.deepEqual(exit,summary.main.exitProof);
  assert(exit.checked && exit.exited && exit.source==='GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE');
  assert.equal(exit.pid,product.mainPid);
  assert.equal(exit.startedUtc,product.startedUtc);
  assert(Date.parse(exit.exitUtc)>Date.parse(exit.startedUtc));
});

test('B01 finds a ready but unmatched editor and stops before writing the path with a closed receipt and the later checks are unobserved', () => {
  assert.equal(summary.overall,'STOPPED_AT_B01_CREATE_NATIVE_PATH_EDIT_WAIT');
  assert.deepEqual(summary.completed,['start']);
  assert.equal(main('completed-start.json').sha256,sha256(bytes('state/main/response-1.json')));
  assert.deepEqual(readback.launchDirectories,['launch-start']);
  assert.equal(main('guest-r18-pre-create-first.json').status,'READY_TO_FILL');
  assert.equal(main('guest-r18-pre-create-filled.json').status,'READY_TO_CREATE');
  assert.deepEqual(main('guest-create-intent.json').product,main('guest-product-bound.json'));
  assert.equal(main('guest-create-intent.json').expectedPublishRoot,win32.join(manifest.outputRoot,'positive','02_Agent脱敏材料'));
  assert.deepEqual(main('guest-request-2.json'),{run:summary.run,id:'create',seq:2});
  assert.equal(terminal.requests,2);
  assert.equal(terminal.status,'STOPPED');
  assert.deepEqual(terminal.fault,{stage:'create',phase:'native-path',code:'R18_NATIVE_PATH_EDIT_WAIT',
    exceptionType:'System.Management.Automation.RuntimeException',hresult:-2146233087,createDialogCancellation:'CANCEL_POSTED',
    nativePathDiagnostics:{editorCount:1,readyCount:1,primaryMatchCount:0,fallbackMatchCount:0,patternFound:false,
      isReadOnly:null,automationIdCategory:'UNRECOGNIZED'}});
  assert.deepEqual(terminal.fault,summary.main.fault);
  assert.equal(summary.preCreate.ownedDialogBound,true);
  assert.equal(summary.preCreate.toolPathWritten,false);
  const flow=bytes('payload/runner/pre-create.ps1');
  assert.equal(sha256(flow),manifest.files['payload/runner/pre-create.ps1'].sha256);
  assert.match(flow.toString('utf8'),/Wait-R18OwnedCreateDialog[^\n]+\r?\n[^\n]+New-R18PickerBinding[^\n]+\r?\n\s+\$pickerProgress\.binding = \$picker\r?\n\s+\$createProgress\.phase = 'native-path'/u);
  assert.deepEqual(main('host-run-fault.json'),{code:'R18_TERMINAL_STOP',dispatchedOnce:true,businessRerun:false,operatorRequests:0});
  assert(readback.files.every(row=>!['response-2.json','request-3.json','positive-case.json','parent-intent.json'].includes(row.name)));
  assert.equal(summary.checkpoints.B01,'STOPPED_AT_CREATE_NATIVE_PATH_EDIT_WAIT');
  for(let id=2;id<=9;id++)assert.equal(summary.checkpoints['B0'+id],'NOT_RUN');
});

test('snapshot timing, host and guest bytes and the independent evidence agree', () => {
  const before=bytes('state/main/guest-before.json');
  const {snapshot}=summary;
  const file=name=>readback.files.find(row=>row.name===name);
  assert.equal(snapshot.startedUtc,readback.tasks[0].lastRunUtc);
  assert.equal(snapshot.beforeUtc,file('before.json').updatedUtc);
  assert.equal(snapshot.readyUtc,file('ready.json').updatedUtc);
  assert.equal(snapshot.afterUtc,file('after.json').updatedUtc);
  assert.equal(snapshot.beforeMs,Date.parse(snapshot.beforeUtc)-Date.parse(snapshot.startedUtc));
  assert.equal(snapshot.readyMs,Date.parse(snapshot.readyUtc)-Date.parse(snapshot.startedUtc));
  assert.equal(snapshot.guestDispatchToBeforeMs,Date.parse(snapshot.beforeUtc)-Date.parse(file('task-dispatch.claim').createdUtc));
  assert.equal(snapshot.afterUpperBoundMs,Date.parse(snapshot.afterUtc)-Date.parse(file('create-intent.json').updatedUtc));
  assert.equal(snapshot.bytesEach,before.length);
  const guest=JSON.parse(before);
  assert.equal(guest.releaseSnapshotAlgorithm,'WB08-RELEASE-TREE-METADATA-V1');
  assert.equal(guest.existingReleases.length,6);
  assert.equal(guest.existingReleases.reduce((count,row)=>count+row.fileCount,0),124449);
  assert.equal(terminal.protectionUnchanged,true);
  assert(before.equals(bytes('state/main/guest-after.json')));
  assert(bytes('state/main/before.json').equals(bytes('state/main/after.json')));
  assert.equal(summary.protection.guestSha256,sha256(before));
  assert.deepEqual(readback.flatEvidence,offline.flatEvidenceFiles);
});

test('startup timings belong to this launch and evidence copies bind to the guest packet', () => {
  const record=readback.recovery.find(row=>row.key==='productName');
  const recovery=bytes('state/main/workspace-recovery.json');
  assert.deepEqual(recovery,Buffer.from(record.base64,'base64'));
  assert.equal(sha256(recovery),record.sha256);
  assert(Date.parse(record.updatedUtc)>Date.parse(main('guest-product-bound.json').startedUtc));
  assert.deepEqual(JSON.parse(recovery),summary.workspaceRecovery.phases);
  assert.equal(summary.workspaceRecovery.startupMs,6798);
  const packet=main('guest-evidence-packet.json');
  assert.equal(packet.allCrcVerified,true);
  const zip=bytes('state/main/guest-evidence-packet.zip');
  assert.equal(packet.sha256,sha256(zip));
  assert.equal(packet.sha256,summary.guestPacket.sha256);
  assert.equal(Object.keys(packet.members).length,summary.guestPacket.members);
  for(const name of ['before.json','after.json','create-intent.json','ready.json','request-2.json','r18-pre-create-first.json','r18-pre-create-filled.json']){
    const proof=bytes('state/main/guest-'+name);
    assert.deepEqual(packet.members[name],{sha256:sha256(proof),bytes:proof.length});
  }
});
