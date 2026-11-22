import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {win32} from 'node:path';
import test from 'node:test';
import {readReviewCapture} from '../../artifacts/WB-08/r4-round18-20261122-18/driver.mjs';
import {reviewCaptureLeaf,reviewCaptureStages,transition} from '../../artifacts/WB-08/r4-round18-20261122-18/checks.mjs';
import {verifySnapshotTextRun} from '../../artifacts/WB-08/r4-round18-20261122-18/auditors/snapshot-render-verifier.mjs';

const archive=new URL('../../artifacts/WB-08/r4-round18-20261122-17/',import.meta.url);
const packageRoot=new URL('../../artifacts/WB-08/r4-round18-20261122-18/',import.meta.url);
const bytes=name=>readFileSync(new URL(name,archive));
const manifest=JSON.parse(bytes('manifest.json'));
const {run,guestRoot,outputRoot}=manifest;
const evidence=JSON.parse(bytes('execution-verification.json')).evidence;
const hash=data=>createHash('sha256').update(data).digest('hex');
const file='review-capture-20261122T1304327010324Z.json';
const sources=Object.fromEntries([file,'step02-settled-originals.json','step01-materials.json','response-30.json'].map(name=>{
 const archived='state/main/'+name, data=bytes(archived);
 assert.equal(hash(data),evidence[archived]);
 return [name,data];
}));
const {report}=JSON.parse(sources['response-30.json']);
const input={report,workspaceId:report.workspaceId,settledBytes:sources['step02-settled-originals.json'],proofBytes:sources['step01-materials.json']};
const archivedScope={run,guestRoot,outputRoot};

test('the new driver and auditor replay the R4-17 scan receipt and independently bind all six sources',()=>{
 assert.equal(transition('scan',report),'advance');
 const fetched=[],saved=[];
 const {audit}=readReviewCapture({...input,stage:'scan',
  fetchCapture:name=>{fetched.push(name);return sources[name];},
  saveCapture:(name,data)=>saved.push([name,data]),
 },archivedScope);
 assert.deepEqual(fetched,[file]);
 assert.deepEqual(saved,[['scan.json',sources[file]]]);
 assert.deepEqual([audit.run,audit.workspaceId,audit.resources.policy.sequence,audit.resources.scan.sequence,audit.resources.resolve.kind,audit.ledgerRows],
  [run,report.workspaceId,2,1,'none',6]);
 assert.equal(audit.currentScanProof.status,'CURRENT_SCAN_VALID');
 assert.equal(audit.currentScanProof.scanContainerSha256,'6e8c19d6e1c5d5cf24cb2c2743eca31ebf2b5734098f1f6e39a53e11ec0ff109');
 assert.equal(audit.sourceBindings.length,6);
 assert.equal(audit.routeBindings.filter(row=>row.textSource==='ocr-page-blocks').length,1);
 assert.equal(audit.currentScanProof.evidenceRefs.scan.sha256,evidence['state/main/'+file]);
});

test('all capture consumers accept the real producer basename and reject path or receipt drift before fetching bytes',()=>{
 const stages=['scan','capture-initial','capture-split','snapshot'];
 assert.deepEqual(reviewCaptureStages,stages);
 for(const stage of stages){
  assert.equal(transition(stage,report),'advance');
  assert.equal(reviewCaptureLeaf(stage,report,guestRoot,report.workspaceId),file);
  const verify=changed=>readReviewCapture({...input,stage,report:changed,fetchCapture:()=>assert.fail('attempted unbound fetch'),
   saveCapture:()=>assert.fail('saved unbound capture')},archivedScope);
  for(const path of [
   win32.join(guestRoot,'review-capture-202611221304327010324Z.json'),
   win32.join(guestRoot,'review-capture-20261122T130432701032Z.json'),
   win32.join(guestRoot,file+'\n'),
   win32.join(guestRoot,'subdir',file),
   win32.join(win32.dirname(guestRoot),file),
   guestRoot+'\\..\\'+win32.basename(guestRoot)+'\\'+file,
   win32.join(guestRoot,file+':stream'),
  ])assert.throws(()=>verify({...report,path}),/R18_REVIEW_CAPTURE_PATH/u);
  assert.throws(()=>verify({...report,workspaceId:'42f866fc-2bf9-43bb-9933-2a728d7e84fb'}),/R18_REVIEW_CAPTURE_WORKSPACE/u);
  assert.throws(()=>verify({...report,complete:false}));
 }
});

test('the live R4-18 scope cannot accept historical evidence implicitly or a tampered source',()=>{
 const request={...input,stage:'scan',fetchCapture:()=>assert.fail('unexpected fetch'),saveCapture:()=>{}};
 assert.throws(()=>readReviewCapture(request),/R18_REVIEW_CAPTURE_PATH/u);
 const raw=JSON.parse(sources[file]);
 raw.sources[0].sha256='0'.repeat(64);
 assert.throws(()=>readReviewCapture({...request,fetchCapture:()=>Buffer.from(JSON.stringify(raw))},archivedScope),/SOURCE_BYTE_BINDING_INVALID/u);
 assert.throws(()=>readReviewCapture({...request,fetchCapture:()=>sources[file]},
  {...archivedScope,outputRoot:win32.join(outputRoot,'another-case')}),/PATH_BINDING_INVALID/u);
 const captureScript=readFileSync(new URL('payload/runner/capture-review.ps1',packageRoot),'utf8');
 assert.match(captureScript,/review-capture-.*yyyyMMddTHHmmssfffffffZ/u);
});

test('the final B03 verifier accepts the product’s actual split UIA review counter and refuses changed counts',()=>{
 const snapshot=JSON.parse(bytes('../step03-chain-20261116/check-01/chain-final-capture.json'));
 const stats={rowCount:4,recordCount:0,undecidedCount:4};
 const observed=verifySnapshotTextRun(snapshot.ui.rows,stats);
 assert.deepEqual([observed.mentions,observed.records,observed.undecided],[4,0,4]);
 assert.throws(()=>verifySnapshotTextRun(snapshot.ui.rows,{...stats,undecidedCount:3}),/SNAPSHOT_COUNTS_DIFFER/u);
});
