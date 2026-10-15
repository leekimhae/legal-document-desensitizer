import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..'),read=p=>readFileSync(resolve(dir,p),'utf8'),r=JSON.parse(read('receipt.json'));
const {actionResource}=await import(pathToFileURL(resolve(root,'desktop/shared/activation-contract.ts')).href);
test('both resolution writers address the same actual v2 resource',()=>{assert.equal(actionResource('resolve.run'),'resolve');assert.equal(actionResource('resolve.decide'),'resolve');assert.equal(r.resolveResourceKey,'resolve');});
test('verified source uses v2 head bytes and generation container rather than the legacy receipt slot',()=>{
 const c=readFileSync(resolve(root,'desktop/electron/case/commit-store.ts'),'utf8'),g=readFileSync(resolve(root,'desktop/electron/case/generation-store.ts'),'utf8');
 assert.ok(c.includes('binding.store.readForScope(action)'));assert.ok(g.includes("join(statePath(this.root), resource, 'objects', current.object.generationId, 'container.json')"));assert.ok(g.includes("'successors', `next-${headDigest}.json`"));assert.ok(r.currentGenerationSelectedBy.includes('successor chain'));assert.equal(r.chooseByTimestampOrUuidName,false);
});
test('old path mistake is preserved and superseded without declaring a missing target receipt or restarting repair',()=>{
 const old=read('../region-source-refusal-ui-20261015/next-step.md');assert.ok(old.includes('resolve\\receipt.commit.json'));assert.equal(r.previousGuidanceWasLegacyOnly,true);assert.equal(r.previousGuidanceSuperseded,true);assert.equal(r.targetResolveRecordMissingConfirmed,false);assert.equal(r.targetV2DirectoryVerified,false);assert.equal(r.productRepairRemainsPaused,true);for(const k of ['functionalAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09Ready'])assert.equal(r[k],false);
});
test('new collection guide retains full resolve lineage and anchor without unrelated mapping data',()=>{
 const g=read('next-step.md');for(const t of ['resolve整个文件夹','objects和successors','storage-format.v2.json','不要按修改时间','不发送mapping','若state-v2'])assert.ok(g.includes(t));const d=readFileSync(resolve(root,'docs/verification/WB-08-验收.md'),'utf8');assert.ok(d.includes('取证路径更正：新版resolve回执位于state-v2代际对象'));
});
