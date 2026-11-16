import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {auditSpecialStep03} from '../../tools/wb08/step03-special/audit.mjs';
let api={};try{api=await import('../../tools/wb08/step03-special/snapshot-render-verifier.mjs');}catch(error){if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;}
const base=path.resolve('artifacts/WB-08/step03-chain-20261116/check-01'),bytes=fs.readFileSync(path.join(base,'chain-final-capture.json')),capture=JSON.parse(bytes);
test('the actual final UIA split Text sequence yields exactly 4 discoveries, 0 decisions and 4 undecided rows',()=>{
 assert.equal(typeof api.verifySnapshotTextRun,'function');const result=api.verifySnapshotTextRun(capture.ui.rows,{mentionCount:4,decisionCount:0});assert.equal(result.mentions,4);assert.equal(result.records,0);assert.equal(result.undecided,4);assert.ok(result.textRows>=7);
});
test('a fragmented or unrelated tree cannot supply numbers outside the review-title Text run',()=>{
 assert.equal(typeof api.verifySnapshotTextRun,'function');
 for(const mutate of [rows=>rows.filter(r=>r.id!=='review-title'),rows=>rows.map(r=>r.id==='review-title'?{...r,name:'其他标题'}:r),rows=>{const copy=structuredClone(rows),at=copy.findIndex(r=>r.id==='review-title');copy.splice(at+2,0,{type:'Button',name:'unrelated'});return copy;},rows=>{const copy=structuredClone(rows),at=copy.findIndex(r=>r.id==='review-title');copy[at+2].name='5';return copy;}])assert.throws(()=>api.verifySnapshotTextRun(mutate(capture.ui.rows),{mentionCount:4,decisionCount:0}),/SNAPSHOT/);
});
test('the same actual captured bytes retain every lifecycle gate and only replace the failed sentence assertion',()=>{
 assert.equal(typeof api.auditSpecialSnapshotRender,'function');const settings=JSON.parse(fs.readFileSync('.task-work/step03-chain-20261116-01-fixed02/call-table.json')).specialProof.inputFiles;
 const input={configBytes:fs.readFileSync(settings.config),productBoundBytes:fs.readFileSync(settings.productBound),launchIntentBytes:fs.readFileSync(settings.launchIntent),proofBytes:fs.readFileSync(settings.proof),parseBytes:fs.readFileSync(settings.parse),sealBytes:fs.readFileSync(settings.seal),captureBytes:bytes,settledBytes:fs.readFileSync(settings.settled)};
 assert.throws(()=>auditSpecialStep03({...input,phase:'complete'}),/SPECIAL_SNAPSHOT_SUCCESS_UI_REQUIRED/u);
 const result=api.auditSpecialSnapshotRender(input);assert.equal(result.step3Pass,true);assert.equal(result.ledgerRows,4);assert.equal(result.product.mainPid,6100);assert.equal(result.completion.documents,1);assert.equal(result.completion.mentions,4);assert.equal(result.completion.entityCount,4);assert.equal(result.completion.conflictCount,0);assert.equal(result.completion.records,0);assert.equal(result.completion.undecided,4);assert.equal(result.releaseAllowed,false);assert.equal(result.releaseValidity,'NOT_VERIFIED');
 for(const mutate of [c=>c.ui.errors.push('unexpected transport error'),c=>c.live.uiPid++,c=>c.ui.workspaceId='00000000-0000-4000-8000-000000000099']){const changed=structuredClone(capture);mutate(changed);assert.throws(()=>api.auditSpecialSnapshotRender({...input,captureBytes:Buffer.from(JSON.stringify(changed))}),/SPECIAL|BINDING/u);}
});
