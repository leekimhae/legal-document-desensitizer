import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {assertAuthorization, bytes, digest, networkTask, read, root, run, task}
  from '../../artifacts/WB-08/r18-step03-single-20261121-07/local-tools/common.mjs';
import {assertNormalClose} from '../../artifacts/WB-08/r18-step03-single-20261121-07/local-tools/driver.mjs';
import {validateOfflineResult} from '../../artifacts/WB-08/r18-step03-single-20261121-07/local-tools/network.mjs';
import {readR18Auditors} from '../../artifacts/WB-08/r18-step03-single-20261121-07/local-tools/prepare-step03.mjs';

const main = 'state/main/';
const received = main + 'received/';
const network = 'state/network/';
const json = name => read(path.join(root, name));
const hash = name => digest(bytes(path.join(root, name)));
const lock = '7904dd9b03382e97fecdf980f20ebd73015da0713c24af7b5a5bceeaecae957d';
const manifest = json('manifest.json');
const execution = json('execution-verification.json');
const result = json(received + 'result.json');
const responseNames = fs.readdirSync(path.join(root, received)).filter(name => /^response-\d{4}\.json$/u.test(name)).sort();
const responses = responseNames.map(name => json(received + name));
const reports = id => responses.filter(row => row.id === id).map(row => row.report);

test('07 verified the installed 08 manifest and all 15 files before a single product start', () => {
  const verified = json('candidate-install-verification.json');
  const request = json('state/install/request.json');
  assert.deepEqual(verified, json('state/install/receipt.json'));
  assert.deepEqual([verified.run,verified.status,verified.manifestSha256,verified.install,verified.firstFault],
    [run,'CANDIDATE_08_INSTALL_VERIFIED',lock,manifest.candidate.install,null]);
  assert.deepEqual([verified.productStarts,verified.uiaSamples],[0,0]);
  assert.equal(request.bridge.state,'READY');
  assert(Date.parse(request.bridge.checkedAt) < Date.parse(request.bridge.expiresAt));
  assert.equal(verified.portableManifest.sha256,'d26c6e213a28d9808d02f476b9b6b8797a46f3dbf0ae152f8ebf4084b2b8211d');
  assert.deepEqual(verified.portableManifest,manifest.portableManifest);
  assert.equal(verified.boundFiles.length,15);
  assert.deepEqual(verified.boundFiles,manifest.candidate.pins);
});

test('07 dispatched each approved task once and binds the network, authorization and archived evidence', () => {
  assert.equal(hash('manifest.json'),lock);
  assertAuthorization(path.join(root,'authorization.json'),lock);
  const bridge = json(main+'bridge-before-dispatch.json');
  assert.deepEqual([bridge.run,bridge.state,bridge.processActive],[run,'READY',true]);
  assert(Date.parse(bridge.checkedAt) < Date.parse(bridge.expiresAt));
  const offline = validateOfflineResult(json(network+'network-result.json'));
  assert.deepEqual([offline.status,offline.productStarts,offline.uiaSamples],['R18_OFFLINE_CONTEXT_PASS',0,0]);
  assert.deepEqual(json(network+'dispatch.claim.json'),{run,task:networkTask,manifestSha256:lock});
  assert.deepEqual(json(network+'cleanup.json'),{task:networkTask,remaining:false,forceUsed:false,xmlSha256:hash(network+'task.xml')});
  assert.deepEqual(json(main+'run-dispatch.claim.json'),{run,task,manifestSha256:lock});
  assert.deepEqual([execution.network.dispatches,execution.main.dispatches,result.starts,result.fullR4Allowed,result.ocrAllowed],
    [1,1,1,false,false]);
  assert.equal(execution.main.responseCount,responses.length);
  for (const [file, expected] of Object.entries(execution.bindings)) assert.equal(hash(file),expected,file);
  const configSha = hash('payload/runner/runner-config.json');
  for (const [index, name] of responseNames.entries()) {
    const response = responses[index];
    const request = json(main+name.replace('response-','request-'));
    const expected = request.phase === 'basic' ? manifest.basic.manifestSha256 : json(main+'chain/call-table.json').manifestSha256;
    assert.deepEqual([response.run,response.index,response.id,response.phase],[run,index+1,request.id,request.phase]);
    assert.deepEqual([request.run,request.index,request.manifestSha256,request.configSha],[run,index+1,expected,configSha]);
  }
});

test('07 checks recovery timing provenance, pre-create observations and protection on both machines', () => {
  const records = json(received+'workspace-recovery-summary.json').records;
  const current = records.filter(row => row.fromCurrentLaunch);
  assert.equal(current.length,1);
  const [receipt] = current;
  assert.equal(hash(received+receipt.name),receipt.sha256);
  assert(Date.parse(receipt.updatedUtc) >= Date.parse(result.anchor.startedUtc));
  assert.deepEqual(receipt.records,json(received+receipt.name));
  assert.deepEqual(receipt.records.map(row => row.phase),['markitdown','mineru','workspace-scan','route-records','startup']);
  for (const row of receipt.records) {
    assert.deepEqual(Object.keys(row).sort(),['code','elapsedMs','outcome','phase']);
    assert.deepEqual([row.outcome,row.code],['passed',null]);
    assert(Number.isSafeInteger(row.elapsedMs) && row.elapsedMs >= 0);
  }
  for (const [name,status] of [['r18-pre-create-first.json','READY_TO_FILL'],['r18-pre-create-filled.json','READY_TO_CREATE']]) {
    const observation = json(received+name);
    assert.equal(observation.status,status);
    assert(observation.attempts >= 1 && observation.elapsedMs < 30000);
    assert.deepEqual(execution.main.stages.preCreate[name],{status,attempts:observation.attempts,elapsedMs:observation.elapsedMs});
  }
  const before = json(received+'before.json');
  const after = json(received+'after.json');
  assert.deepEqual(after.protection,before.protection);
  assert.deepEqual(after.network,before.network);
  assert.deepEqual([before.protection.additionalRoots.length,before.protection.flatEvidenceFiles.length,manifest.guestProtection.protectionPaths],[80,10,977]);
  const comparison = json(main+'protection-comparison.json');
  assert.deepEqual([comparison.host.unchanged,comparison.guest.unchanged,comparison.guest.networkUnchanged,comparison.offline.unchanged],
    [true,true,true,true]);
  assert.deepEqual(json(main+'host-protection-before.json'),json(main+'host-protection-after.json'));
});

test('07 binds the sole creation and import to a single material and one TXT parse without OCR', () => {
  assert.deepEqual(reports('start').map(report => report.status),['SPECIAL_PRODUCT_STARTED']);
  assert.deepEqual(reports('create').map(report => report.status),['SINGLE_CASE_CREATED']);
  assert.deepEqual(reports('import').map(report => [report.stage,report.selected.length]),[['confirmed-once',1]]);
  assert.equal(reports('verifyImport').at(-1).status,'PASS');
  assert.deepEqual(reports('parse').map(report => report.activation.intendedActivations),[1]);
  const observations = reports('observeParse');
  for (const row of observations.slice(0,-1)) {
    assert.deepEqual([row.page02,row.specialStatus,row.errors],[true,'PENDING',[]]);
  }
  assert.deepEqual([observations.at(-1).page02,observations.at(-1).specialStatus,observations.at(-1).errors],
    [true,'TXT_PARSE_PASS_NO_OCR',[]]);
  const proof = json(main+'facts/parse-proof.json');
  const parseReceipt = responses.filter(row => row.id === 'observeParse').at(-1);
  assert.deepEqual([proof.status,proof.finalEngine,proof.noOCR,proof.documentBytes,proof.workspaceId],
    ['PASS','markitdown',true,212,reports('create')[0].workspace.workspaceId]);
  const returned = parseReceipt.files.find(row => path.win32.basename(row.path) === 'parse-proof.json');
  assert.equal(returned.sha256,hash(main+'facts/parse-proof.json'));
  const observed = json(main+'observe-parse-host-timings.json');
  assert.equal(observed.defaultObservationBudgetMs,90000);
  assert(observed.responseElapsedMs > 0 && observed.parseProofElapsedMs >= observed.responseElapsedMs);
  for (const point of observed.milestones) assert.equal(point.sha256,hash(point.name));
});

test('the guest exposed a current recognition receipt and its scan binds to the imported TXT', async () => {
  const categories = reports('categories');
  assert.deepEqual(categories.map(row => [row.status,row.policyValidationPassed,row.entered03]),
    [['POLICY_READ_ON02',true,false]]);
  assert.deepEqual(reports('detect').map(row => [row.status,row.entered03]),[['SUBMITTED_ON02_ONCE',false]]);
  const recognized = reports('recognize').at(-1);
  assert.deepEqual([recognized.status,recognized.view.hasScanReceipt,recognized.view.documents,recognized.view.errors],
    ['RECEIPT_OBSERVED',true,1,[]]);
  const auditors = await readR18Auditors(path.join(root,main,'chain'),hash(main+'chain/call-table.json'));
  const fileBytes = row => {
    assert.equal(row.files.length,1);
    const name = received+path.win32.basename(row.files[0].path);
    assert.equal(hash(name),row.files[0].sha256);
    return bytes(path.join(root,name));
  };
  const settledBytes = fileBytes(responses.find(row => row.id === 'exportSettled'));
  const captureBytes = fileBytes(responses.find(row => row.id === 'capture'));
  const scan = auditors.scan({settledBytes,captureBytes});
  assert.deepEqual(scan,json(main+'proofs/step03-current-scan-valid.json'));
  assert.deepEqual(scan,json(received+'step03-current-scan-valid.json'));
  const parse = json(main+'facts/parse-proof.json');
  assert.deepEqual([scan.workspaceId,scan.status,scan.valid,scan.sourceBindings.length,scan.sourceBindings[0].documentId,
    scan.sourceBindings[0].textSha256],[parse.workspaceId,'CURRENT_SCAN_VALID',true,1,parse.materialId,parse.documentSha256]);
});

test('07 stopped on review request 21 before a read intent or any grouping, resolve or snapshot', () => {
  assert.deepEqual([result.status,result.chainFinished,result.fault],['FAIL',false,{code:'R18_STEP_FAILED',stage:'review'}]);
  assert.deepEqual([execution.main.verdict,execution.main.requestCount,execution.main.responseCount],['FAIL',21,20]);
  assert.equal(json(main+'request-0021.json').id,'review');
  assert.deepEqual(reports('observeParse').map(row => row.specialStatus),
    [...Array(8).fill('PENDING'),'TXT_PARSE_PASS_NO_OCR']);
  assert.deepEqual(responses.map(row => row.id),['admission','start','create','import','verifyImport','parse',
    ...Array(9).fill('observeParse'),'exportSettled','categories','detect','recognize','capture']);
  assert.equal(fs.readdirSync(path.join(root,main)).filter(name => /^request-\d{4}\.json$/u.test(name)).length,21);
  const stop = json(main+'host-terminated.json');
  assert.deepEqual([stop.status,stop.retryAllowed,stop.forceUsed],['FAIL',false,false]);
  const failure = /^R18_TRANSPORT_FAILED run-guest ([0-9a-f-]{36})$/u.exec(stop.firstFault);
  assert(failure);
  const transport = json(main+'transport/'+failure[1]+'.json');
  assert.deepEqual([transport.action,transport.response.ok,transport.response.data.exitCode],['run-guest',false,1]);
  const markers = json(received+'post-stop-review-markers.json');
  assert.deepEqual([markers.run,markers.id,markers.index,markers.responsePresent],[run,'review',21,false]);
  assert.deepEqual(Object.fromEntries(markers.markers.map(row => [row.pattern,row.count])),{
    'step03-before03-*.json':1,'step03-before-review-data-read-*.json':0,
    'step03-review-data-read.intent.json':0,'step03-group-preparation.json':0,
  });
  const {review03,group,resolve,snapshot} = execution.main.stages;
  assert.deepEqual([review03,group,resolve,snapshot],['R18_STEP_FAILED','NOT_REACHED','NOT_REACHED','NOT_REACHED']);
});

test('retained process identity proves one normal close and the independent guest readback confirms task removal', () => {
  const close = json(received+'close-proof.json');
  assertNormalClose(result,close);
  assert.deepEqual([close.status,close.closeCalls,close.forceUsed],['CLOSED',1,false]);
  assert.deepEqual(json(received+'cleanup.json'),{task,remaining:false,forceUsed:false,xmlSha256:hash(received+'task.xml')});
  const readback = json(received+'recovery-and-task-readback.json');
  assert.deepEqual([readback.task,readback.remaining,execution.network.remaining,execution.main.remaining],[task,false,false,false]);
});
