import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile,mkdir} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import {join} from 'node:path';
import {commitReplace,readCommitted,withCaseLock} from '../../desktop/electron/case/commit-store.ts';
import {caseScanReceiptSchema,sensitiveResolutionReceiptSchema} from '../../desktop/shared/sensitive-contract.ts';
import {regionSourceMatchesScan} from '../../desktop/shared/final-region-contract.ts';
import {signatureCalculationSchema,runSignatureCalculation} from '../../desktop/electron/release/release-sign-engine-session.ts';
import {signatureRecordV2Schema} from '../../desktop/shared/signature-v2-contract.ts';
import {decisionTrailDigest} from '../../desktop/shared/decision-contract.ts';
import {reviewContextDigest} from '../../desktop/shared/review-context.ts';
import {defaultPolicy,digestOf,makeCase,makeController,send,root,grantRecoveryRoot,prepareSid,resolveRunRequest} from './fixtures/case-engine-chain.mjs';

const path='tests/product/fixtures/wave3-legacy-v4.json', bytes=await readFile(path), f=JSON.parse(bytes);
const sha=b=>createHash('sha256').update(b).digest('hex');
assert.equal(sha(bytes),'9868baaead51c4c7328eecb7586769a99f64d8b3494a224c39155e2af546b3bd');

test('real Main reopens and continues baseline v4; version mismatch and unknown are not fresh evidence', {timeout:600000}, async()=>{
 const info=await makeCase('合成旧版兼容案',{storageVersion:2,text:f.document.text,materialId:f.document.documentId});
 const recovery=join(info.base,'recovery');await mkdir(recovery);
 grantRecoveryRoot(recovery,prepareSid(randomUUID(),root,recovery));
 const storage=await info.store.storageContext(info.workspaceId);
 async function seed(action,payload){
  const resultPayload=action==='scan.run'?{...payload,policyDigest:digestOf(defaultPolicy())}:payload;
  const result=await withCaseLock(info.caseRoot,broker=>commitReplace(broker,{caseRoot:info.caseRoot,workspaceId:info.workspaceId,
   action,token:randomUUID(),requestId:randomUUID(),requestDigest:digestOf(resultPayload),inputDigest:digestOf(payload),
   stableDigest:digestOf(resultPayload),resultPayload,payload}),storage);
  assert.equal(result.kind,'committed');
 }
 await seed('scan.run',f.scan);await seed('resolve.run',f.resolution);
 let controller=await makeController(info);
 const call=async(action,fields={})=>{
  const response=await send(controller,{protocolVersion:1,requestId:randomUUID(),workspaceId:info.workspaceId,action,...fields});
  assert.equal(response.ok,true,JSON.stringify(response.error));return response.result;
 };
 assert.deepEqual((await call('scan.receipt')).receipt,f.scan);
 let snapshot=await call('review.snapshot');
 assert.deepEqual(snapshot.listing.rows,f.listing.rows);
 assert.equal(snapshot.listing.resolutionVersion,f.listing.resolutionVersion);
 await call('review.decide',{clientToken:randomUUID(),rowId:snapshot.listing.rows[0].rowId,kind:'confirm',actor:'合成律师',
  expectedDecisionDigest:decisionTrailDigest(snapshot.decision),reviewContextDigest:await reviewContextDigest(snapshot.listing)});
 controller=await makeController(info); // reopen through a new session/controller
 snapshot=await call('review.snapshot');assert.equal(snapshot.decision.entries[0].state,'confirm');
 assert.deepEqual(await call('resolve.receipt'),f.resolution);
 assert.deepEqual((await call('scan.receipt')).receipt,f.scan);
 assert.equal(regionSourceMatchesScan(f.policy,f.scan,{...f.resolution,ruleSetVersion:'sensitive-rules-v5'}),false);
 assert.equal(caseScanReceiptSchema.safeParse({...f.scan,ruleSetVersion:'sensitive-rules-v99'}).success,false);
 assert.equal(sensitiveResolutionReceiptSchema.safeParse({...f.resolution,ruleSetVersion:'sensitive-rules-v99'}).success,false);
 await seed('scan.run',{...f.scan,ruleSetVersion:'sensitive-rules-v5'});
 const mismatch=await send(controller,{protocolVersion:1,requestId:randomUUID(),workspaceId:info.workspaceId,action:'review.snapshot'});
 assert.equal(mismatch.error?.code,'SENSITIVE_RESCAN_REVIEW_HISTORY');
 await seed('scan.run',f.scan);
 await withCaseLock(info.caseRoot,async broker=>{
  assert.deepEqual((await readCommitted(broker,info.caseRoot,'resolve.run')).container.payload,f.resolution);
 },storage);
 assert.deepEqual(await readFile(path),bytes);
});

test('an ungrouped v4 scan continues through real Main resolve without running v5 over old evidence', {timeout:600000},async()=>{
 const info=await makeCase('合成旧扫描续分组',{storageVersion:2,text:f.document.text,materialId:f.document.documentId});
 const recovery=join(info.base,'recovery');await mkdir(recovery);
 grantRecoveryRoot(recovery,prepareSid(randomUUID(),root,recovery));
 const storage=await info.store.storageContext(info.workspaceId),resultPayload={...f.scan,policyDigest:digestOf(defaultPolicy())};
 const seeded=await withCaseLock(info.caseRoot,broker=>commitReplace(broker,{caseRoot:info.caseRoot,workspaceId:info.workspaceId,
  action:'scan.run',token:randomUUID(),requestId:randomUUID(),requestDigest:digestOf(resultPayload),inputDigest:digestOf(f.scan),
  stableDigest:digestOf(resultPayload),resultPayload,payload:f.scan}),storage);
 assert.equal(seeded.kind,'committed');
 const controller=await makeController(info),response=await send(controller,resolveRunRequest(info,digestOf(f.scan)));
 assert.equal(response.ok,true,JSON.stringify(response.error));
 assert.deepEqual(response.result,f.resolution);
 assert.deepEqual(await readFile(path),bytes);
});

test('baseline v1/v2 signed records verify unchanged; native worker signs v4 only from Main-bound version', {timeout:600000},async()=>{
 for(const suffix of ['V1','V2']){
  const record=f['signature'+suffix];
  assert.equal(signatureCalculationSchema.safeParse({record,line:JSON.stringify(record)+'\n'}).success,true);
  if(suffix==='V2')assert.equal(signatureRecordV2Schema.safeParse(record).success,true);
  const params={...f['params'+suffix],recognitionVersion:'sensitive-rules-v4'};
  const info=await makeCase('合成旧签署核验');const recoveryRoot=join(info.base,'recovery');await mkdir(recoveryRoot);
  const actual=await runSignatureCalculation({installRoot:root,recoveryRoot},params.publicationBinding?.workspaceId??info.workspaceId,params,new AbortController().signal);
  assert.deepEqual(actual.record,record);
  const changed={...record,ruleSetVersion:'sensitive-rules-v99'};
  assert.equal(signatureCalculationSchema.safeParse({record:changed,line:JSON.stringify(changed)+'\n'}).success,false);
 }
 assert.deepEqual(await readFile(path),bytes);
});
