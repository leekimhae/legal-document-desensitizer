import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..'),read=p=>readFileSync(resolve(dir,p)),r=JSON.parse(read('receipt.json')),proof=JSON.parse(read('local-proof.json'));
const sha=value=>createHash('sha256').update(value).digest('hex');
test('original source-refusal screenshot retains full fingerprint and refusal-only boundary',()=>{
 const b=read('region-source-refusal.png');assert.equal(b.length,608127);assert.equal(sha(b),'a0fe1732415c947b2e7e985010f594605c838a74600caf7d78aeaf235a4cbfbf');assert.equal(b.readUInt32BE(16),2055);assert.equal(b.readUInt32BE(20),1204);assert.equal(r.assets[0].sourceAndCopyByteEqual,true);assert.equal(r.ui.errorCode,'SENSITIVE_REGION_SOURCE_UNAVAILABLE');assert.equal(r.ui.coordinateSuggestionsShown,false);assert.equal(r.ocrPageImageLossConfirmed,false);
});
test('source-bound local mixed probe isolates the null branch without claiming native or target execution',()=>{
 for(const source of proof.sources)assert.equal(sha(readFileSync(resolve(root,source.path))),source.sha256);
 assert.deepEqual(proof.selections.map(s=>s.sourceSelected),[false,false,false,true]);assert.equal(proof.mixed.refusalCode,'SENSITIVE_REGION_SOURCE_UNAVAILABLE');assert.equal(proof.mixed.engineReached,false);assert.equal(proof.ocrOnly.engineReached,true);assert.equal(proof.engineCalls,1);assert.equal(proof.actualRouteOcrSourceMethodInvoked,true);assert.equal(proof.sourceExtractedHandlerFunctionEvaluated,true);assert.equal(proof.fullControllerDispatchVerified,false);assert.equal(proof.nativeHostStarted,false);assert.equal(proof.modelStarted,false);assert.equal(proof.targetRawBranchVerified,false);assert.ok(proof.substitutions.length>=6);
});
test('current failure does not overwrite manual success history or become a product fix or overall pass',()=>{
 for(const f of ['targetRawResolveVerified','targetRawRouteAndOcrBindingVerified','targetFirstRefusalDocumentVerified','targetEngineStartOrCleanupVerified','ocrEngineRerunFailureConfirmed','safeImageGenerationFailureConfirmed','productFixApplied','targetRetestPassed','globalCleanupVerified','functionalAcceptance','cleanEnvironmentVerified','offlineAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09Ready'])assert.equal(r[f],false);
 const l=JSON.parse(read('../../observed-run.json'));assert.equal(l.manualRevokeUiObservation.ruleRevokedUiVerified,true);assert.equal(l.regionSourceRefusalUiObservation.errorCode,r.ui.errorCode);for(const f of Object.values(l.gates))assert.equal(f,false);
});
test('target guide requests only current-case parsed artifacts and resolution receipt without repeated processing',()=>{
 const g=read('next-step.md').toString();for(const t of ['6c0b6283-3d31-4ec1-addc-cdc81b1176fc','02_解析中间产物','resolve\\receipt.commit.json','不用关闭工作台','不重跑OCR','不用发送03_实体与映射'])assert.ok(g.includes(t));
 const d=readFileSync(resolve(root,'docs/verification/WB-08-验收.md'),'utf8');assert.ok(d.includes('图片坐标建议拒绝SOURCE_UNAVAILABLE；混合来源阻塞已在局部源码probe复现'));
});
