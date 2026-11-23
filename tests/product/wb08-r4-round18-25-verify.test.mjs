import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {join, win32} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {assertScanOrganization, criteria, verifySettledScan, verifyWitness} from '../../artifacts/WB-08/r4-round18-20261123-25/checks.mjs';
import {auditCurrentStep03} from '../../artifacts/WB-08/r4-round18-20261123-25/auditors/audit-current-step03.mjs';
import {auditGroups} from '../../artifacts/WB-08/r4-round18-20261123-25/auditors/audit-step03.mjs';
import {auditRound17Snapshot} from '../../artifacts/WB-08/r4-round18-20261123-25/auditors/snapshot-render-verifier.mjs';
import {validateOfflineResult} from '../../artifacts/WB-08/r4-round18-20261123-25/local-tools/network.mjs';

const root=fileURLToPath(new URL('../../artifacts/WB-08/r4-round18-20261123-25/',import.meta.url));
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

test('R4-25 binds one offline and one main dispatch to the approved manifest and bridge session',()=>{
  assert.equal(manifestSha256,'33921ca405f2a5eb9c5f99e3c692bd1b3d01b4f69273f7eb39a560e1e0f6a0ff');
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
    assert.deepEqual(attachment.operatorConfirmation,{outcome:'PASS',messageId:'msg_b89dec756d89'});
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
  assert.equal(archive.main.checkpointCount,37);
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
  assert.equal(files.length,802);
  assert.deepEqual(Object.keys(archive.evidence),files);
  for(const file of files)assert.equal(archive.evidence[file],digest(file),file);
});



test('B04 writes all six individual decisions and all three batch decisions once',()=>{
  const final=main('final-readback.json');
  const individual=['name-confirm','name-edit','name-revoke','name-keep','name-final','buyer-confirm'];
  assert.deepEqual(Object.keys(archive.decisions),individual.map(name=>'step04-'+name));
  for(const [i,name] of individual.entries()){
    const step='step04-'+name;
    const {status,submitted}=report(step),file=step+'.intent.json';
    assert.deepEqual([sequence[step],status,submitted.status,submitted.intent.status,submitted.intent.actionId],
      [i+44,'SUBMITTED','SUBMITTED','INVOKED',step]);
    assert.deepEqual(finalFile(file),submitted.intent.intent);
    assert.equal(final.files.filter(row=>row.name===file).length,1);
  }
  for(const [i,name] of ['enterprise','email','name-batch'].entries()){
    const plan='step04-'+name+'-plan',apply='step04-'+name+'-apply';
    assert.deepEqual([sequence[plan],report(plan).status,sequence[apply],report(apply).status],
      [50+2*i,'SUBMITTED_PLAN_ONLY',51+2*i,'SUBMITTED']);
    for(const step of [plan,apply]){
      const action=report(step).intent,file=step+'.intent.json';
      assert.deepEqual([action.status,action.actionId],['INVOKED',step]);
      assert.deepEqual(finalFile(file),action.intent);
      assert.equal(final.files.filter(row=>row.name===file).length,1);
    }
  }
});


test('manual selection and planning passed, followed by a fail-closed readback before writing',()=>{
  const terminal=main('result.json'),final=main('final-readback.json');
  assert.deepEqual([terminal.status,terminal.requests,terminal.fault.stage,terminal.fault.phase,terminal.fault.code,
    terminal.fault.exceptionType,terminal.fault.hresult],
   ['STOPPED',58,'step04-manual-apply','manual-readback','R18_MANUAL_PLAN_NOT_ONE_OCCURRENCE','System.Management.Automation.RuntimeException',-2146233087]);
  const {uiReadAttempts,...facts}=terminal.fault.readbackDiagnostics;
  assert.ok(uiReadAttempts>1);
  assert.deepEqual(facts,{uiTransientReads:0,headingCount:0,summaryCount:0,plannedMaterialCount:0,plannedHitCount:0,
    plannedCharacterCount:0,enumeratedCharacterCount:0,engineCharacterCount:0,countsParsed:false});
  assert.deepEqual(archive.checkpoints,{
    B01:'PASS',B02:'PASS',B03:'PASS',B04:'PARTIAL',B05:'NOT_RUN',B06:'NOT_RUN',B07:'NOT_RUN',B08:'NOT_RUN',B09:'NOT_RUN',
  });
  assert.equal(archive.completed.at(-1),'step04-manual-plan');
  assert.deepEqual([sequence['open-manual-load'],report('open-manual-load').status],[56,'SUBMITTED_READ_ONLY']);
  assert.deepEqual(finalFile('step04-manual-load.intent.json'),report('open-manual-load').intent.intent);
  const plan=report('step04-manual-plan');
  assert.deepEqual([sequence['step04-manual-plan'],plan.status,plan.intent.status,plan.intent.actionId],
    [57,'SUBMITTED_PLAN_ONLY','INVOKED','step04-manual-plan']);
  assert.deepEqual(Object.keys(plan.prepared.selection).sort(),['characters','selectionStatus','utc']);
  assert.deepEqual([plan.prepared.selection.characters,plan.prepared.selection.selectionStatus],[3,'已选 27–30']);
  assert.deepEqual(finalFile('step04-manual-plan.intent.json'),plan.intent.intent);
  assert.equal(final.files.filter(row=>row.name==='step04-manual-plan.intent.json').length,1);
  assert.deepEqual(archive.faultReadback,{request:{run,id:'step04-manual-apply',seq:58},responsePresent:false,
    ackPresent:false,intentPresent:false,quickIntentPresent:false,nextRequestPresent:false});
  assert.equal(archive.main.operatorRequests,1);
  assert.deepEqual(finalFile('stop.json'),{run,reason:'R18_HOST_STOP'});
  for(const file of ['ack-58.json','response-58.json','step04-manual-apply.intent.json','step04-manual-revoke.intent.json']){
    assert.ok(!final.files.some(row=>row.name===file),file);
  }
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
  assert.equal(archive.protection.snapshotMs,42344);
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
