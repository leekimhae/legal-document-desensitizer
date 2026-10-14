import assert from 'node:assert/strict';import test from 'node:test';
import {readFileSync} from 'node:fs';import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..'),read=p=>readFileSync(resolve(dir,p));
const receipt=JSON.parse(read('receipt.json'));
test('both supplied originals retain exact fingerprints and full dimensions',()=>{
 const pins=[['item-edit.png',514333,'48ccd414e10a61e989c32f6463d98c32a019c7dd1d0e0c15d6442d32d1a91a63',2361,1292],['item-restored-confirm.png',448323,'7341d0ba47992b1c1bc193a4fe572bbcb603e1f8b31a32ce7b081208b049b125',2345,1276]];
 for(const [name,bytes,hash,width,height] of pins){const raw=read(name);assert.equal(raw.length,bytes);assert.equal(createHash('sha256').update(raw).digest('hex'),hash);assert.equal(raw.readUInt32BE(16),width);assert.equal(raw.readUInt32BE(20),height);assert.equal(receipt.images.find(a=>a.path===name).sourceAndCopyByteEqual,true);}
});
test('edit and restored confirm images stay distinct from the earlier input refusal',()=>{
 assert.deepEqual(receipt.images.map(a=>a.decisionState),['edit','confirm']);assert.equal(receipt.images[0].tokenInput,'【企业99】');assert.equal(receipt.images[1].tokenInput,null);
 const ledger=JSON.parse(read('../../observed-run.json'));assert.deepEqual(ledger.firstItemEditRestoreUiObservation.suppliedStates,['edit','confirm']);assert.equal(ledger.editTokenFormatRefusalObservation.errorCode,'INVALID_REQUEST');assert.equal(ledger.editTokenFormatRefusalObservation.editAcceptedUi,false);
});
test('a form token and paired UI states do not prove raw sequence preview batch history or full acceptance',()=>{
 for(const flag of ['workspaceIdentityInTheseImagesVerified','rawWriteSequenceVerified','rawDecisionJournalVerified','recordActorVerified','actualEditedTokenVerified','editPreviewVerified','otherItemDecisionVerified','batchPlanVerified','batchApplicationVerified','batchHistoryNotExecutedVerified','upperReviewErrorClearedVerified','globalCleanupVerified','functionalAcceptance','cleanEnvironmentVerified','offlineAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09Ready'])assert.equal(receipt[flag],false);
 const ledger=JSON.parse(read('../../observed-run.json'));for(const flag of Object.values(ledger.gates))assert.equal(flag,false);
});
test('the next batch scope is valid and plan inspection stops before applying any predicted counts',async()=>{
 const c=await import(pathToFileURL(resolve(root,'desktop/shared/batch-contract.ts')).href);assert.equal(c.sensitiveBatchRequestSchema.safeParse({kind:'replace',method:'confirm',axis:'category',values:['organization'],token:null}).success,true);
 const guide=read('next-step.md').toString();for(const t of ['批量复核','organization','查看批量影响计划','一次','不点击“确认并写入批量决定”','数量和token以实际回显为准'])assert.ok(guide.includes(t));
 const docs=readFileSync(resolve(root,'docs/verification/WB-08-验收.md'),'utf8');assert.ok(docs.includes('指定代称edit与恢复confirm两图实收')&&docs.includes('批量计划仅查看，尚未实收或应用'));
});
