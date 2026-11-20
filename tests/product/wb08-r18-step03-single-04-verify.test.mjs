import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import test from 'node:test';
import {offlineEvidence} from '../../artifacts/WB-08/r18-step03-single-20261120-04/local-tools/network.mjs';
import {assertNormalClose} from '../../artifacts/WB-08/r18-step03-single-20261120-04/local-tools/driver.mjs';

const root = 'artifacts/WB-08/r18-step03-single-20261120-04';
const bytes = file => readFileSync(join(root, file));
const read = file => JSON.parse(bytes(file).toString('utf8'));
const hash = file => createHash('sha256').update(bytes(file)).digest('hex');
const record = read('execution-verification.json');
const request = read('state/install/request.json');
const bridge = read('state/install/bridge-readback.json');

test('the single 07 install verification request binds the approved 04 package and timed out after bridge expiry', () => {
  const manifest = read('manifest.json');
  assert.deepEqual([record.run,record.task,record.networkTask,record.manifestSha256],
    [manifest.run,manifest.task,manifest.networkTask,hash('manifest.json')]);
  assert.equal(record.manifestSha256,bytes('manifest.sha256').toString('utf8').trim());
  assert.deepEqual([request.install,request.expectedPortableSha256,request.manifestSha256],
    [manifest.candidate.install,manifest.portableManifest.sha256,record.manifestSha256]);
  assert.match(request.receiptPath,/^C:\\Users\\Public\\Documents\\WB08-Acceptance\\candidate-07-verification-[a-f0-9-]+\.json$/u);
  assert.deepEqual(record.install,{
    status:'UNVERIFIED_BRIDGE_TIMEOUT',path:request.install,expectedPortableSha256:request.expectedPortableSha256,
    requiredFiles:manifest.candidate.pins.length,verifiedFiles:0,requestsSubmitted:1,receiptPresent:false,readback:bridge,
  });
  assert.deepEqual([record.initialBridgeState,bridge.bridgeState,bridge.action,bridge.clientExitCode,bridge.clientCode,
    bridge.failure,bridge.responsePresent,bridge.guestExecutionConfirmed],
  ['READY','SESSION_EXPIRED','run-guest',2,'RESPONSE_TIMEOUT','R18_BROKER_PROCESS run-guest',false,false]);
  assert.match(bridge.requestId,/^[a-f0-9]{32}$/u);
  assert.match(bridge.requestSha256,/^[a-f0-9]{64}$/u);
  assert.equal(bridge.scriptSha256,request.scriptSha256);
  assert(Date.parse(bridge.bridgeStatusUtc)<Date.parse(bridge.requestWrittenUtc));
  const waitMs=Date.parse(bridge.expiresAt)-Date.parse(bridge.requestWrittenUtc);
  assert(waitMs>=89000 && waitMs<=90000);
  for(const [file,pin] of Object.entries(record.bindings)) assert.equal(hash(file),pin,file);
});

test('the archived first attempt ended before authorization or either task dispatch', () => {
  assert.equal(record.verdict,'NOT_RUN');
  assert.equal(record.authorizationWritten,false);
  assert.deepEqual(record.network,{dispatches:0,remaining:null});
  assert.deepEqual(record.main,{dispatches:0,productStarts:0,closeStatus:null,remaining:null});
  assert.deepEqual(record.stageResults,Object.fromEntries([
    'startup','preCreate','create','import','parse','categories02','detect','review03','group','resolve','snapshot',
  ].map(stage=>[stage,'NOT_RUN'])));
  assert.equal(record.workspaceRecovery,'NOT_COLLECTED');
  assert.deepEqual(record.protection,{hostCompared:false,guestCompared:false});
  const preparation='ef34c77d442c8f39d23f8965498ebd6f1b7cf5d7';
  assert.equal(execFileSync('git',['ls-tree','-r','--name-only',preparation,'--',root+'/state',root+'/authorization.json'],
    {encoding:'utf8'}),'');
  const firstAttempt='67c1e4bdf5ebb315648e5655fcd52aabb244971d';
  const names=execFileSync('git',['ls-tree','-r','--name-only',firstAttempt,'--',root+'/state',root+'/authorization.json'],
    {encoding:'utf8'}).trim().split(/\r?\n/u);
  assert.deepEqual(names,['state/install/bridge-readback.json','state/install/request.json'].map(name=>root+'/'+name));
  for(const name of ['execution-verification.json','state/install/bridge-readback.json','state/install/request.json']){
    assert.deepEqual(bytes(name),execFileSync('git',['show',firstAttempt+':'+root+'/'+name]));
  }
});

test('the reconnected bridge verified all 07 files before the only authorized 04 dispatch', () => {
  const manifest=read('manifest.json');
  const verification=read('candidate-install-verification.json');
  const resume=read('state/install/reconnected/request.json');
  assert.deepEqual(read('state/install/reconnected/receipt.json'),verification);
  assert.deepEqual(verification,{
    status:'CANDIDATE_07_INSTALL_VERIFIED',run:manifest.run,manifestSha256:record.manifestSha256,
    install:manifest.candidate.install,portableManifest:manifest.portableManifest,
    boundFiles:manifest.candidate.pins,productStarts:0,uiaSamples:0,firstFault:null,
  });
  assert.equal(verification.boundFiles.length,15);
  assert.equal(resume.bridge.state,'READY');
  assert(Date.parse(resume.bridge.updatedAt)>Date.parse(bridge.expiresAt));
  assert(Date.parse(resume.bridge.expiresAt)>Date.parse(resume.bridge.updatedAt));
  assert.notEqual(resume.receiptPath,request.receiptPath);
  assert.equal(resume.expectedPortableSha256,manifest.portableManifest.sha256);
  const pin={run:manifest.run,manifestSha256:record.manifestSha256};
  assert.deepEqual(read('authorization.json'),{
    ...pin,approvedSingleSpecial:true,fullR4Allowed:false,ocrAllowed:false,maxStarts:1,
    vmwareCable:{disconnected:true,source:'USER_CONFIRMED_THIS_TURN'},
  });
  assert.deepEqual(read('state/network/dispatch.claim.json'),{...pin,task:manifest.networkTask});
  assert.deepEqual(read('state/main/run-dispatch.claim.json'),{...pin,task:manifest.task});
});

test('04 passed the Ethernet0 precheck and archived its verified task removal before main staging', () => {
  const offline=offlineEvidence(record.manifestSha256);
  assert.equal(offline.result.status,'R18_OFFLINE_CONTEXT_PASS');
  assert.equal(offline.result.network.find(row=>row.name==='Ethernet0').status,'Disconnected');
  assert.deepEqual(read('state/network/cleanup.json'),{
    task:record.networkTask,remaining:false,forceUsed:false,xmlSha256:hash('state/network/task.xml'),
  });
  assert.equal(read('state/main/stage-complete.json').networkSnapshotSha256,offline.snapshotSha256);
});

const resumed=()=>read('execution-verification-reconnected.json');
const main='state/main/';
const received=main+'received/';

test('04 reached import verification and stopped at the first explicit pending parse observation', () => {
  const execution=resumed();
  const {stages,driverStop,guestStop}=execution.main;
  const names=readdirSync(join(root,main)).filter(name=>/^request-\d{4}\.json$/u.test(name)).sort();
  assert.deepEqual(names.map(name=>read(main+name).id),
    ['admission','start','create','import','verifyImport','parse','observeParse']);
  const result=read(received+'result.json');
  assert.deepEqual([result.starts,result.status,result.chainFinished], [1,'FAIL',false]);
  assert.deepEqual(driverStop,read(main+'host-terminated.json'));
  assert.deepEqual([driverStop.firstFault,driverStop.retryAllowed], ['R18_FAILED_OBSERVEPARSE',false]);
  assert.deepEqual(guestStop,{stage:'REQUEST',code:'R18_REQUEST_TIMEOUT'});
  assert.deepEqual(result.fault,guestStop);
  const report=read(received+'response-0007.json');
  assert.deepEqual([report.id,report.report.specialStatus,report.report.page02,report.report.errors],
    ['observeParse','PENDING',true,[]]);
  assert.deepEqual([stages.admission,stages.startup,stages.create,stages.import,stages.parse],
    ['READ_ONLY_ADMISSION_PASS','SPECIAL_PRODUCT_STARTED','SINGLE_CASE_CREATED','PASS','PENDING']);
  const parseControl=read(received+'response-0006.json').report;
  assert.deepEqual([parseControl.status,parseControl.remainedOnPage,parseControl.reason],
    ['NOT_EXECUTED','02','SPECIAL_STAY02_NO_OCR_NO03']);
  assert.deepEqual(stages.preCreate,{
    'r18-pre-create-first.json':{status:'READY_TO_FILL',attempts:3,elapsedMs:2939},
    'r18-pre-create-filled.json':{status:'READY_TO_CREATE',attempts:1,elapsedMs:916},
  });
  for(const name of ['categories02','detect','review03','group','resolve','snapshot']){
    assert.equal(stages[name],'NOT_REACHED',name);
  }
  assert(!existsSync(join(root,main,'chain')));
  for(const [name,proof] of Object.entries(stages.preCreate)){
    const stage=read(received+name);
    assert.deepEqual(proof,{status:stage.status,attempts:stage.attempts,elapsedMs:stage.elapsedMs});
    assert(stage.elapsedMs<30000);
  }
  for(const [file,pin] of Object.entries(execution.bindings))assert.equal(hash(file),pin,file);
});

test('04 binds startup timings to the launched process and the recovery file hash', () => {
  const summary=read(received+'workspace-recovery-summary.json');
  const timings=summary.workspaceRecovery.find(row=>row.fromCurrentLaunch===true);
  const result=read(received+'result.json');
  assert.deepEqual(summary.workspaceRecovery,resumed().workspaceRecovery);
  assert(timings);
  assert(Date.parse(timings.updatedUtc)>=Date.parse(result.anchor.startedUtc));
  assert.equal(hash(received+timings.name),timings.sha256);
  assert.deepEqual(read(received+timings.name),timings.records);
  assert.deepEqual(timings.records,[
    ['markitdown',2275],['mineru',2406],['workspace-scan',1312],['route-records',3978],['startup',7711],
  ].map(([phase,elapsedMs])=>({phase,elapsedMs,outcome:'passed',code:null})));
});

test('04 archives the close outcome, confirms task balance, and compares guest and host protection', () => {
  const execution=resumed();
  const summary=read(received+'recovery-and-task-readback.json');
  const result=read(received+'result.json'),close=read(received+'close-proof.json');
  assert.deepEqual(close,result.close);
  assert.equal(close.status,'CLOSED');
  assert.deepEqual([execution.main.closeStatus,execution.main.forceUsed,execution.main.remaining],
    [close.status,false,summary.remaining]);
  assertNormalClose(result,close);
  assert.deepEqual(read(received+'cleanup.json'),{
    task:execution.task,remaining:false,forceUsed:false,xmlSha256:hash(received+'task.xml'),
  });
  assert.equal(summary.remaining,false);
  const compared=read(main+'protection-comparison.json');
  const before=read(received+'before.json'),after=read(received+'after.json');
  assert.deepEqual(execution.protection,compared);
  assert.deepEqual(before.protection,after.protection);
  assert.deepEqual(before.network,after.network);
  assert.deepEqual([compared.host.unchanged,compared.offline.unchanged,compared.guest.unchanged,compared.guest.networkUnchanged],
    [true,true,true,true]);
  assert.deepEqual(compared.host.before,read(main+'host-protection-before.json'));
  assert.deepEqual(compared.host.after,read(main+'host-protection-after.json'));
  assert.deepEqual(compared.host.before,compared.host.after);
  assert.equal(before.protection.additionalRoots.length,70);
  assert.equal(before.protection.optionalRoots[0].present,true);
  assert.match(before.protection.optionalRoots[0].tree.root,/WB08-R18-Step03Single-20261120-03$/u);
});
