import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, readFileSync, readdirSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {transition} from '../../artifacts/WB-08/r4-round18-20261122-15/checks.mjs';

const base=fileURLToPath(new URL('../../artifacts/WB-08/r4-round18-20261122-15/',import.meta.url));
const bytes=name=>readFileSync(join(base,name));
const read=name=>JSON.parse(bytes(name));
const sha=name=>createHash('sha256').update(bytes(name)).digest('hex');
const summary=read('execution-verification.json'), manifest=read('manifest.json');
const main=name=>read('state/main/'+name);
const net=name=>read('state/network/'+name);

test('the committed approval, dispatch claims, signed-off installation and offline precheck bind the same run',()=>{
  assert.equal(summary.manifestSha256,sha('manifest.json'));
  assert.equal(summary.manifestSha256,'1c56f10758b627d5ecaa5c40349c85a00fe2f492e86e28c9007f566a55814a1c');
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

test('first route failure stopped execution after request seven without advancing to more materials or checkpoints',()=>{
  const pending=main('response-6.json'), failure=main('response-7.json'), terminal=main('result.json');
  assert.equal(transition('observe-parse',pending.report),'observe');
  assert.throws(()=>transition('observe-parse',failure.report),/R18_OBSERVE_PARSE_RECEIPT_FAILED/);
  assert.deepEqual([failure.seq,terminal.requests,terminal.status,terminal.fault.code],
    [7,7,'STOPPED','R18_OBSERVE_PARSE_RECEIPT_FAILED']);
  const counts=failure.report.materials.map(m=>m.routes.length);
  assert.deepEqual(counts,[1,1,0,0,0,0]);
  for(const material of failure.report.materials.slice(0,2)){
    const [route]=material.routes;
    assert.deepEqual([route.status,route.errorCode,route.sourceMatches,route.attempts.length],
      ['failed','ISOLATION_REQUIRED',true,1]);
    assert.equal(route.attempts[0].engine,'markitdown');
  }
  assert.deepEqual(summary.completed,['start','create','import','verify-import','parse']);
  assert.deepEqual(Object.values(summary.checkpoints),['PASS','PARTIAL_MARKITDOWN_ISOLATION_REQUIRED',...Array(7).fill('NOT_RUN')]);
  assert.equal(summary.parse.ocrVerified,false);
  assert.equal(existsSync(join(base,'state/operator')),false);
  assert.equal(existsSync(join(base,'state/main/response-8.json')),false);
});

test('guest diagnostic rows locate the isolation failure before prepared and contain only closed fields',()=>{
  const diagnostic=main('administrative-readback.json');
  const {markitdown,workspaceRecovery}=summary;
  assert.deepEqual(markitdown,diagnostic.markitdown);
  assert.deepEqual(workspaceRecovery,diagnostic.workspaceRecovery.value);
  assert.deepEqual(workspaceRecovery.at(-1),{phase:'startup',elapsedMs:11241,outcome:'passed',code:null});
  assert.equal(markitdown.length,2);
  for(const job of markitdown){
    assert.match(job.jobId,/^[a-f0-9-]{36}$/);
    assert.equal(job.rows.length,2);
    assert.deepEqual(job.rows[0],{phase:'prepare',event:'reached',elapsedMs:0,firstExpiredPhase:null,code:null});
    assert.deepEqual(job.rows[1],{phase:'prepare',event:'final',elapsedMs:job.rows[1].elapsedMs,
      firstExpiredPhase:null,code:'ISOLATION_REQUIRED'});
    assert.ok(Number.isInteger(job.rows[1].elapsedMs) && job.rows[1].elapsedMs>0);
  }
  assert.ok(markitdown.some(job=>job.jobId===summary.parse.failedRoutes[0].attempt.jobId));
  assert.equal(summary.parse.failedRoutes[1].attempt.jobId,null);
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
  assert.equal(snapshot.existingCases.length,25);
  assert.equal(snapshot.existingReleases.length,7);
  assert.equal(snapshot.existingReleases.reduce((sum,r)=>sum+r.fileCount,0),145190);
  assert.deepEqual(snapshot.flatEvidenceFiles,net('network-result.json').flatEvidenceFiles);
  const files=['authorization.json',...readdirSync(join(base,'state'),{recursive:true})
    .map(n=>('state/'+n).replaceAll('\\','/')).filter(n=>statSync(join(base,n)).isFile()).sort()];
  assert.equal(files.length,256);
  assert.deepEqual(Object.keys(summary.evidence),files);
  for(const name of files)assert.equal(summary.evidence[name],sha(name),name);
});
