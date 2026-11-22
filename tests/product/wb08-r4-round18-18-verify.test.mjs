import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,readdirSync,statSync} from 'node:fs';
import {join,win32} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {criteria,reviewCaptureLeaf,transition,verifySettledScan,verifyWitness} from '../../artifacts/WB-08/r4-round18-20261122-18/checks.mjs';

import {auditCurrentStep03} from '../../artifacts/WB-08/r4-round18-20261122-18/auditors/audit-current-step03.mjs';

const root=fileURLToPath(new URL('../../artifacts/WB-08/r4-round18-20261122-18/',import.meta.url));
const bytes=name=>readFileSync(join(root,name));
const read=name=>JSON.parse(bytes(name));
const hash=data=>createHash('sha256').update(data).digest('hex');
const digest=name=>hash(bytes(name));
const main=name=>read('state/main/'+name);
const net=name=>read('state/network/'+name);
const manifest=read('manifest.json'), archive=read('execution-verification.json');

test('R4-18 closed the offline check and dispatched only the specifically authorized run',()=>{
  const {run,manifestSha256}=archive;
  assert.equal(manifestSha256,'c88d2f906eaf2cbcefd392a476df421bb46347929aab38dfe9f48017eeb56655');
  assert.equal(digest('manifest.json'),manifestSha256);
  assert.deepEqual(read('authorization.json'),{run,manifestSha256,approvedFullR4:true,fullR4Allowed:true,
    ocrAllowed:true,maxOcr:1,maxDispatches:1,vmwareCable:{disconnected:true,source:'USER_CONFIRMED_THIS_TURN'}});
  const bridge=read('state/bridge-ready.json');
  assert.equal(bridge.state,'READY');
  assert.ok(Date.parse(bridge.expiresAt)>Date.parse(bridge.checkedAt));
  assert.deepEqual(main('dispatch.claim'),{run,task:manifest.task,manifestSha256});
  assert.deepEqual(net('dispatch.claim.json'),{run,task:manifest.networkTask,manifestSha256});
  assert.equal(manifest.install,'C:\\PaddleCandidate-09\\CaseRedactor-Paddle');
  const network=net('network-result.json');
  assert.deepEqual([network.status,network.productStarts,network.uiaSamples],['R18_OFFLINE_CONTEXT_PASS',0,0]);
  assert.deepEqual(network.network,[{name:'Ethernet0',status:'Disconnected'}]);
  assert.deepEqual(main('administrative-readback.json').launchDirectories,['launch-start']);
});

test('B01 verifies six materials and the allowlisted Material 06 survived import byte-for-byte',()=>{
  const imported=main('step01-materials.json');
  assert.deepEqual([imported.status,imported.receiptCount,imported.materials.length],['PASS',1,6]);
  const expected=read('payload/runner/版本与素材清单.json').materials.filter(row=>row.role==='positive');
  assert.deepEqual(imported.materials.map(material=>[material.sourceSha256,material.storedSha256,material.storedBytes]),
    expected.map(row=>[row.sha256,row.sha256,row.bytes]));
  assert.equal(transition('verify-import',main('response-4.json').report),'advance');
  assert.equal(imported.materials[5].sourceSha256,manifest.scanFixture.sha256);
  assert.ok(read('inputs/truth/ocr-policy.json').allowedSourceSha256.includes(imported.materials[5].sourceSha256));
});

test('B02 used one parse activation, verified all six routes and checked the real two-page OCR',()=>{
  const nav=main('response-5.json').report;
  assert.equal(transition('parse',nav),'advance');
  assert.deepEqual([nav.status,nav.activation.intendedActivations],['RETURNED_TO_02',1]);
  assert.deepEqual(nav,main('guest-step02-navigation.json'));
  const response=main('response-25.json');
  assert.equal(transition('observe-parse',response.report),'advance');
  assert.equal(response.report.materials.length,6);
  for(const [index,material] of response.report.materials.entries()){
    const [route]=material.routes;
    assert.deepEqual([route.status,route.sourceMatches,route.resultVerified,route.finalEngine],
      ['succeeded',true,true,index===5?'mineru':'markitdown']);
  }
  const [ocr]=response.report.materials[5].routes[0].attempts;
  assert.deepEqual([ocr.engineVersion,ocr.durationMs,ocr.status],['paddleocr-3.7.0',109152,'succeeded']);
  assert.equal(main('response-26.json').report.sha256,digest('state/main/step02-settled-originals.json'));
  const audited=verifySettledScan(main('step02-settled-originals.json'),main('step01-materials.json'),response.report,manifest.scanFixture);
  assert.deepEqual(audited,main('step02-material06-ocr-audit.json'));
  assert.deepEqual([audited.pages,audited.organizationMentions],[2,2]);
});

test('the one operator witness is scoped to this workspace and each attachment hashes to its underlying evidence',()=>{
  const workspaceId=main('step01-materials.json').workspace.workspaceId;
  const witness=verifyWitness(join(root,'state/operator'),'parse-evidence',workspaceId);
  assert.deepEqual(witness,main('parse-evidence.json'));
  assert.deepEqual(Object.keys(witness.checks),criteria['parse-evidence']);
  assert.equal(main('completed-parse-evidence.json').seq,27);
  for(const [check,{file}] of Object.entries(witness.checks)){
    const attachment=read('state/operator/evidence/'+file);
    assert.deepEqual([attachment.run,attachment.id,attachment.workspaceId,attachment.check,attachment.result],
      [manifest.run,witness.id,workspaceId,check,'PASS']);
    assert.deepEqual(attachment.operatorConfirmation,{outcome:'PASS',messageId:'msg_bc9fe49fbc0b'});
    for(const source of attachment.sources){
      assert.match(source.file,/^(?:state\/(?:main|network)\/|inputs\/truth\/)[^/]+$/u);
      const raw=bytes(source.file);
      assert.deepEqual([raw.length,hash(raw)],[source.bytes,source.sha256]);
    }
  }
});


const groupReadback=()=>main('group-stop-readback.json');
const group=name=>main('group-stop-evidence/'+name);
const evidenceByPrefix=prefix=>group(groupReadback().files.find(row=>row.name.startsWith(prefix)).name);

test('the live filename guard accepted the first B03 capture and delivered the six-source proof to the guest',()=>{
  const response=main('response-32.json'), snapshot=main('scan.json');
  assert.equal(transition('recognize',main('response-31.json').report),'advance');
  assert.equal(transition('scan',response.report),'advance');
  const leaf=reviewCaptureLeaf('scan',response.report,manifest.guestRoot,snapshot.workspaceId);
  assert.match(leaf,/^review-capture-\d{8}T\d{13}Z\.json$/u);
  assert.doesNotMatch(leaf,/^review-capture-\d+Z\.json$/u);
  assert.equal(win32.basename(response.report.path),archive.scan.artifactBasename);
  assert.equal(archive.scan.sha256,digest('state/main/scan.json'));
  assert.equal(main('completed-scan.json').seq,32);
  assert.equal(main('completed-scan.json').sha256,digest('state/main/response-32.json'));
  const audit=auditCurrentStep03({captureBytes:bytes('state/main/scan.json'),
    settledBytes:bytes('state/main/step02-settled-originals.json'),proofBytes:bytes('state/main/step01-materials.json')});
  assert.equal(audit.currentScanProof.status,'CURRENT_SCAN_VALID');
  assert.equal(audit.currentScanProof.sourceBindings.length,6);
  assert.deepEqual(audit.currentScanProof,group('step03-current-scan-valid.json'));
});

test('B03 stopped before group submission when the same button moved outside the final measured viewport',()=>{
  const terminal=main('result.json'), readback=groupReadback(), fault=main('group-first-fault.json');
  assert.deepEqual([terminal.status,terminal.fault.stage,terminal.fault.code,terminal.requests],
    ['STOPPED','group','R18_STEP_RESULT_BLOCKED',34]);
  assert.deepEqual(group('stop.json'),{run:manifest.run,reason:'R18_HOST_STOP'});
  assert.deepEqual(group('request-34.json'),{run:manifest.run,id:'group',seq:34});
  assert.equal(transition('review',main('response-33.json').report),'advance');
  const positioned=evidenceByPrefix('step03-visibility-position-').position;
  const final=evidenceByPrefix('step03-visibility-before-intent-').position;
  assert.deepEqual([positioned.status,positioned.snapshot.target.offscreen,positioned.snapshot.intersectsMeasuredClip],
    ['READY',false,true]);
  assert.deepEqual([final.status,final.reason,final.snapshot.target.offscreen,final.snapshot.intersectsMeasuredClip,final.submitted],
    ['BLOCKED','FINAL_POSITION_NOT_AVAILABLE',true,false,false]);
  assert.deepEqual(positioned.snapshot.target.runtimeId,final.snapshot.target.runtimeId);
  assert.deepEqual([positioned.snapshot.target.bounds.y,final.snapshot.target.bounds.y],[555,955]);
  assert.deepEqual([readback.groupIntentPresent,readback.response34Present,readback.ack34Present,readback.request35Present],[false,false,false,false]);
  assert.deepEqual(fault,archive.groupFirstFault);
  assert.deepEqual(archive.completed,['start','create','import','verify-import','parse','observe-parse','settled',
    'parse-evidence','categories','save-policy','detect','recognize','scan','review']);
  assert.deepEqual(Object.values(archive.checkpoints),['PASS','PASS','PARTIAL_GROUP_BUTTON_NOT_AVAILABLE',
    ...Array(6).fill('NOT_RUN')]);
  assert.equal(existsSync(join(root,'state/main/response-34.json')),false);
  assert.equal(existsSync(join(root,'state/main/completed-group.json')),false);
  assert.match(bytes('state/main/host-driver-run.txt').toString(),/R18_TERMINAL_STOP/u);
  for(const {name,bytes:length,sha256} of readback.files){
    const file=bytes('state/main/group-stop-evidence/'+name);
    assert.deepEqual([file.length,hash(file)],[length,sha256]);
  }
});

test('normal close proves exit of the opened PID and binds both verified task removals to saved XML',()=>{
  const product=main('guest-product-bound.json'), [close]=main('result.json').closes;
  assert.deepEqual([close.status,close.closeCalls,close.normalCloseRequested,close.forceUsed,close.remainingChecked,close.remaining],
    ['CLOSED',1,true,false,true,[]]);
  assert.deepEqual([close.exitProof.pid,close.exitProof.startedUtc,close.exitProof.source,close.exitProof.checked,close.exitProof.exited],
    [product.mainPid,product.startedUtc,'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE',true,true]);
  assert.ok(Date.parse(close.exitProof.exitUtc)>Date.parse(close.exitProof.startedUtc));
  assert.deepEqual(main('administrative-readback.json').candidateProcesses,[]);
  assert.deepEqual(groupReadback().tasks,[{task:manifest.task,remaining:false},{task:manifest.networkTask,remaining:false}]);
  for(const [branch,task] of [['main',manifest.task],['network',manifest.networkTask]]){
    assert.deepEqual(read('state/'+branch+'/cleanup.json'),{task,remaining:false,forceUsed:false,xmlSha256:digest('state/'+branch+'/task.xml')});
  }
});

test('guest and host protected evidence is identical and all run evidence is indexed',()=>{
  const guest=main('guest-before.json'), host=main('before.json');
  assert.equal(digest('state/main/guest-before.json'),digest('state/main/guest-after.json'));
  assert.equal(digest('state/main/before.json'),digest('state/main/after.json'));
  assert.deepEqual([host.roots,host.files,host.directories,host.flatEvidenceFiles],[72,18125,1163,109]);
  assert.deepEqual([guest.existingCases.length,guest.existingReleases.length,guest.flatEvidenceFiles.length],[28,7,10]);
  assert.deepEqual(guest.flatEvidenceFiles,net('network-result.json').flatEvidenceFiles);
  const files=['authorization.json',...readdirSync(join(root,'state'),{recursive:true})
    .map(n=>'state/'+n.replaceAll('\\','/')).filter(n=>statSync(join(root,n)).isFile()).sort()];
  assert.equal(files.length,515);
  assert.deepEqual(Object.keys(archive.evidence),files);
  for(const name of files)assert.equal(archive.evidence[name],digest(name),name);
});
