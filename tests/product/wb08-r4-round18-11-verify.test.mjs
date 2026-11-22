import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {assertAuthorization} from '../../artifacts/WB-08/r4-round18-20261122-11/local-tools/common.mjs';
import {validateOfflineResult} from '../../artifacts/WB-08/r4-round18-20261122-11/local-tools/network.mjs';
import {readCentralDirectory,readEntry} from '../../tools/portable/zip-read.mjs';

const directory=new URL('../../artifacts/WB-08/r4-round18-20261122-11/',import.meta.url);
const bytes=name=>readFileSync(new URL(name,directory));
const json=name=>JSON.parse(bytes(name));
const sha=data=>createHash('sha256').update(data).digest('hex');
const main=name=>json('state/main/'+name);
const summary=json('execution-verification.json');
const manifest=json('manifest.json');
const terminal=main('result.json');
const readback=main('administrative-readback.json');
const zip=fileURLToPath(new URL('state/main/guest-evidence-packet.zip',directory));
const member=name=>readEntry(zip,name).data;

test('one approved manifest binds the unexpired bridge, both single dispatches and all evidence bytes',()=>{
  const manifestSha256=sha(bytes('manifest.json'));
  assert.equal(summary.manifestSha256,manifestSha256);
  assertAuthorization(new URL('authorization.json',directory),manifestSha256);
  assert.deepEqual(summary.bridge,json('state/bridge-ready.json'));
  assert.equal(summary.bridge.state,'READY');
  assert(Date.parse(summary.bridge.checkedAt)<Date.parse(summary.bridge.expiresAt));
  assert.equal(manifest.businessSteps.length,113);
  assert.equal(main('verified.json').manifestSha256,manifestSha256);
  validateOfflineResult(json('state/network/network-result.json'));
  for(const [branch,name,receipt,claim] of [
    ['network',manifest.networkTask,summary.network,'dispatch.claim.json'],
    ['main',manifest.task,summary.main,'dispatch.claim'],
  ]){
    assert.equal(receipt.dispatches,1);
    assert.deepEqual(json(`state/${branch}/${claim}`),{run:manifest.run,task:name,manifestSha256});
    const xml=bytes(`state/${branch}/task.xml`);
    assert(xml.toString('utf8').includes('<URI>\\'+name+'</URI>'));
    assert.deepEqual(json(`state/${branch}/cleanup.json`),{task:name,remaining:false,forceUsed:false,xmlSha256:sha(xml)});
    assert.equal(receipt.remaining,false);
  }
  assert.equal(summary.network.status,'R18_OFFLINE_CONTEXT_PASS');
  assert.equal(Object.keys(summary.evidence).length,241);
  for(const [name,digest] of Object.entries(summary.evidence)){
    assert.match(name,/^(?:authorization\.json|manifest\.json|state\/[\w./-]+)$/u);
    assert(!name.split('/').includes('..'));
    assert.equal(sha(bytes(name)),digest,name);
  }
});

test('B01 verified one new workspace and exact on-disk copies of all six selected files',()=>{
  assert.equal(summary.checkpoints.B01,'PASS');
  assert.deepEqual(summary.completed,['start','create','import','verify-import']);
  for(const id of summary.completed){
    const proof=main('completed-'+id+'.json');
    assert.equal(proof.sha256,sha(bytes('state/main/response-'+proof.seq+'.json')));
    assert.equal(JSON.parse(member(`ack-${proof.seq}.json`)).decision,'advance');
  }
  const created=main('guest-positive-case.json'), receipt=main('step01-materials.json');
  assert.equal(main('response-2.json').report.status,'SINGLE_CASE_CREATED');
  assert.deepEqual(main('response-2.json').report.workspace,created);
  assert.equal(main('guest-r18-pre-create-first.json').status,'READY_TO_FILL');
  assert.equal(main('guest-r18-pre-create-filled.json').status,'READY_TO_CREATE');
  assert.equal(receipt.status,'PASS');
  assert.equal(receipt.workspace.workspaceId,created.workspaceId);
  assert.equal(receipt.receipt.workspaceId,created.workspaceId);
  assert.deepEqual(receipt.receipt.rejected,[]);
  assert.equal(receipt.receiptCount,1);
  assert.equal(receipt.materials.length,6);
  assert.equal(new Set(receipt.materials.map(m=>m.materialId)).size,6);
  const selection=main('response-3.json').report;
  assert.equal(selection.workspaceId,created.workspaceId);
  assert.equal(selection.selected.length,6);
  assert.deepEqual(summary.import,{selected:6,verified:6,receiptCount:1,allSourceReceiptStoredMatch:true});
  for(const material of receipt.materials){
    assert.equal(material.receiptBytes,material.sourceBytes);
    assert.equal(material.storedBytes,material.sourceBytes);
    assert.equal(material.receiptSha256,material.sourceSha256);
    assert.equal(material.storedSha256,material.sourceSha256);
  }
});

test('B02 stops at live verification after the parse Invoke returns, without a parse, OCR or operator completion receipt',()=>{
  assert.equal(summary.overall,'STOPPED_AT_B02_PARSE_LIVE_SIGNAL_FAILED');
  assert.equal(terminal.status,'STOPPED');
  assert.equal(terminal.requests,5);
  assert.deepEqual(terminal.fault,summary.main.fault);
  assert.deepEqual(terminal.fault,{stage:'parse',phase:'live-signal',code:'R18_PARSE_LIVE_SIGNAL_FAILED',
    exceptionType:'System.Management.Automation.RuntimeException',hresult:-2146233087});
  assert.deepEqual(JSON.parse(member('request-5.json')),{run:manifest.run,id:'parse',seq:5});
  const activation=main('guest-step02-activation-intent.json');
  assert.equal(activation.intendedActivations,1);
  assert.equal(activation.workspaceId,summary.preCreate.workspaceId);
  assert.deepEqual(activation.materialIds,main('step01-materials.json').materials.map(m=>m.materialId));
  const script=bytes('payload/runner/parse-ui.ps1').toString('utf8');
  assert.match(script,/Save-StepEvidence 'step02-activation-intent\.json' \$event\s+\$Progress\.phase='invoke'\s+Invoke-StepElement \$button\s+\$Progress\.phase='live-signal'/u);
  assert.deepEqual([summary.parse.invokeReturned,summary.parse.liveSignalVerified,summary.parse.navigationReceipt,
    summary.parse.response,summary.parse.ocrVerified],[true,false,false,false,false]);
  assert.equal(summary.parse.intentToExitMs,Date.parse(summary.main.exitProof.exitUtc)-Date.parse(summary.parse.activationIntentUtc));
  assert.equal(summary.parse.intentToExitMs,10121);
  assert.deepEqual(Object.values(summary.checkpoints),['PASS','PARSE_LIVE_SIGNAL_STOPPED',...Array(7).fill('NOT_RUN')]);
  for(const name of ['response-5.json','step02-navigation.json','step02-settled-originals.json','request-6.json']){
    assert(!Object.hasOwn(main('guest-evidence-packet.json').members,name));
  }
  assert(!existsSync(new URL('state/operator/',directory)));
  assert.equal(summary.main.operatorRequests,0);
});

test('normal close proves exit of the retained process and the scheduler was ready for cleanup',()=>{
  assert.deepEqual(readback.launchDirectories,['launch-start']);
  assert.deepEqual(readback.tasks.map(r=>[r.name,r.remaining]),[[manifest.task,true],[manifest.networkTask,false]]);
  assert.equal(readback.tasks[0].state,'Ready');
  assert.equal(readback.tasks[0].lastTaskResult,0);
  assert.equal(terminal.closes.length,1);
  const close=terminal.closes[0], exit=close.exitProof, anchor=main('guest-product-bound.json');
  assert.deepEqual([close.status,close.closeCalls,close.normalCloseRequested,close.forceUsed,close.remainingChecked],
    ['CLOSED',1,true,false,true]);
  assert.deepEqual(close.remaining,[]);
  assert.deepEqual(exit,summary.main.exitProof);
  assert.deepEqual([exit.checked,exit.exited,exit.pid,exit.startedUtc,exit.source],
    [true,true,anchor.mainPid,anchor.startedUtc,'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE']);
  assert(Date.parse(exit.exitUtc)>Date.parse(exit.startedUtc));
});

test('both protection snapshots match byte for byte and packet CRCs and recovery timing bind',()=>{
  const host=bytes('state/main/before.json'), guest=bytes('state/main/guest-before.json');
  assert(host.equals(bytes('state/main/after.json')));
  assert(guest.equals(bytes('state/main/guest-after.json')));
  assert.equal(terminal.protectionUnchanged,true);
  assert.deepEqual([summary.protection.host,summary.protection.guest,summary.protection.flatEvidence],['MATCH','MATCH','MATCH']);
  assert.equal(summary.protection.hostSha256,sha(host));
  assert.equal(summary.protection.guestSha256,sha(guest));
  assert.deepEqual(readback.flatEvidence,json('state/network/network-result.json').flatEvidenceFiles);
  const snapshot=summary.snapshot, file=name=>readback.files.find(row=>row.name===name);
  assert.equal(snapshot.startedUtc,readback.tasks[0].lastRunUtc);
  assert.equal(snapshot.beforeUtc,file('before.json').updatedUtc);
  assert.equal(snapshot.beforeMs,Date.parse(snapshot.beforeUtc)-Date.parse(snapshot.startedUtc));
  assert.equal(snapshot.beforeMs,23357);
  assert.equal(snapshot.guestDispatchToBeforeMs,Date.parse(snapshot.beforeUtc)-Date.parse(file('task-dispatch.claim').createdUtc));
  assert.equal(snapshot.bytesEach,guest.length);
  const metadata=JSON.parse(guest);
  assert.equal(snapshot.algorithm,metadata.releaseSnapshotAlgorithm);
  assert.equal(snapshot.releaseFiles,metadata.existingReleases.reduce((n,r)=>n+r.fileCount,0));
  const recovery=readback.recovery.find(row=>row.key==='productName');
  const startup=bytes('state/main/workspace-recovery.json');
  assert(startup.equals(Buffer.from(recovery.base64,'base64')));
  assert.equal(sha(startup),summary.workspaceRecovery.sha256);
  assert(Date.parse(recovery.updatedUtc)>Date.parse(summary.main.exitProof.startedUtc));
  assert.deepEqual(JSON.parse(startup),summary.workspaceRecovery.phases);
  assert.equal(summary.workspaceRecovery.startupMs,7399);
  const packet=main('guest-evidence-packet.json');
  assert.equal(packet.allCrcVerified,true);
  assert.equal(sha(bytes('state/main/guest-evidence-packet.zip')),packet.sha256);
  assert.equal(packet.sha256,summary.guestPacket.sha256);
  assert.equal(Object.keys(packet.members).length,37);
  assert.deepEqual(readCentralDirectory(zip).map(r=>r.name).sort(),Object.keys(packet.members).sort());
  for(const row of readback.files){
    const entry=readEntry(zip,row.name);
    assert(entry.crcAgrees&&entry.sizeAgrees&&entry.sha256===row.sha256&&entry.bytes===row.bytes,row.name);
  }
});
