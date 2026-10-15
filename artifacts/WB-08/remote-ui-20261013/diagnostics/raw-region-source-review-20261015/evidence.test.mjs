import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..'),read=p=>readFileSync(resolve(dir,p)),r=JSON.parse(read('semantic-review.json')),m=JSON.parse(read('archive-manifest.json')),sha=b=>createHash('sha256').update(b).digest('hex');
test('original zips and all preserved members retain bounded CRC-checked fingerprints',()=>{
 const pins=[['parsed-source.zip',63537,'ef9a04308f64ba9473bedf1eb98d7d840b4602f074a1d629c76942ead894d1a7',32],['resolve.zip',2847,'d2fe5ba6481d64f879263796fd6410eb63bbca165b1104b3780928d8d4659f5d',5]];
 for(const [p,n,h,count]of pins){const bytes=read(p),a=m.assets.find(x=>x.path===p);assert.equal(bytes.length,n);assert.equal(sha(bytes),h);assert.equal(a.memberCount,count);assert.equal(a.sourceAndCopyByteEqual,true);assert.equal(a.crcAllRead,true);for(const item of a.members)if(!item.directory){assert.equal(read(item.path).length,item.bytes);assert.equal(sha(read(item.path)),item.sha256);}}
});
test('four real material texts and two OCR page hashes close received resolution and route snapshots',()=>{
 assert.equal(r.allReceivedTextHashesMatchResolve,true);assert.equal(r.receivedPageHashesMatchOcr,true);assert.deepEqual(r.bindings.map(b=>b.textLength),[105,153,134,58]);assert.deepEqual(r.bindings.map(b=>b.engine),['mineru','markitdown','markitdown','markitdown']);assert.equal(r.totalTextLength,450);assert.equal(r.pages.length,2);assert.equal(r.pages.reduce((s,p)=>s+p.blocks,0),12);for(const p of r.pages)assert.deepEqual([p.width,p.height],[481,640]);assert.equal(r.resolution.objectReferenceVerified,true);assert.equal(r.resolution.sequence,1);
});
test('valid received snapshots do not become a root-anchored current head imported-original or repaired product claim',()=>{
 for(const k of ['storageFormatAnchorReceived','genesisVerified','targetCurrentHeadVerified','targetHasNoLaterRecordsVerified','targetImportedOriginalBytesVerified','targetRuntimeReplayed','targetObservedInternalRefusalBranchVerified','productFixApplied','targetRetestPassed','functionalAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09Ready'])assert.equal(r[k],false);
 const l=JSON.parse(read('../../observed-run.json'));assert.equal(l.rawRegionSourceReview.allReceivedTextHashesMatchResolve,true);assert.equal(l.rawRegionSourceReview.targetCurrentHeadVerified,false);for(const v of Object.values(l.gates))assert.equal(v,false);
});
test('next guide asks only for missing root anchor without replacing or repeating received evidence',()=>{
 const g=read('next-step.md').toString();for(const t of ['只发storage-format.v2.json','两份ZIP不用重复','缺锚点不等于','不创建替代文件','未实现或部署修复'])assert.ok(g.includes(t));const d=readFileSync(resolve(root,'docs/verification/WB-08-验收.md'),'utf8');assert.ok(d.includes('新案02与resolve实收：四正文及两页图相符，根锚点仍缺'));
});
