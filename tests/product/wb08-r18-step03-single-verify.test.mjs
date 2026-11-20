import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {makeBindings} from '../../artifacts/WB-08/r18-step03-single-20261120/build.mjs';
import {assertAuthorization,bytes,digest,networkTask,read,root,run,task} from
  '../../artifacts/WB-08/r18-step03-single-20261120/local-tools/common.mjs';
import {assertNormalClose} from '../../artifacts/WB-08/r18-step03-single-20261120/local-tools/driver.mjs';
import {validateOfflineResult} from '../../artifacts/WB-08/r18-step03-single-20261120/local-tools/network.mjs';

const manifestSha256='f2b30fc22adce02e3716becc81b25269c9fb8040170eea6c7144525639ee1889';
const local=name=>path.join(root,name);
const network=name=>local('state/network/'+name);
const main=name=>local('state/main/'+name);
const receipt=name=>read(main('received/'+name));

test('recorded authorization binds the same locked single-run package and both one-time task claims',()=>{
  assert.equal(digest(bytes(local('manifest.json'))),manifestSha256);
  assert.doesNotThrow(()=>assertAuthorization(local('authorization.json'),manifestSha256));
  assert.deepEqual(read(network('stage.claim.json')),{run,task:networkTask,manifestSha256});
  assert.deepEqual(read(network('dispatch.claim.json')),read(network('stage-complete.json')));
  assert.deepEqual(read(main('stage.claim.json')),{run,task,manifestSha256});
  assert.deepEqual(read(main('run-dispatch.claim.json')),read(main('stage.claim.json')));
  const staged=read(main('stage-complete.json'));
  assert.match(staged.networkSnapshotSha256,/^[a-f0-9]{64}$/u);
  assert.deepEqual(staged,{run,task,manifestSha256,networkSnapshotSha256:staged.networkSnapshotSha256});
});

test('the offline prerequisite passed with no starts or UIA and was unregistered with its original XML',()=>{
  const result=validateOfflineResult(read(network('network-result.json')));
  assert.deepEqual(result.network,[{name:'Ethernet0',status:'Disconnected'}]);
  assert.deepEqual(read(network('cleanup.claim.json')),read(network('dispatch.claim.json')));
  assert.deepEqual(read(network('cleanup.json')),
    {task:networkTask,remaining:false,forceUsed:false,xmlSha256:digest(bytes(network('task.xml')))});
});

test('the captured host and guest comparisons bind the archived originals',()=>{
  const summary=read(local('execution-verification.json'));
  const before=read(main('host-protection-before.json'));
  const after=read(main('host-protection-after.json'));
  assert.equal(summary.run,run);
  assert.equal(summary.manifestSha256,manifestSha256);
  assert.deepEqual(after,before);
  assert.deepEqual(summary.hostProtection,{unchanged:true,beforeSha256:digest(bytes(main('host-protection-before.json'))),
    afterSha256:digest(bytes(main('host-protection-after.json'))),
    offlineSnapshotSha256:read(main('stage-complete.json')).networkSnapshotSha256});
  assert.equal(summary.guestProtection.beforeSha256,digest(bytes(main('received/before.json'))));
  assert.equal(summary.guestProtection.afterSha256,digest(bytes(main('received/after.json'))));
  const beforeGuest=receipt('before.json');
  const afterGuest=receipt('after.json');
  assert.deepEqual(beforeGuest.network,afterGuest.network);
  assert.deepEqual(beforeGuest.protection,afterGuest.protection);
  assert.equal(afterGuest.protectionUnchanged,true);
  assert.equal(afterGuest.networkUnchanged,true);
  assert.equal(beforeGuest.protection.additionalRoots.length,63);
  assert.equal(beforeGuest.protection.flatEvidenceFiles.length,10);
  const counts=read(local('manifest.json')).guestProtection;
  assert.equal(beforeGuest.protection.directories.length+beforeGuest.protection.files.length+
    beforeGuest.protection.installPins.length+beforeGuest.protection.additionalRoots.length+counts.absentPaths,917);
  assert.equal(summary.closure.vmActions,0);
  assert.equal(summary.closure.parser.files,54);
});

test('the only launch used the original entry and the run stopped on the creation deadline',()=>{
  const summary=read(local('execution-verification.json'));
  const requests=fs.readdirSync(main('')).filter(name=>/^request-\d{4}\.json$/u.test(name)).sort();
  const steps=requests.map(name=>{
    const row=read(main(name));
    assert.equal(row.run,run);
    assert.equal(row.manifestSha256,read(local('manifest.json')).basic.manifestSha256);
    return {index:row.index,phase:row.phase,id:row.id};
  });
  assert.deepEqual(steps.map(row=>row.id),['admission','start','create']);
  assert.deepEqual(summary.requests,steps);
  for(const item of summary.completed) {
    const name='response-'+String(item.index).padStart(4,'0')+'.json';
    const row=receipt(name);
    assert.deepEqual(item,{index:row.index,phase:row.phase,id:row.id,status:row.report.status,sha256:digest(bytes(main('received/'+name)))});
  }
  assert.deepEqual(summary.completed.map(row=>row.status),['READ_ONLY_ADMISSION_PASS','SPECIAL_PRODUCT_STARTED']);
  assert.equal(fs.existsSync(main('received/response-0003.json')),false);
  const launcher=receipt('product-launch.intent.json');
  assert.deepEqual([launcher.launcher,launcher.arguments,launcher.recognitionClicks,launcher.fullR4],['cmd.exe','/d /c start-portable.cmd',0,false]);
  assert.match(launcher.entry,/\\start-portable\.cmd$/u);
  assert.equal(receipt('product-start.claim.json').maxStarts,1);
  assert.equal(receipt('product-bound.json').mainPid,receipt('anchor.json').mainPid);
  assert.deepEqual(summary.firstFault,{stage:'create',code:'R18_PRE_CREATE_BLOCKED'});
  const pre=receipt('r18-pre-create-first.json');
  assert.deepEqual([pre.status,pre.reason,pre.attempts,pre.elapsedMs],['TIMEOUT','BUDGET_EXHAUSTED',29,30358]);
  assert.deepEqual([pre.tree.status,pre.tree.count,pre.tree.ownedChildCount,pre.tree.caseLabelCount,pre.tree.createButtonCount,
    pre.tree.busyCount,pre.tree.errorCount],['PENDING_INITIAL_STATUS',117,1,1,1,2,0]);
  assert.equal(summary.createIntent,false);
  assert.equal(fs.existsSync(main('chain')),false);
  const terminated=read(main('host-terminated.json'));
  assert.deepEqual([terminated.run,terminated.status,terminated.retryAllowed,terminated.forceUsed],[run,'FAIL',false,false]);
  const transportId=terminated.firstFault.match(/^R18_TRANSPORT_FAILED run-guest ([\da-f-]{36})$/u)?.[1];
  assert(transportId);
  const brokerReceipt=read(main('transport/'+transportId+'.json'));
  assert.deepEqual([brokerReceipt.action,brokerReceipt.response.ok,brokerReceipt.response.data.exitCode],['run-guest',false,1]);
});

test('the execution readback captures the pending task and unproven same-instance exit',()=>{
  const summary=read(local('execution-verification.json'));
  const result=receipt('result.json');
  const close=receipt('close-proof.json');
  assert.equal(summary.verdict,result.status);
  assert.equal(summary.closeStatus,close.status);
  assert.equal(result.status,'FAIL');
  assert.equal(result.run,run);
  assert.deepEqual([result.starts,result.chainFinished],[1,false]);
  assert.deepEqual([result.fullR4Allowed,result.ocrAllowed,close.forceUsed],[false,false,false]);
  assert.deepEqual(close,result.close);
  assert.deepEqual([close.status,close.closeCalls,close.normalCloseRequested,close.remainingChecked,close.exitProof],['UNKNOWN',1,true,false,null]);
  assert.throws(()=>assertNormalClose(result,close),/R18_CLOSE_NOT_PROVEN/u);
  const inventory=receipt('execution-inventory.json');
  assert.deepEqual([inventory.run,inventory.task,inventory.taskState,inventory.remaining],[run,task,'Ready',true]);
  assert.equal(summary.mainTaskRemaining,true);
  for(const row of inventory.files) {
    if(row.exists) {
      const data=bytes(main('received/'+row.name));
      assert.deepEqual([data.length,digest(data)],[row.bytes,row.sha256]);
    }
  }
  const namesAbsent=inventory.files.filter(row=>!row.exists).map(row=>row.name);
  assert.deepEqual(namesAbsent,['r18-pre-create-filled.json','r18-fill.intent.json','create-intent.json',
    'parent-intent.json','positive-case.json','import-intent.json','step02-activation-intent.json','parse-proof.json']);
  assert.equal(fs.existsSync(main('cleanup.claim.json')),false);
});

test('manual close confirmation authorizes the scoped task removal without changing the execution verdict',()=>{
  const manual=read(local('manual-close-confirmation.json'));
  assert.deepEqual([manual.run,manual.task,manual.source,manual.guestWindowAbsentConfirmed,manual.originalCloseStatus,manual.samePidStartExitVerified],
    [run,task,'USER_MESSAGE_THIS_TURN',true,'UNKNOWN',false]);
  const cleanup=receipt('completed-task-cleanup.json');
  assert.deepEqual([cleanup.run,cleanup.task,cleanup.status,cleanup.remaining,cleanup.forceUsed],
    [run,task,'COMPLETED_TASK_REMOVED',false,false]);
  assert.deepEqual([cleanup.productStartsAdded,cleanup.uiaSamplesAdded,cleanup.closeCallsAdded],[0,0,0]);
  assert.deepEqual([cleanup.originalStatus,cleanup.originalCloseStatus,cleanup.processExitVerified,cleanup.productCloseSource,cleanup.role],
    ['FAIL','UNKNOWN',false,'USER_REPORTED_NO_OPEN_PRODUCT_WINDOW','ADMINISTRATIVE_TASK_METADATA_ONLY']);
  const xml=bytes(main('received/task.xml'));
  assert.equal(cleanup.xmlSha256,digest(xml));
  const xmlText=xml.toString('utf8');
  const {main:binding}=makeBindings();
  assert(xmlText.includes('<URI>\\'+task+'</URI>'));
  assert(xmlText.includes('<Arguments>'+binding.argument+'</Arguments>'));
  assert.equal(cleanup.taskArgumentSha256,digest(binding.argument));
  assert.equal(cleanup.originalManifestSha256,manifestSha256);
  assert.equal(cleanup.guestManifestSha256,read(local('manifest.json')).basic.manifestSha256);
  for(const [field,file] of [['originalResultSha256',main('received/result.json')],['originalCloseSha256',main('received/close-proof.json')],
    ['manualCloseConfirmationSha256',local('manual-close-confirmation.json')]]) {
    assert.equal(cleanup[field],digest(bytes(file)));
  }
  const verification=read(local('administrative-closeout-verification.json'));
  const execution=read(local('execution-verification.json'));
  assert.deepEqual([verification.run,verification.task,verification.remaining,verification.manifestSha256,verification.xmlSha256],
    [run,task,false,manifestSha256,cleanup.xmlSha256]);
  assert.equal(verification.cleanupSha256,digest(bytes(main('received/completed-task-cleanup.json'))));
  const {current,...protection}=verification.hostProtection;
  assert.deepEqual(protection,execution.hostProtection);
  assert.deepEqual(current,read(main('host-protection-before.json')));
  assert.deepEqual(current,read(main('host-protection-after.json')));
  assert.equal(verification.closure.vmActions,0);
  assert.equal(verification.closure.parser.files,54);
});
