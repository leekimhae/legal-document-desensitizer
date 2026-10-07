import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {HISTORICAL_V1_PINS,parsePinnedV1Receipt,readFrozenV1Receipt,verifyPinnedV1ArtifactBytes,readPinnedV1Artifact} from '../../tools/wb05/historical-v1-evidence.mjs';
const path='artifacts/WB-04/cancel-matrix.json';
const original=()=>execFileSync('git',['show',`${HISTORICAL_V1_PINS.commit}:${path}`],{maxBuffer:16_000_000,windowsHide:true});

test('WB05 frozen v1 receipt is identified as historical rather than current product evidence',()=>{
 const {value,record}=readFrozenV1Receipt(path);assert.equal(value.status,'passed');assert.equal(record.currentSource,false);
 assert.equal(record.scope,'frozen-legacy-v1-evidence-only');assert.equal(record.commit,'d107490402575f937692a7cbe052f3b28731cdc1');
});
test('WB05 pinned historical receipt rejects even a valid JSON mutation',()=>{
 const changed=JSON.parse(original());changed.status='forged';
 assert.throws(()=>parsePinnedV1Receipt(path,Buffer.from(JSON.stringify(changed))),/frozen receipt digest/u);
});
test('WB05 history allowset refuses an unregistered old or current receipt',()=>{
 assert.throws(()=>parsePinnedV1Receipt('artifacts/WB-05/packaged-acceptance.json',original()),/unregistered historical receipt/u);
});
test('WB05 frozen accepted closeout remains synthetic and explicitly predates this task',()=>{
 const {value,record}=readFrozenV1Receipt('artifacts/WB-04b/task-closeout-20261006.json');
 assert.equal(value.taskCloseoutComplete,true);assert.equal(value.productionReady,false);assert.equal(value.wb05Started,false);
 assert.equal(record.currentSource,false);
});
test('WB05 original untracked child bytes must match a digest already bound by a pinned receipt',()=>{
 assert.deepEqual(verifyPinnedV1ArtifactBytes(original(),HISTORICAL_V1_PINS.receipts[path]),original());
 assert.throws(()=>verifyPinnedV1ArtifactBytes(Buffer.from('replacement'),HISTORICAL_V1_PINS.receipts[path]),/child digest mismatch/u);
 assert.throws(()=>verifyPinnedV1ArtifactBytes(original(),'b'.repeat(64)),/not bound by a frozen receipt/u);
});
test('WB05 historical child reader refuses traversal even with a valid pinned digest',()=>{
 assert.throws(()=>readPinnedV1Artifact('../outside.json',HISTORICAL_V1_PINS.receipts[path]),/unsafe historical child path/u);
});
