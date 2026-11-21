import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {assertAuthorization, bytes, digest, read, root, run, task, networkTask}
  from '../../artifacts/WB-08/r18-step03-single-20261121-08/local-tools/common.mjs';
import {assertNormalClose} from '../../artifacts/WB-08/r18-step03-single-20261121-08/local-tools/driver.mjs';
import {validateOfflineResult} from '../../artifacts/WB-08/r18-step03-single-20261121-08/local-tools/network.mjs';
import {readR18Auditors} from '../../artifacts/WB-08/r18-step03-single-20261121-08/local-tools/prepare-step03.mjs';
import {groupPreparationReady} from '../../artifacts/WB-08/r18-step03-single-20261121-08/local-tools/single-material-step03.mjs';

const main = 'state/main/';
const received = main + 'received/';
const network = 'state/network/';
const get = name => read(path.join(root, name));
const sha = name => digest(bytes(path.join(root, name)));
const lock = '1ee5219194f008fb3419510f1e61d83c2f4572fe6b69d3fd5b338d86742c5caf';
const execution = get('execution-verification.json');
const result = get(received + 'result.json');
const responses = fs.readdirSync(path.join(root, received))
  .filter(name => /^response-\d{4}\.json$/u.test(name)).sort().map(name => get(received + name));
const reports = id => responses.filter(row => row.id === id).map(row => row.report);
function evidence(id,index=0){
  const [file]=responses.filter(row=>row.id===id)[index].files;
  const name=received+path.win32.basename(file.path);
  assert.equal(sha(name),file.sha256);
  return bytes(path.join(root,name));
}

test('08 binds both single dispatches to the approved manifest and the verified offline adapter', () => {
  assert.equal(sha('manifest.json'),lock);
  assert.equal(execution.manifestSha256,lock);
  assertAuthorization(path.join(root,'authorization.json'),lock);
  const bridge = get(main+'bridge-before-dispatch.json');
  assert.deepEqual([bridge.state,bridge.processActive,bridge.run],['READY',true,run]);
  assert(Date.parse(bridge.expiresAt)>Date.parse(bridge.checkedAt));
  const offline = validateOfflineResult(get(network+'network-result.json'));
  assert.deepEqual([offline.status,offline.productStarts,offline.uiaSamples],['R18_OFFLINE_CONTEXT_PASS',0,0]);
  assert.deepEqual(get(network+'dispatch.claim.json'),{run,task:networkTask,manifestSha256:lock});
  assert.deepEqual(get(main+'run-dispatch.claim.json'),{run,task,manifestSha256:lock});
  assert.deepEqual(get(network+'cleanup.json'),{task:networkTask,remaining:false,forceUsed:false,xmlSha256:sha(network+'task.xml')});
  assert.deepEqual([execution.network.dispatches,execution.main.dispatches,result.starts,result.ocrAllowed,result.fullR4Allowed],
    [1,1,1,false,false]);
  for(const [name,expected] of Object.entries(execution.bindings)) assert.equal(sha(name),expected,name);
});

test('08 accounts for each request and binds its response to the deployed phase and configuration', () => {
  const names=fs.readdirSync(path.join(root,main)).filter(name=>/^request-\d{4}\.json$/u.test(name)).sort();
  assert.equal(names.length,execution.main.requestCount);
  assert.equal(responses.length,execution.main.responseCount);
  const config=sha('payload/runner/runner-config.json');
  const basic=get('manifest.json').basic.manifestSha256;
  for(const [index,row] of responses.entries()){
    const request=get(main+names[index]);
    assert.deepEqual([row.run,row.id,row.index,row.phase],[run,request.id,index+1,request.phase]);
    const expected=request.phase==='basic'?basic:get(main+'chain/call-table.json').manifestSha256;
    assert.deepEqual([request.run,request.index,request.configSha,request.manifestSha256],[run,index+1,config,expected]);
  }
});

test('08 observed the same launch during workspace recovery, pre-create, creation and import', () => {
  const records = get(received+'workspace-recovery-summary.json').records.filter(row=>row.fromCurrentLaunch);
  assert.equal(records.length,1);
  const [source]=records;
  assert.equal(source.sha256,sha(received+source.name));
  assert(Date.parse(source.updatedUtc)>=Date.parse(result.anchor.startedUtc));
  assert.deepEqual(source.records,get(received+source.name));
  assert(Date.parse(source.updatedUtc)<=Date.parse(result.close.exitProof.exitUtc));
  assert.deepEqual(Object.fromEntries(source.records.map(row=>[row.phase,row.elapsedMs])),
    {mineru:1070,markitdown:1098,'workspace-scan':2131,'route-records':6260,startup:9505});
  for(const row of source.records){
    assert.deepEqual(Object.keys(row).sort(),['code','elapsedMs','outcome','phase']);
    assert.deepEqual([row.code,row.outcome],[null,'passed']);
    assert(Number.isSafeInteger(row.elapsedMs) && row.elapsedMs>=0);
  }
  assert.deepEqual(reports('start').map(row=>row.status),['SPECIAL_PRODUCT_STARTED']);
  for(const [file,status] of [['r18-pre-create-first.json','READY_TO_FILL'],['r18-pre-create-filled.json','READY_TO_CREATE']]){
    const sample=get(received+file);
    assert.equal(sample.status,status);
    assert(sample.attempts>=1 && sample.elapsedMs<30000);
    assert.deepEqual(execution.main.stages.preCreate[file],{status,attempts:sample.attempts,elapsedMs:sample.elapsedMs});
  }
  assert.deepEqual(reports('create').map(row=>row.status),['SINGLE_CASE_CREATED']);
  assert.deepEqual(reports('import').map(row=>[row.stage,row.selected.length]),[['confirmed-once',1]]);
  assert.equal(reports('verifyImport').at(-1).status,'PASS');
});

test('08 compares host and guest protections and verifies retained-process close and task cleanup', () => {
  const before=get(received+'before.json'), after=get(received+'after.json');
  assert.deepEqual(before.protection,after.protection);
  assert.deepEqual(before.network,after.network);
  assert.deepEqual([before.protection.additionalRoots.length,before.protection.flatEvidenceFiles.length,
    get('manifest.json').guestProtection.protectionPaths],[83,10,980]);
  const host=get(main+'host-protection-after.json');
  assert.deepEqual(host,get(main+'host-protection-before.json'));
  assert.equal(host.roots,50);
  const p=get(main+'protection-comparison.json');
  assert.deepEqual([p.host.unchanged,p.offline.unchanged,p.guest.unchanged,p.guest.networkUnchanged],[true,true,true,true]);
  const close=get(received+'close-proof.json');
  assertNormalClose(result,close);
  assert.deepEqual([close.status,close.closeCalls,close.forceUsed],['CLOSED',1,false]);
  assert.deepEqual(get(received+'cleanup.json'),{task,remaining:false,forceUsed:false,xmlSha256:sha(received+'task.xml')});
  assert.deepEqual([get(received+'recovery-and-task-readback.json').remaining,execution.main.remaining],[false,false]);
});

test('08 bound its single no-OCR parse to the new case and the 212-byte material', () => {
  assert.deepEqual(reports('parse').map(row=>row.activation.intendedActivations),[1]);
  const observations=reports('observeParse');
  assert(observations.length>1);
  assert(observations.slice(0,-1).every(row=>row.specialStatus==='PENDING' && row.page02 && row.errors.length===0));
  assert.deepEqual([observations.at(-1).specialStatus,observations.at(-1).errors],['TXT_PARSE_PASS_NO_OCR',[]]);
  const proof=get(main+'facts/parse-proof.json');
  assert.deepEqual([proof.status,proof.finalEngine,proof.noOCR,proof.documentBytes,proof.workspaceId],
    ['PASS','markitdown',true,212,reports('create')[0].workspace.workspaceId]);
  const row=responses.filter(row=>row.id==='observeParse').at(-1).files.find(row=>path.win32.basename(row.path)==='parse-proof.json');
  assert.equal(row.sha256,sha(main+'facts/parse-proof.json'));
});

test('08 reads categories, submits detection once and independently validates the current scan', async () => {
  assert.deepEqual(reports('categories').map(row=>[row.status,row.policyValidationPassed,row.entered03]),
    [['POLICY_READ_ON02',true,false]]);
  assert.deepEqual(reports('detect').map(row=>[row.status,row.entered03]),[['SUBMITTED_ON02_ONCE',false]]);
  const recognition=reports('recognize').at(-1);
  assert.deepEqual([recognition.status,recognition.view.hasScanReceipt,recognition.view.documents,recognition.view.errors],
    ['RECEIPT_OBSERVED',true,1,[]]);
  const auditors=await readR18Auditors(path.join(root,main,'chain'),sha(main+'chain/call-table.json'));
  const scan=auditors.scan({settledBytes:evidence('exportSettled'),captureBytes:evidence('capture')});
  assert.deepEqual(scan,get(main+'proofs/step03-current-scan-valid.json'));
  assert.deepEqual(scan,get(received+'step03-current-scan-valid.json'));
  const proof=get(main+'facts/parse-proof.json');
  assert.deepEqual([scan.valid,scan.workspaceId,scan.sourceBindings[0].documentId,scan.sourceBindings[0].textSha256],
    [true,proof.workspaceId,proof.materialId,proof.documentSha256]);
});

test('08 observed the passive snapshot refusal in 03 and proved the result of a single grouping action', async () => {
  const [review]=reports('review');
  assert.deepEqual([review.status,review.reviewDiagnostic,review.rawDiagnostics.length,review.groupInvoked],
    ['GROUP_PREPARATION_VIEW_ONLY','PASSIVE_SNAPSHOT_REFUSAL',1,false]);
  assert.equal(groupPreparationReady(review),true);
  assert.deepEqual(reports('group').map(row=>[row.status,row.workspaceId,row.submitted]),
    [['SUBMITTED_REQUIRES_RESOLVE_AUDIT',review.workspaceId,true]]);
  const polls=reports('resolve');
  assert(polls.slice(0,-1).every(row=>row.status==='RESOLVE_PENDING'));
  assert.equal(polls.at(-1).status,'RESOLVE_OBSERVED_REQUIRES_AUDIT');
  const auditors=await readR18Auditors(path.join(root,main,'chain'),sha(main+'chain/call-table.json'));
  const resolve=auditors.resolve({settledBytes:evidence('exportSettled'),captureBytes:evidence('capture',1)});
  assert.deepEqual(resolve,get(main+'proofs/step03-resolve-valid.json'));
  assert.deepEqual(resolve,get(received+'step03-resolve-valid.json'));
  const scan=get(main+'proofs/step03-current-scan-valid.json');
  assert.deepEqual([resolve.status,resolve.workspaceId,resolve.scanSha256,resolve.resolveSha256],
    ['CURRENT_RESOLVE_VALID',scan.workspaceId,scan.scanContainerSha256,polls.at(-1).resolveSha256]);
});

test('08 replays the final rendered review snapshot and ties the finish request to the guest verdict', async () => {
  const resolve=get(main+'proofs/step03-resolve-valid.json');
  assert.deepEqual(reports('snapshot').map(row=>[row.status,row.scanContainerSha256,row.resolveContainerSha256]),
    [['READ_REVIEW_DATA_REFRESH_SUBMITTED',resolve.scanSha256,resolve.resolveSha256]]);
  const auditors=await readR18Auditors(path.join(root,main,'chain'),sha(main+'chain/call-table.json'));
  const verified=auditors.snapshot({settledBytes:evidence('exportSettled'),captureBytes:evidence('capture',2)});
  const chain=get(main+'host-chain-result.json');
  assert.deepEqual(verified,chain.verification);
  const c=verified.completion;
  assert.deepEqual([chain.step3Pass,verified.workspaceId,c.valid,c.rendered,c.snapshotReadable,c.resolveContainerSha256],
    [true,resolve.workspaceId,true,true,true,resolve.resolveSha256]);
  assert.deepEqual([c.documents,c.mentions,c.entityCount,c.conflictCount,c.undecided,c.releaseAllowed],[1,4,4,0,4,false]);
  assert.deepEqual([execution.main.requestCount,execution.main.responseCount],[28,27]);
  assert.equal(get(main+'request-0028.json').id,'finish');
  assert.deepEqual([result.status,result.chainFinished,result.fault,execution.main.stages.snapshot],['PASS',true,null,'AUDITED_PASS']);
});
