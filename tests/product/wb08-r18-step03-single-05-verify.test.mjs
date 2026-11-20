import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {assertAuthorization, bytes, digest, networkTask, read as readJson, root, run, task}
  from '../../artifacts/WB-08/r18-step03-single-20261120-05/local-tools/common.mjs';
import {assertNormalClose} from '../../artifacts/WB-08/r18-step03-single-20261120-05/local-tools/driver.mjs';
import {validateOfflineResult} from '../../artifacts/WB-08/r18-step03-single-20261120-05/local-tools/network.mjs';

const read = name=>readJson(path.join(root,name));
const exists = name=>fs.existsSync(path.join(root,name));
const hash = name=>digest(bytes(path.join(root,name)));
const main='state/main/';
const received=main+'received/';
const network='state/network/';
const manifestSha256='c4a6ffd7db55d46d91545bc1c755ab4ccbb10b80c006d920e127fcaf4b32254c';
const execution=read('execution-verification.json');
const result=read(received+'result.json');
const response = index=>read(received+'response-'+String(index).padStart(4,'0')+'.json');

test('05 binds the approved manifest and both one-time dispatches to the offline proof',()=>{
  assert.deepEqual([execution.run,execution.task,execution.networkTask,execution.manifestSha256],[run,task,networkTask,manifestSha256]);
  assert.equal(hash('manifest.json'),manifestSha256);
  assertAuthorization(path.join(root,'authorization.json'),manifestSha256);
  assert.deepEqual(read(network+'dispatch.claim.json'),{run,task:networkTask,manifestSha256});
  assert.deepEqual(read(main+'run-dispatch.claim.json'),{run,task,manifestSha256});
  const receipt=validateOfflineResult(read(network+'network-result.json'));
  assert.deepEqual([receipt.status,receipt.productStarts,receipt.uiaSamples],['R18_OFFLINE_CONTEXT_PASS',0,0]);
  assert.deepEqual(read(network+'cleanup.json'),{task:networkTask,remaining:false,forceUsed:false,xmlSha256:hash(network+'task.xml')});
  assert.deepEqual([execution.network.dispatches,execution.main.dispatches,result.starts],[1,1,1]);
  for(const [name,sha] of Object.entries(execution.bindings)) assert.equal(hash(name),sha,name);
});

test('the six explicit PENDING receipts continue into a completed parse before the host budget stops the chain',()=>{
  const ids=['admission','start','create','import','verifyImport','parse',...Array(7).fill('observeParse')];
  for(const [position,id] of ids.entries()){
    const index=position+1;
    const result=response(index);
    const request=read(main+'request-'+String(index).padStart(4,'0')+'.json');
    assert.deepEqual([result.run,result.index,result.id,result.phase],[run,index,id,'basic']);
    assert.deepEqual([request.run,request.index,request.id,request.phase],[run,index,id,'basic']);
  }
  assert(!exists(main+'request-0014.json'));
  assert(!exists(main+'chain'));
  assert.equal(response(6).report.activation.intendedActivations,1);
  for(const index of [7,8,9,10,11,12]){
    const {report,files}=response(index);
    assert.deepEqual([report.page02,report.specialStatus,report.errors,files],[true,'PENDING',[],[]]);
  }
  const parsed=response(13);
  assert.deepEqual([parsed.report.page02,parsed.report.specialStatus,parsed.report.errors,parsed.files.length],
    [true,'TXT_PARSE_PASS_NO_OCR',[],4]);
  const proof=read(main+'facts/parse-proof.json');
  assert.deepEqual([proof.status,proof.finalEngine,proof.noOCR,proof.page02,proof.recognitionSubmitted,proof.fullR4],
    ['PASS','markitdown',true,true,false,false]);
  assert.equal(proof.workspaceId,parsed.report.workspaceId);
  assert.equal(parsed.files.find(row=>path.win32.basename(row.path)==='parse-proof.json').sha256,hash(main+'facts/parse-proof.json'));
  assert.deepEqual(read(main+'host-terminated.json'),{run,status:'FAIL',firstFault:'R18_TIMEOUT_OBSERVEPARSE',retryAllowed:false,forceUsed:false});
  const timing=read(main+'observe-parse-host-timings.json');
  assert.equal(timing.source,'HOST_FILE_LAST_WRITE_UTC');
  assert.equal(timing.defaultObservationBudgetMs,45000);
  assert(timing.responseElapsedMs>45000 && timing.parseProofElapsedMs>timing.responseElapsedMs &&
    timing.hostStopElapsedMs>=timing.parseProofElapsedMs);
  for(const row of timing.milestones) assert.equal(hash(main+row.name),row.sha256);
  assert.deepEqual([result.status,result.chainFinished,result.fullR4Allowed,result.ocrAllowed],['FAIL',false,false,false]);
  assert.deepEqual(result.fault,{code:'R18_REQUEST_TIMEOUT',stage:'REQUEST'});
  assert.deepEqual([execution.main.stages.startup,execution.main.stages.create,execution.main.stages.import,execution.main.stages.parse],
    ['SPECIAL_PRODUCT_STARTED','SINGLE_CASE_CREATED','PASS','TXT_PARSE_PASS_NO_OCR']);
  for(const stage of ['categories02','detect','review03','group','resolve','snapshot']){
    assert.equal(execution.main.stages[stage],'NOT_REACHED');
  }
});

test('pre-create receipts and recovery phases bind to the current guest launch',()=>{
  const summary=read(received+'workspace-recovery-summary.json');
  assert.equal(summary.run,run);
  for(const [name,stage] of [['r18-pre-create-first.json','READY_TO_FILL'],['r18-pre-create-filled.json','READY_TO_CREATE']]){
    const {status,attempts,elapsedMs}=read(received+name);
    assert.equal(status,stage);
    assert(elapsedMs<30000 && attempts>=1);
    assert.deepEqual(execution.main.stages.preCreate[name],{status,attempts,elapsedMs});
  }
  const current=summary.records.find(row=>row.fromCurrentLaunch);
  assert(current);
  assert.equal(hash(received+current.name),current.sha256);
  assert(Date.parse(current.updatedUtc)>=Date.parse(result.anchor.startedUtc));
  assert.deepEqual(current.records,read(received+current.name));
  assert.deepEqual(current.records.map(row=>row.phase),['markitdown','mineru','workspace-scan','route-records','startup']);
  for(const row of current.records){
    assert.deepEqual(Object.keys(row).sort(),['code','elapsedMs','outcome','phase']);
    assert(Number.isSafeInteger(row.elapsedMs) && row.elapsedMs>=0);
    assert.deepEqual([row.outcome,row.code],['passed',null]);
  }
});

test('close evidence and scheduled-task readback agree, with unchanged guest and host protection',()=>{
  const close=read(received+'close-proof.json');
  const readback=read(received+'recovery-and-task-readback.json');
  assert.deepEqual(result.close,close);
  assert.deepEqual([close.status,close.forceUsed,readback.remaining],[execution.main.closeStatus,false,execution.main.remaining]);
  if(close.status==='CLOSED'){
    assertNormalClose(result,close);
    assert.deepEqual(read(received+'cleanup.json'),{task,remaining:false,forceUsed:false,xmlSha256:hash(received+'task.xml')});
    assert.equal(readback.remaining,false);
  } else {
    assert.equal(close.status,'UNKNOWN');
    assert.equal(readback.remaining,true);
    assert(!exists(main+'cleanup.claim.json'));
  }
  const comparison=read(main+'protection-comparison.json');
  assert.deepEqual([comparison.host.unchanged,comparison.offline.unchanged,
    comparison.guest.unchanged,comparison.guest.networkUnchanged],[true,true,true,true]);
  const before=read(received+'before.json');
  const after=read(received+'after.json');
  assert.deepEqual(after.protection,before.protection);
  assert.deepEqual(after.network,before.network);
  assert.equal(before.protection.additionalRoots.length,74);
  assert.deepEqual(read(main+'host-protection-before.json'),read(main+'host-protection-after.json'));
});
