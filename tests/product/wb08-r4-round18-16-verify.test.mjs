import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, readFileSync, readdirSync, statSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {transition} from '../../artifacts/WB-08/r4-round18-20261122-16/checks.mjs';
import {indexedZip} from '../../tools/paddle/zip-payload.mjs';
import {digestFile} from '../../tools/portable/zip-write.mjs';

const base=fileURLToPath(new URL('../../artifacts/WB-08/r4-round18-20261122-16/',import.meta.url));
const bytes=name=>readFileSync(join(base,name));
const read=name=>JSON.parse(bytes(name));
const sha=name=>createHash('sha256').update(bytes(name)).digest('hex');
const summary=read('execution-verification.json'), manifest=read('manifest.json');
const main=name=>read('state/main/'+name);
const net=name=>read('state/network/'+name);

test('the committed approval, dispatch claims, signed-off installation and offline precheck bind the same run',()=>{
  assert.equal(summary.manifestSha256,sha('manifest.json'));
  assert.equal(summary.manifestSha256,'65921609f4b16ea707a5743d84ae4f682ea7aa97621f279123d3f99de51428dc');
  const {run,manifestSha256}=summary;
  assert.deepEqual(read('authorization.json'),{run,manifestSha256,approvedFullR4:true,fullR4Allowed:true,ocrAllowed:true,
    maxOcr:1,maxDispatches:1,vmwareCable:{disconnected:true,source:'USER_CONFIRMED_THIS_TURN'}});
  const bridge=read('state/bridge-ready.json');
  assert.equal(bridge.state,'READY');
  assert.ok(Date.parse(bridge.expiresAt)>Date.parse(bridge.checkedAt));
  assert.deepEqual(main('dispatch.claim'),{run,task:manifest.task,manifestSha256});
  assert.deepEqual(net('dispatch.claim.json'),{run,task:manifest.networkTask,manifestSha256});
  assert.equal(manifest.install,'C:\\PaddleCandidate-09\\CaseRedactor-Paddle');
  const network=net('network-result.json');
  assert.deepEqual([network.status,network.productStarts,network.uiaSamples],['R18_OFFLINE_CONTEXT_PASS',0,0]);
  assert.deepEqual(network.network,[{name:'Ethernet0',status:'Disconnected'}]);
});

test('B01 verified six source-bound imports and B02 activated parsing once before returning to 02',()=>{
  const proof=main('step01-materials.json'), nav=main('guest-step02-navigation.json');
  const importResponse=main('response-4.json'), parseResponse=main('response-5.json');
  assert.equal(transition('verify-import',importResponse.report),'advance');
  assert.equal(transition('parse',parseResponse.report),'advance');
  assert.deepEqual([proof.status,proof.materials.length,proof.receiptCount],['PASS',6,1]);
  assert.equal(new Set(nav.activation.materialIds).size,6);
  assert.deepEqual(nav,parseResponse.report);
  assert.equal(nav.activation.intendedActivations,1);
  assert.deepEqual(nav.activation,main('guest-step02-activation-intent.json'));
  const product=main('guest-product-bound.json');
  assert.equal(product.mainSha256,manifest.candidate.pins.find(p=>p.path==='out/main/index.js').sha256);
  assert.equal(product.entry,manifest.install+'\\start-portable.cmd');
});

test('the first OCR refusal stopped the run at request 18 after four source-bound text results',()=>{
  const pending=main('response-17.json'), failure=main('response-18.json'), terminal=main('result.json');
  assert.equal(transition('observe-parse',pending.report),'observe');
  assert.throws(()=>transition('observe-parse',failure.report),/R18_OBSERVE_PARSE_RECEIPT_FAILED/);
  assert.deepEqual([failure.seq,terminal.requests,terminal.status,terminal.fault.code],
    [18,18,'STOPPED','R18_OBSERVE_PARSE_RECEIPT_FAILED']);
  const routes=failure.report.materials.map(m=>m.routes);
  assert.deepEqual(routes.map(r=>r.length),[1,1,1,1,0,1]);
  for(const [route] of routes.slice(0,4)){
    assert.deepEqual([route.status,route.resultVerified,route.sourceMatches,route.finalEngine],
      ['succeeded',true,true,'markitdown']);
  }
  const [ocr]=routes[5];
  assert.deepEqual([ocr.status,ocr.errorCode,ocr.failureStage,ocr.sourceMatches,ocr.resultVerified],
    ['failed','FORBIDDEN','engine',true,false]);
  assert.deepEqual(ocr.attempts,[{engine:'mineru',engineVersion:'paddleocr-3.7.0',durationMs:244,status:'failed',
    jobId:null,errorCode:'FORBIDDEN'}]);
  assert.deepEqual(summary.completed,['start','create','import','verify-import','parse']);
  assert.deepEqual(Object.values(summary.checkpoints),['PASS','PARTIAL_OCR_SOURCE_FORBIDDEN',...Array(7).fill('NOT_RUN')]);
  assert.equal(summary.parse.ocrVerified,false);
  assert.equal(existsSync(join(base,'state/operator')),false);
  assert.equal(existsSync(join(base,'state/main/response-19.json')),false);
});

test('the rejected OCR digest matches the pinned fixture and import and is absent from the installed policy',()=>{
  const row=main('ocr-policy-comparison.json');
  const expected=read('payload/runner/版本与素材清单.json').materials.find(m=>m.path.startsWith('materials/positive/06-'));
  assert.deepEqual([row.lockedFixtureSha256,row.importedSha256],[expected.sha256,main('step01-materials.json').materials[5].sourceSha256]);
  assert.equal(expected.sha256,row.importedSha256);
  assert.equal(row.policy.scope,'synthetic-ocr-only');
  assert.equal(row.policy.allowedSourceSha256.includes(row.importedSha256),false);
  assert.equal(row.allowed,false);
  assert.equal(row.candidateZipSha256,manifest.candidate.sha256);
  assert.deepEqual(row.routeAttempt,main('response-18.json').report.materials[5].routes[0].attempts[0]);
});

const zipPath=resolve(manifest.candidate.archive);
test('the archived OCR policy comparison matches the bytes in the Candidate 09 ZIP',
  {skip:!existsSync(zipPath)&&'requires local Candidate 09 ZIP'},()=>{
    const row=main('ocr-policy-comparison.json');
    assert.equal(digestFile(zipPath),row.candidateZipSha256);
    const zip=indexedZip(zipPath);
    try{
      const entry=zip.read('CaseRedactor-Paddle/'+row.policyPath);
      assert.equal(entry.sha256,row.policySha256);
      assert.deepEqual(JSON.parse(entry.data),row.policy);
    }finally{zip.close();}
  });

test('the four successful MarkItDown jobs each reached prepared and cleaned after the ACL repair',()=>{
  const diagnostic=main('administrative-readback.json');
  assert.deepEqual(diagnostic.markitdown,summary.markitdown);
  assert.deepEqual(diagnostic.workspaceRecovery.value.at(-1),
    {phase:'startup',elapsedMs:10244,outcome:'passed',code:null});
  assert.equal(diagnostic.markitdown.length,7);
  for(const material of main('response-18.json').report.materials.slice(0,4)){
    const id=material.routes[0].attempts[0].jobId;
    const trace=diagnostic.markitdown.find(row=>row.jobId===id);
    assert.deepEqual(trace.rows.filter(r=>r.event==='reached').map(r=>r.phase),
      ['prepare','prepared','grant-applied','started','worker-terminal','exited','cleaned']);
    assert.ok(trace.rows.every(r=>r.firstExpiredPhase===null));
    assert.equal(trace.rows.at(-1).code,null);
  }
});

test('normal close proved exit of the same product PID and verified both task removals',()=>{
  const [close]=main('result.json').closes, product=main('guest-product-bound.json');
  assert.equal(main('result.json').closes.length,1);
  assert.deepEqual([close.status,close.closeCalls,close.normalCloseRequested,close.forceUsed,close.remainingChecked,close.remaining],
    ['CLOSED',1,true,false,true,[]]);
  assert.deepEqual([close.exitProof.pid,close.exitProof.startedUtc,close.exitProof.source,close.exitProof.checked,close.exitProof.exited],
    [product.mainPid,product.startedUtc,'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE',true,true]);
  assert.ok(Date.parse(close.exitProof.exitUtc)>Date.parse(close.exitProof.startedUtc));
  assert.deepEqual(main('administrative-readback.json').candidateProcesses,[]);
  for(const [branch,task] of [['main',manifest.task],['network',manifest.networkTask]]){
    assert.deepEqual(read('state/'+branch+'/cleanup.json'),{task,remaining:false,forceUsed:false,xmlSha256:sha('state/'+branch+'/task.xml')});
  }
});

test('host, guest and flat evidence stayed byte-identical across the run and all receipts are indexed',()=>{
  assert.equal(sha('state/main/guest-before.json'),sha('state/main/guest-after.json'));
  assert.equal(sha('state/main/before.json'),sha('state/main/after.json'));
  const snapshot=main('guest-before.json');
  assert.equal(snapshot.existingCases.length,26);
  assert.equal(snapshot.existingReleases.length,7);
  assert.equal(snapshot.existingReleases.reduce((sum,r)=>sum+r.fileCount,0),145190);
  assert.deepEqual(snapshot.flatEvidenceFiles,net('network-result.json').flatEvidenceFiles);
  const files=['authorization.json',...readdirSync(join(base,'state'),{recursive:true})
    .map(n=>('state/'+n).replaceAll('\\','/')).filter(n=>statSync(join(base,n)).isFile()).sort()];
  assert.equal(files.length,345);
  assert.deepEqual(Object.keys(summary.evidence),files);
  for(const name of files)assert.equal(summary.evidence[name],sha(name),name);
});
