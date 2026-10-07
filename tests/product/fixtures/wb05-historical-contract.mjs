import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFrozenV1File,readFrozenV1Receipt,readPinnedV1Artifact} from '../../../tools/wb05/historical-v1-evidence.mjs';
export {verifyCurrentV2Package} from '../../../tools/wb05/current-package-evidence.mjs';
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const frozen=path=>readFrozenV1File(path);
export const pinnedArtifact=(path,digest)=>readPinnedV1Artifact(path,digest);
export function historical(path){
 const {value,record}=readFrozenV1Receipt(path);assert.equal(record.currentSource,false);
 const closeout=readFrozenV1Receipt('artifacts/WB-04b/task-closeout-20261006.json').value;
 assert.equal(closeout.taskCloseoutComplete,true);assert.equal(closeout.productionReady,false);assert.equal(closeout.wb05Started,false);return value;
}
export function recordedHistoricalBindings(bindings){
 assert.ok(Object.keys(bindings).length>0);
 // Historical executable/runtime digests never substitute for current delivery.
 // The separate v2 witness rehashes the complete source and delivered payload.
 for(const [name,digest] of Object.entries(bindings)){assert.ok(name);assert.match(digest,/^[a-f0-9]{64}$/u);}
}
