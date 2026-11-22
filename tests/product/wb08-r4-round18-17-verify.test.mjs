import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,readdirSync,statSync} from 'node:fs';
import {join,win32} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {criteria,transition,verifySettledScan,verifyWitness} from '../../artifacts/WB-08/r4-round18-20261122-17/checks.mjs';

const root=fileURLToPath(new URL('../../artifacts/WB-08/r4-round18-20261122-17/',import.meta.url));
const bytes=name=>readFileSync(join(root,name));
const read=name=>JSON.parse(bytes(name));
const hash=data=>createHash('sha256').update(data).digest('hex');
const digest=name=>hash(bytes(name));
const main=name=>read('state/main/'+name);
const net=name=>read('state/network/'+name);
const manifest=read('manifest.json'), archive=read('execution-verification.json');

test('R4-17 closed the offline check and dispatched only the specifically authorized run',()=>{
  const {run,manifestSha256}=archive;
  assert.equal(manifestSha256,'cdbe4352c26db1651abaadf851d9edd6642888cd903c0a7fe8b123e4753d895d');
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
  const response=main('response-23.json');
  assert.equal(transition('observe-parse',response.report),'advance');
  assert.equal(response.report.materials.length,6);
  for(const [index,material] of response.report.materials.entries()){
    const [route]=material.routes;
    assert.deepEqual([route.status,route.sourceMatches,route.resultVerified,route.finalEngine],
      ['succeeded',true,true,index===5?'mineru':'markitdown']);
  }
  const [ocr]=response.report.materials[5].routes[0].attempts;
  assert.deepEqual([ocr.engineVersion,ocr.durationMs,ocr.status],['paddleocr-3.7.0',89491,'succeeded']);
  assert.equal(main('response-24.json').report.sha256,digest('state/main/step02-settled-originals.json'));
  const audited=verifySettledScan(main('step02-settled-originals.json'),main('step01-materials.json'),response.report,manifest.scanFixture);
  assert.deepEqual(audited,main('step02-material06-ocr-audit.json'));
  assert.deepEqual([audited.pages,audited.organizationMentions],[2,2]);
});

test('the one operator witness is scoped to this workspace and each attachment hashes to its underlying evidence',()=>{
  const workspaceId=main('step01-materials.json').workspace.workspaceId;
  const witness=verifyWitness(join(root,'state/operator'),'parse-evidence',workspaceId);
  assert.deepEqual(witness,main('parse-evidence.json'));
  assert.deepEqual(Object.keys(witness.checks),criteria['parse-evidence']);
  assert.equal(main('completed-parse-evidence.json').seq,25);
  for(const [check,{file}] of Object.entries(witness.checks)){
    const attachment=read('state/operator/evidence/'+file);
    assert.deepEqual([attachment.run,attachment.id,attachment.workspaceId,attachment.check,attachment.result],
      [manifest.run,witness.id,workspaceId,check,'PASS']);
    assert.deepEqual(attachment.operatorConfirmation,{outcome:'PASS',messageId:'msg_31b0941c12b9'});
    for(const source of attachment.sources){
      assert.match(source.file,/^(?:state\/(?:main|network)\/|inputs\/truth\/)[^/]+$/u);
      const raw=bytes(source.file);
      assert.deepEqual([raw.length,hash(raw)],[source.bytes,source.sha256]);
    }
  }
});

test('the first fault is the host basename guard on a complete B03 scan capture and stops all later checkpoints',()=>{
  const response=main('response-30.json'), terminal=main('result.json'), fault=main('host-first-fault.json');
  assert.equal(transition('recognize',main('response-29.json').report),'advance');
  assert.equal(transition('scan',response.report),'advance');
  assert.deepEqual([terminal.status,terminal.fault.stage,terminal.fault.code,terminal.requests],
    ['STOPPED','scan','R18_UNCLASSIFIED_EXCEPTION',30]);
  assert.deepEqual(main('stop.json'),{run:manifest.run,reason:'R18_HOST_STOP'});
  assert.equal(win32.dirname(response.report.path),manifest.guestRoot);
  assert.equal(win32.basename(response.report.path),fault.actualBasename);
  assert.match(fault.actualBasename,/^review-capture-\d{8}T\d{13}Z\.json$/u);
  assert.doesNotMatch(fault.actualBasename,new RegExp(fault.expectedBasenamePattern,'u'));
  assert.ok(bytes('driver.mjs').toString().includes(fault.expectedBasenamePattern));
  assert.match(bytes('state/main/host-driver-run.txt').toString(),/driver\.mjs:61:29/u);
  assert.equal(fault.rawCaptureSha256,digest('state/main/'+fault.actualBasename));
  const capture=main(fault.actualBasename);
  assert.deepEqual([capture.run,capture.workspaceId,capture.complete,capture.sources.length],
    [manifest.run,response.report.workspaceId,true,10]);
  assert.deepEqual(archive.completed,['start','create','import','verify-import','parse','observe-parse','settled',
    'parse-evidence','categories','save-policy','detect','recognize']);
  assert.deepEqual(Object.values(archive.checkpoints),['PASS','PASS','PARTIAL_SCAN_CAPTURE_FILENAME_REJECTED',
    ...Array(6).fill('NOT_RUN')]);
  assert.equal(existsSync(join(root,'state/main/response-31.json')),false);
  assert.equal(existsSync(join(root,'state/main/completed-scan.json')),false);
});

test('normal close proves exit of the opened PID and binds both verified task removals to saved XML',()=>{
  const product=main('guest-product-bound.json'), [close]=main('result.json').closes;
  assert.deepEqual([close.status,close.closeCalls,close.normalCloseRequested,close.forceUsed,close.remainingChecked,close.remaining],
    ['CLOSED',1,true,false,true,[]]);
  assert.deepEqual([close.exitProof.pid,close.exitProof.startedUtc,close.exitProof.source,close.exitProof.checked,close.exitProof.exited],
    [product.mainPid,product.startedUtc,'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE',true,true]);
  assert.ok(Date.parse(close.exitProof.exitUtc)>Date.parse(close.exitProof.startedUtc));
  assert.deepEqual(main('administrative-readback.json').candidateProcesses,[]);
  for(const [branch,task] of [['main',manifest.task],['network',manifest.networkTask]]){
    assert.deepEqual(read('state/'+branch+'/cleanup.json'),{task,remaining:false,forceUsed:false,xmlSha256:digest('state/'+branch+'/task.xml')});
  }
});

test('guest and host protected evidence is identical and all run evidence is indexed',()=>{
  const guest=main('guest-before.json'), host=main('before.json');
  assert.equal(digest('state/main/guest-before.json'),digest('state/main/guest-after.json'));
  assert.equal(digest('state/main/before.json'),digest('state/main/after.json'));
  assert.deepEqual([host.roots,host.files,host.directories,host.flatEvidenceFiles],[71,17491,1141,109]);
  assert.deepEqual([guest.existingCases.length,guest.existingReleases.length,guest.flatEvidenceFiles.length],[27,7,10]);
  assert.deepEqual(guest.flatEvidenceFiles,net('network-result.json').flatEvidenceFiles);
  const files=['authorization.json',...readdirSync(join(root,'state'),{recursive:true})
    .map(n=>'state/'+n.replaceAll('\\','/')).filter(n=>statSync(join(root,n)).isFile()).sort()];
  assert.equal(files.length,464);
  assert.deepEqual(Object.keys(archive.evidence),files);
  for(const name of files)assert.equal(archive.evidence[name],digest(name),name);
});
