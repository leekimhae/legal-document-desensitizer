import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {readCentralDirectory,readEntry} from '../../../tools/portable/zip-read.mjs';
const dir=fileURLToPath(new URL('.',import.meta.url));
const raw=path=>readFileSync(join(dir,path));
const json=path=>JSON.parse(raw(path));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const handoff=json('system-dependency-inventory-handoff-v1.json');
test('static inventory ZIP contains only four frozen user files with independent CRC and bytes',()=>{
 const zip=join(dir,handoff.zipPath),bytes=raw(handoff.zipPath);
 assert.equal(bytes.length,handoff.zipBytes);assert.equal(sha(bytes),handoff.zipSha256);
 assert.deepEqual(readCentralDirectory(zip).map(row=>row.name).sort(),['README.txt','collect.ps1','contract.json','run-inventory.cmd']);
 assert.equal(handoff.assets.length,4);
 for(const asset of handoff.assets){const entry=readEntry(zip,asset.path),source=raw('system-dependency-inventory-v1/'+asset.path);assert.equal(entry.crcAgrees,true);assert.equal(entry.sizeAgrees,true);assert.deepEqual(entry.data,source);assert.equal(source.length,asset.bytes);assert.equal(sha(source),asset.sha256);}
});
test('inventory is bound to the received failure and does not assert dependency resolution or acceptance',()=>{
 const prior=json(handoff.priorEvidence.path);assert.equal(sha(raw(handoff.priorEvidence.path)),handoff.priorEvidence.sha256);
 assert.equal(prior.runId,'9fe83d5405db411e9112342897d68264');assert.equal(prior.torchImportPassed,false);assert.equal(prior.dependencyRootCauseIdentified,false);
 assert.equal(handoff.fixedC10Sha256,'7871e7c40fb907c75ab8a26e8fd243d58c2664965b9a768adad348dc5b090f86');
 for(const key of ['targetInventoryRun','dllExecuted','torchExecuted','caseAccessed','modelInstalled','productModified','actualLoaderResolutionVerified','dependencyRootCauseIdentified','functionalAcceptance','cleanEnvironmentVerified','distributionAllowed','productionReady','wb09HandoffReady'])assert.equal(handoff[key],false,key);
});
test('fixture validation and independent read-only review bind this static collector version',()=>{
 for(const row of handoff.checks){assert.equal(row.exitCode,0);assert.equal(sha(raw('system-dependency-inventory-v1/tests/'+row.name)),row.sha256);}
 const review=json('system-dependency-inventory-v1/tests/independent-review.json');assert.deepEqual(review.blockingFindings,[]);assert.equal(review.collectorSha256,sha(raw('system-dependency-inventory-v1/collect.ps1')));assert.equal(review.contractSha256,sha(raw('system-dependency-inventory-v1/contract.json')));
 assert.equal(review.realTargetExecuted,false);assert.equal(review.dllOrTorchLoaded,false);assert.equal(review.oldFrozenAssetsChanged,false);
});
