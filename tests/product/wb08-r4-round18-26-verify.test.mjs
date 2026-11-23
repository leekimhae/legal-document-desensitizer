import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {join, win32} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {assertScanOrganization, criteria, transition, verifySettledScan, verifyWitness} from '../../artifacts/WB-08/r4-round18-20261123-26/checks.mjs';
import {auditCurrentStep03} from '../../artifacts/WB-08/r4-round18-20261123-26/auditors/audit-current-step03.mjs';
import {auditGroups} from '../../artifacts/WB-08/r4-round18-20261123-26/auditors/audit-step03.mjs';
import {auditRound17Snapshot} from '../../artifacts/WB-08/r4-round18-20261123-26/auditors/snapshot-render-verifier.mjs';
import {validateOfflineResult} from '../../artifacts/WB-08/r4-round18-20261123-26/local-tools/network.mjs';

const root=fileURLToPath(new URL('../../artifacts/WB-08/r4-round18-20261123-26/',import.meta.url));
const bytes=name=>readFileSync(join(root,name));
const read=name=>JSON.parse(bytes(name));
const hash=raw=>createHash('sha256').update(raw).digest('hex');
const digest=name=>hash(bytes(name));
const main=name=>read('state/main/'+name);
const net=name=>read('state/network/'+name);
const manifest=read('manifest.json'), archive=read('execution-verification.json');
const {run,task,networkTask}=manifest;
const {manifestSha256,sequence,workspaceId}=archive;
const report=id=>main('response-'+sequence[id]+'.json').report;
const finalFile=name=>main('final-readback-files/'+name);

test('R4-26 binds one offline and one main dispatch to the approved manifest and bridge session',()=>{
  assert.equal(manifestSha256,'65de01dabd7e523fea439c520c205f992e779e17689129b294d58da14a179daa');
  assert.equal(digest('manifest.json'),manifestSha256);
  assert.deepEqual(read('authorization.json'),{run,manifestSha256,approvedFullR4:true,fullR4Allowed:true,
    ocrAllowed:true,maxOcr:1,maxDispatches:1,vmwareCable:{disconnected:true,source:'USER_CONFIRMED_THIS_TURN'}});
  const bridge=read('state/bridge-ready.json');
  assert.equal(bridge.state,'READY');
  assert.ok(Date.parse(bridge.expiresAt)-Date.parse(bridge.checkedAt)>=45*60*1000);
  const refreshed=read('state/bridge-main-ready.json');
  assert.equal(refreshed.state,'READY');
  assert.ok(Date.parse(refreshed.expiresAt)-Date.parse(refreshed.checkedAt)>=45*60*1000);
  assert.ok(Date.parse(refreshed.checkedAt)>Date.parse(bridge.checkedAt));
  assert.deepEqual([archive.bridge,archive.mainBridge],[bridge,refreshed]);
  assert.deepEqual([net('dispatch.claim.json'),main('dispatch.claim')],[{run,task:networkTask,manifestSha256},{run,task,manifestSha256}]);
  const offline=validateOfflineResult(net('network-result.json'));
  assert.deepEqual(offline.network,[{name:'Ethernet0',status:'Disconnected'}]);
  assert.deepEqual([offline.productStarts,offline.uiaSamples],[0,0]);
});

test('B01 and B02 keep six original byte bindings and prove five text routes and one two-page OCR route',()=>{
  const imported=main('step01-materials.json');
  assert.deepEqual([imported.workspace.workspaceId,imported.status,imported.receiptCount,imported.materials.length],[workspaceId,'PASS',1,6]);
  const expected=read('payload/runner/版本与素材清单.json').materials.filter(row=>row.role==='positive');
  assert.deepEqual(imported.materials.map(row=>[row.sourceSha256,row.storedSha256,row.sourceBytes,row.storedBytes]),
    expected.map(row=>[row.sha256,row.sha256,row.bytes,row.bytes]));
  assert.equal(imported.materials.at(-1).sourceSha256,manifest.scanFixture.sha256);
  assert.ok(read('inputs/truth/ocr-policy.json').allowedSourceSha256.includes(manifest.scanFixture.sha256));
  const nav=report('parse');
  assert.deepEqual([nav.status,nav.activation.intendedActivations],['RETURNED_TO_02',1]);
  assert.deepEqual(nav,main('guest-step02-navigation.json'));
  const parsed=report('observe-parse');
  for(const [index,material] of parsed.materials.entries()){
    const [route]=material.routes;
    assert.deepEqual([route.status,route.sourceMatches,route.resultVerified,route.finalEngine],
      ['succeeded',true,true,index===5?'mineru':'markitdown']);
  }
  const settled='state/main/step02-settled-originals.json';
  assert.equal(digest(settled),report('settled').sha256);
  const audit=verifySettledScan(read(settled),imported,parsed,manifest.scanFixture);
  assert.deepEqual(audit,main('step02-material06-ocr-audit.json'));
  assert.deepEqual([audit.pages,audit.organizationMentions],[2,2]);
});

test('the B02 operator receipt binds the real reply and each of its six source attachments',()=>{
  const witness=verifyWitness(join(root,'state/operator'),'parse-evidence',workspaceId);
  assert.deepEqual(witness,main('parse-evidence.json'));
  assert.deepEqual(Object.keys(witness.checks),criteria['parse-evidence']);
  for(const [check,{file}] of Object.entries(witness.checks)){
    const attachment=read('state/operator/evidence/'+file);
    assert.deepEqual([attachment.run,attachment.id,attachment.workspaceId,attachment.check,attachment.result],
      [run,witness.id,workspaceId,check,'PASS']);
    assert.deepEqual(attachment.operatorConfirmation,{outcome:'PASS',messageId:'msg_2e65be9e132d'});
    for(const source of attachment.sources){
      assert.match(source.file,/^(?:state\/(?:main|network)\/|inputs\/truth\/)[^/]+$/u);
      const raw=bytes(source.file);
      assert.deepEqual([raw.length,hash(raw)],[source.bytes,source.sha256]);
    }
  }
});

test('B03 invokes the group action once, then independently verifies grouped, split and final snapshots',()=>{
  const group=report('group'), summary=archive.group;
  assert.deepEqual([group.status,group.submitted,group.intent.status,group.intent.actionId,group.requiresResolveAudit],
    ['SUBMITTED_REQUIRES_RESOLVE_AUDIT',true,'INVOKED','step03-initial-groups',true]);
  assert.equal(sequence.group,summary.seq);
  assert.deepEqual(finalFile('step03-initial-groups.intent.json'),group.intent.intent);
  assert.equal(win32.basename(group.intent.diagnosticPath),summary.diagnostic);
  const guard=finalFile(summary.diagnostic).position;
  assert.deepEqual([guard.status,guard.snapshot.available,guard.snapshot.intersectsMeasuredClip],['READY',true,true]);
  assert.equal(summary.repositioned,!!guard.recoveryDiagnostic);
  const input=stage=>({captureBytes:bytes('state/main/'+stage+'.json'),settledBytes:bytes('state/main/step02-settled-originals.json'),
    proofBytes:bytes('state/main/step01-materials.json')});
  const scope={run,guestRoot:manifest.guestRoot,outputRoot:manifest.outputRoot};
  const scan=auditCurrentStep03(input('scan'),scope);
  assert.deepEqual(scan.currentScanProof,finalFile('step03-current-scan-valid.json'));
  const initial=auditCurrentStep03(input('capture-initial'),scope);
  const split=auditCurrentStep03(input('capture-split'),scope);
  assert.notEqual(initial.resources.resolve.containerSha256,split.resources.resolve.containerSha256);
  const groups=auditGroups(main('capture-split.json'),main('step01-materials.json'));
  assert.equal(groups.status,'PASS');
  assertScanOrganization(groups,manifest.scanFixture);
  assert.equal(auditRound17Snapshot(input('snapshot')).completion.valid,true);
  assert.equal(archive.checkpoints.B03,'PASS');
});

test('the ordered checkpoint proofs and evidence index match the saved run bytes',()=>{
  assert.deepEqual([archive.main.checkpointCount,archive.completed.length],[39,39]);
  assert.deepEqual(archive.completed,manifest.businessSteps.slice(0,archive.completed.length).map(step=>step.id));
  let previous=0;
  for(const id of archive.completed){
    const proof=main('completed-'+id+'.json');
    const name='response-'+proof.seq+'.json', response=main(name);
    assert.ok(proof.seq>previous);
    assert.deepEqual([proof.run,proof.id,proof.seq,proof.sha256],[run,id,sequence[id],digest('state/main/'+name)]);
    assert.deepEqual([response.run,response.id,response.seq],[run,id,proof.seq]);
    previous=proof.seq;
  }
  const files=['authorization.json',...readdirSync(join(root,'state'),{recursive:true})
    .map(name=>('state/'+name).replaceAll('\\','/')).filter(name=>statSync(join(root,name)).isFile())].sort();
  assert.equal(files.length,Object.keys(archive.evidence).length);
  assert.deepEqual(Object.keys(archive.evidence),files);
  for(const file of files)assert.equal(archive.evidence[file],digest(file),file);
});



test('the protection snapshots and shutdown receipts prove unchanged inputs and both task removals',()=>{
  const terminal=main('result.json'), readback=main('administrative-readback.json'), final=main('final-readback.json');
  assert.equal(terminal.protectionUnchanged,true);
  assert.equal(digest('state/main/guest-before.json'),digest('state/main/guest-after.json'));
  assert.equal(digest('state/main/before.json'),digest('state/main/after.json'));
  assert.deepEqual(main('guest-before.json').flatEvidenceFiles,net('network-result.json').flatEvidenceFiles);
  assert.deepEqual(readback.candidateProcesses,[]);
  const mainReady=readback.tasks.find(row=>row.name===task);
  assert.equal(archive.protection.snapshotMs,Date.parse(readback.beforeUtc)-Date.parse(mainReady.lastRunUtc));
  assert.ok(archive.protection.snapshotMs>0);
  assert.equal(archive.protection.guestSnapshotBytes,bytes('state/main/guest-before.json').length);
  assert.deepEqual(archive.workspaceRecovery,readback.workspaceRecovery.value);
  for(const phase of archive.workspaceRecovery){
    assert.equal(phase.outcome,'passed');
    assert.ok(Number.isInteger(phase.elapsedMs)&&phase.elapsedMs>=0);
  }
  assert.deepEqual(final.tasks,[{task,remaining:false},{task:networkTask,remaining:false}]);
  assert.equal(main('cleanup.json').xmlSha256,digest('state/main/task.xml'));
  assert.equal(net('cleanup.json').xmlSha256,digest('state/network/task.xml'));
  assert.deepEqual([main('cleanup.json').remaining,net('cleanup.json').remaining,main('cleanup.json').forceUsed,net('cleanup.json').forceUsed],
    [false,false,false,false]);
  assert.ok(terminal.closes.length>0);
  for(const close of terminal.closes){
    assert.deepEqual([close.status,close.closeCalls,close.forceUsed,close.remainingChecked,close.remaining],['CLOSED',1,false,true,[]]);
    assert.deepEqual([close.exitProof.source,close.exitProof.checked,close.exitProof.exited],['GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE',true,true]);
    assert.ok(Date.parse(close.exitProof.startedUtc)<=Date.parse(close.exitProof.exitUtc));
  }
  assert.equal(final.nextRequestPresent,false);
  for(const {name,bytes:count,sha256} of final.files){
    const raw=bytes('state/main/final-readback-files/'+name);
    assert.deepEqual([raw.length,hash(raw)],[count,sha256]);
  }
});

test('manual checkpoints bind each completed readback to exactly one intent',()=>{
  const final=main('final-readback.json');
  const operations=['plan','apply','revoke'];
  assert.deepEqual(Object.keys(archive.manual),operations);
  for(const [operation,row] of Object.entries(archive.manual)){
    const id='step04-manual-'+operation;
    const response=report(id);
    assert.equal(transition(id,response),'advance');
    assert.deepEqual([row.seq,row.writeIntent,row.readback],[sequence[id],id+'.intent.json',response.readback]);
    assert.deepEqual(finalFile(row.writeIntent),response.intent.intent);
    assert.equal(final.files.filter(file=>file.name===row.writeIntent).length,1);
  }
  const plan=archive.manual.plan.readback;
  assert.deepEqual([plan.plannedMaterialCount,plan.plannedHitCount,plan.plannedCharacterCount,plan.materialItemMatches],[1,1,3,true]);
  assert.equal(archive.manual.apply.readback.ruleRowCount,1);
  assert.deepEqual([archive.manual.revoke.readback.ruleAlreadyWithdrawn,archive.manual.revoke.readback.withdrawButtonCount],[true,0]);
});

test('B04 exchanges one intent for each of the six individual and three batch writes',()=>{
  const final=main('final-readback.json');
  const individual=['name-confirm','name-edit','name-revoke','name-keep','name-final','buyer-confirm'];
  for(const [index,name] of individual.entries()){
    const id='step04-'+name, action=report(id).submitted.intent;
    assert.deepEqual([sequence[id],action.status,action.actionId],[47+index,'INVOKED',id]);
    assert.deepEqual(finalFile(id+'.intent.json'),action.intent);
    assert.equal(final.files.filter(file=>file.name===id+'.intent.json').length,1);
  }
  for(const [index,name] of ['enterprise','email','name-batch'].entries()){
    const id='step04-'+name, planned=report(id+'-plan'), applied=report(id+'-apply');
    assert.deepEqual([sequence[id+'-plan'],planned.status,sequence[id+'-apply'],applied.status],
      [53+2*index,'SUBMITTED_PLAN_ONLY',54+2*index,'SUBMITTED']);
    for(const [operation,response] of [['plan',planned],['apply',applied]]){
      const file=id+'-'+operation+'.intent.json';
      assert.deepEqual(finalFile(file),response.intent.intent);
      assert.equal(final.files.filter(row=>row.name===file).length,1);
    }
  }
});

test('the host stops after the review witness timeout and archives the late confirmation separately',()=>{
  const terminal=main('result.json'), final=main('final-readback.json');
  assert.deepEqual([archive.overall,terminal.status,terminal.requests,archive.main.firstIncomplete,archive.main.operatorRequests],
    ['STOPPED','STOPPED',63,'review-evidence',2]);
  assert.equal(archive.completed.at(-1),'step04-manual-revoke');
  assert.deepEqual(archive.checkpoints,{
    B01:'PASS',B02:'PASS',B03:'PASS',B04:'PARTIAL',B05:'NOT_RUN',B06:'NOT_RUN',B07:'NOT_RUN',B08:'NOT_RUN',B09:'NOT_RUN',
  });
  assert.match(bytes('state/main/driver-error.log').toString('utf8'),/AssertionError.*R18_OPERATOR_EVIDENCE_TIMEOUT/u);
  assert.equal(archive.main.hostFault,'R18_OPERATOR_EVIDENCE_TIMEOUT');
  assert.deepEqual([terminal.fault.stage,terminal.fault.phase,terminal.fault.code],
    ['review-evidence','ack','R18_UNCLASSIFIED_EXCEPTION']);
  assert.deepEqual(finalFile('stop.json'),{run,reason:'R18_HOST_STOP'});
  assert.deepEqual(finalFile('request-63.json'),{run,id:'review-evidence',seq:63});
  assert.deepEqual(finalFile('response-63.json'),main('response-63.json'));
  assert.deepEqual(main('response-63.json').report,{status:'AWAITING_EVIDENCE',workspaceId});
  assert.equal(final.files.some(file=>file.name==='ack-63.json'),false);
  assert.equal(final.nextRequestPresent,false);
  const lateFile='state/operator/late-confirmations/review-evidence.json';
  const late=read(lateFile);
  assert.deepEqual(archive.lateOperatorConfirmation,{file:lateFile,sha256:digest(lateFile),
    messageId:'msg_c157481f32d3',witnessAccepted:false});
  assert.deepEqual([late.run,late.id,late.seq,late.workspaceId,late.messageId,late.disposition,late.witnessAccepted],
    [run,'review-evidence',63,workspaceId,'msg_c157481f32d3','RECEIVED_AFTER_DRIVER_TIMEOUT',false]);
  assert.deepEqual(late.response,{file:'state/main/response-63.json',sha256:digest('state/main/response-63.json')});
  assert.deepEqual(late.operatorConfirmed,Object.fromEntries(criteria['review-evidence'].map(check=>[check,'PASS'])));
  assert.ok(!Object.hasOwn(archive.evidence,'state/operator/review-evidence.json'));
});
