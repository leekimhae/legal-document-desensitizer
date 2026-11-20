import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {assertAuthorization,bytes,digest,networkTask,read as readJson,root,run,task}
  from '../../artifacts/WB-08/r18-step03-single-20261120-06/local-tools/common.mjs';
import {assertNormalClose} from '../../artifacts/WB-08/r18-step03-single-20261120-06/local-tools/driver.mjs';
import {validateOfflineResult} from '../../artifacts/WB-08/r18-step03-single-20261120-06/local-tools/network.mjs';
import {verifyR18Package} from '../../artifacts/WB-08/r18-step03-single-20261120-06/local-tools/prepare-step03.mjs';

const read = name => readJson(path.join(root,name));
const exists = name => fs.existsSync(path.join(root,name));
const hash = name => digest(bytes(path.join(root,name)));
const main = 'state/main/';
const received = main+'received/';
const network = 'state/network/';
const manifestSha256 = '61c14d14e6a143803bc7053b432a149642724bdce115e6b80a1b3445fd90597c';
const execution = read('execution-verification.json');
const result = read(received+'result.json');
const responses = fs.readdirSync(path.join(root,received))
  .filter(name => /^response-\d{4}\.json$/u.test(name))
  .map(name => [name,read(received+name)]);

test('06 binds one-time dispatches to the approved manifest and the offline proof',()=>{
  assert.deepEqual([execution.run,execution.task,execution.networkTask,execution.manifestSha256],
    [run,task,networkTask,manifestSha256]);
  assert.equal(hash('manifest.json'),manifestSha256);
  assertAuthorization(path.join(root,'authorization.json'),manifestSha256);
  const bridge=read(main+'bridge-before-dispatch.json');
  assert.deepEqual([bridge.run,bridge.state,bridge.processActive],[run,'READY',true]);
  assert(Date.parse(bridge.expiresAt)>Date.parse(bridge.checkedAt));
  const offline=validateOfflineResult(read(network+'network-result.json'));
  assert.deepEqual([offline.status,offline.productStarts,offline.uiaSamples],['R18_OFFLINE_CONTEXT_PASS',0,0]);
  assert.deepEqual(read(network+'dispatch.claim.json'),{run,task:networkTask,manifestSha256});
  assert.deepEqual(read(network+'cleanup.json'),{task:networkTask,remaining:false,forceUsed:false,xmlSha256:hash(network+'task.xml')});
  assert.deepEqual(read(main+'run-dispatch.claim.json'),{run,task,manifestSha256});
  assert.deepEqual([execution.network.dispatches,execution.main.dispatches,result.starts],[1,1,1]);
  for(const [name,sha] of Object.entries(execution.bindings)) assert.equal(hash(name),sha,name);
});

test('checked request receipts bind to run 06, and the TXT parse submission was made once',()=>{
  assert.equal(execution.main.responseCount,responses.length);
  const manifests={basic:read('manifest.json').basic.manifestSha256,
    chain:read(main+'chain/call-table.json').manifestSha256};
  const configSha=hash('payload/runner/runner-config.json');
  for(const [name,receipt] of responses){
    const request=read(main+name.replace('response-','request-'));
    assert.deepEqual([receipt.run,receipt.index,receipt.id,receipt.phase],
      [run,request.index,request.id,request.phase]);
    assert.deepEqual([request.manifestSha256,request.configSha],[manifests[receipt.phase],configSha]);
  }
  const action=responses.filter(([,receipt])=>receipt.id==='parse');
  assert.equal(action.length,1);
  assert.equal(action[0][1].report.activation.intendedActivations,1);
  assert.deepEqual([result.fullR4Allowed,result.ocrAllowed],[false,false]);
  const observations=responses.filter(([,receipt])=>receipt.id==='observeParse');
  for(const [,receipt] of observations.filter(([,receipt])=>receipt.report.specialStatus==='PENDING')){
    assert.deepEqual([receipt.report.page02,receipt.report.errors,receipt.files],[true,[],[]]);
  }
  assert.deepEqual(observations.map(([,receipt])=>receipt.report.specialStatus),
    ['PENDING','PENDING','PENDING','PENDING','TXT_PARSE_PASS_NO_OCR']);
  const completed=observations.at(-1)[1];
  assert.deepEqual([completed.report.page02,completed.report.errors,completed.files.length],[true,[],4]);
  const proof=read(main+'facts/parse-proof.json');
  assert.deepEqual([proof.status,proof.finalEngine,proof.noOCR,proof.page02,proof.recognitionSubmitted,proof.fullR4],
    ['PASS','markitdown',true,true,false,false]);
  assert.equal(proof.workspaceId,completed.report.workspaceId);
  const witness=completed.files.find(row=>path.win32.basename(row.path)==='parse-proof.json');
  assert.equal(witness.sha256,hash(main+'facts/parse-proof.json'));
  assert.deepEqual([execution.observeParse.pendingCount,execution.observeParse.guestCompleted,execution.observeParse.chainAdmitted],
    [4,true,true]);
  verifyR18Package(path.join(root,main,'chain'),hash(main+'chain/call-table.json'));
  const timing=read(main+'observe-parse-host-timings.json');
  assert.equal(timing.defaultObservationBudgetMs,90000);
  assert(timing.responseElapsedMs<timing.parseProofElapsedMs && timing.parseProofElapsedMs<90000);
  for(const row of timing.milestones) assert.equal(hash(row.name),row.sha256);
});

test('pre-create and recovery receipts bind to the current guest launch',()=>{
  const summary=read(received+'workspace-recovery-summary.json');
  assert.equal(summary.run,run);
  for(const [name,expected] of [['r18-pre-create-first.json','READY_TO_FILL'],['r18-pre-create-filled.json','READY_TO_CREATE']]){
    const {status,attempts,elapsedMs}=read(received+name);
    assert.equal(status,expected);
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

test('02 category reading passed and the first recognition error stopped all later requests',()=>{
  const order=['admission','start','create','import','verifyImport','parse',
    ...Array(5).fill('observeParse'),'exportSettled','categories','detect','recognize'];
  assert.deepEqual(responses.map(([,receipt])=>receipt.id),order);
  assert.equal(execution.main.requestCount,15);
  assert(!exists(main+'request-0016.json'));
  const categories=responses[12][1].report;
  const detect=responses[13][1].report;
  const recognize=responses[14][1].report;
  assert.deepEqual([categories.status,categories.policyValidationPassed,categories.entered03],
    ['POLICY_READ_ON02',true,false]);
  assert.deepEqual([detect.status,detect.entered03],['SUBMITTED_ON02_ONCE',false]);
  assert.deepEqual([recognize.status,recognize.view.hasScanReceipt,recognize.view.errors],
    ['PRODUCT_ERROR',false,['识别回执已失效，请重新运行识别。']]);
  assert.deepEqual(read(main+'host-terminated.json'),{run,status:'FAIL',firstFault:'R18_FAILED_RECOGNIZE',
    retryAllowed:false,forceUsed:false});
  assert.deepEqual([result.status,result.chainFinished,result.fault],
    ['FAIL',false,{code:'R18_STEP_RESULT_BLOCKED',stage:'recognize'}]);
  const stages=execution.main.stages;
  assert.deepEqual([stages.startup,stages.create,stages.import,stages.parse,stages.categories02,
    stages.detect,stages.recognitionReceipt],
  ['SPECIAL_PRODUCT_STARTED','SINGLE_CASE_CREATED','PASS','TXT_PARSE_PASS_NO_OCR',
    'POLICY_READ_ON02','SUBMITTED_ON02_ONCE','PRODUCT_ERROR']);
  for(const name of ['review03','group','resolve','snapshot'])assert.equal(stages[name],'NOT_REACHED');
});

test('main task closure follows close proof, and guest and host protections compare equal',()=>{
  const close=read(received+'close-proof.json');
  const readback=read(received+'recovery-and-task-readback.json');
  assert.deepEqual(result.close,close);
  assert.deepEqual([close.status,close.forceUsed,readback.remaining],[execution.main.closeStatus,false,execution.main.remaining]);
  if(close.status==='CLOSED'){
    assertNormalClose(result,close);
    assert.deepEqual(read(received+'cleanup.json'),{task,remaining:false,forceUsed:false,xmlSha256:hash(received+'task.xml')});
    assert.equal(readback.remaining,false);
  }else{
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
  assert.equal(before.protection.additionalRoots.length,77);
  assert.deepEqual(read(main+'host-protection-before.json'),read(main+'host-protection-after.json'));
});
