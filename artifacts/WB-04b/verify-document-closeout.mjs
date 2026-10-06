// Independent provenance verification; never rebinds or edits a measurement.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {documents,selectors,verifyRegistration,verifyTargetCarry} from './document-registration.mjs';
import {CATEGORY_NAMES} from '../../tools/regression/categories.mjs';
const base='artifacts/WB-04b/closing-20261006';
const sha=b=>createHash('sha256').update(b).digest('hex');
const normalized=b=>sha(Buffer.from(b.toString('utf8').replaceAll('\r\n','\n')));
const json=async p=>JSON.parse(await readFile(p));
const before=await json(join(base,'before.json'));
for(const r of Object.values(before.immutableSnapshots))assert.equal(sha(await readFile(r.snapshot)),r.sha256,'Original snapshot changed');
const originalPath=join(base,'before/artifacts/T09.1/full-regression-acceptance.json');
const old=await json(originalPath),current=await json('artifacts/T09.1/full-regression-acceptance.json');
const oldMut=await json(join(base,'before/artifacts/T09.1/full-regression-mutations.json'));
for(const r of [old,current]){assert.equal(r.status,'passed');assert.equal(r.mode,'full');assert.equal(r.productionReady,false);assert.equal(r.environment.stoppedEarly,false);assert.ok(r.checks.every(c=>c.ok));}
assert.deepEqual(old.carriedFromPrevious,[]);assert.deepEqual(old.measuredThisRun,CATEGORY_NAMES);
assert.deepEqual(current.measuredThisRun,selectors);assert.deepEqual(current.carriedFromPrevious,CATEGORY_NAMES);
assert.equal(current.environment.redo,true);assert.equal(current.environment.plannedFiles,2);assert.equal(current.environment.attemptedFiles,2);
verifyTargetCarry(old,current);
assert.equal(oldMut.status,'passed');assert.equal(oldMut.mutations.length,15);assert.equal(oldMut.restored,true);assert.deepEqual(oldMut.disagreements,[]);
const state=await json('artifacts/WB-04b/post-lock-formal-progress.json');
const frozen=await json(state.sourceManifest);const changedDocuments=[];
for(const[p,digest]of Object.entries(frozen.sha256)){
 const currentBytes=await readFile(p);
 if(documents.includes(p)){
  const oldBytes=await readFile(before.immutableSnapshots[p].snapshot);assert.equal(sha(oldBytes),digest);
  verifyRegistration(p,oldBytes.toString('utf8'),currentBytes.toString('utf8'));
  changedDocuments.push({path:p,beforeSha256:digest,afterSha256:sha(currentBytes),snapshot:before.immutableSnapshots[p].snapshot});
 }else assert.equal(sha(currentBytes),digest,`Frozen product/test/runner file changed: ${p}`);
}
assert.equal(Object.keys(frozen.sha256).length,843);assert.equal(changedDocuments.length,2);
for(const[p,digest]of Object.entries(old.sourceSha256)){
 if(documents.includes(p))assert.equal(normalized(await readFile(before.immutableSnapshots[p].snapshot)),digest);
 else assert.equal(normalized(await readFile(p)),digest,'Regression implementation changed');
}
for(const[p,digest]of Object.entries(current.sourceSha256))assert.equal(normalized(await readFile(p)),digest,'Current producer binding mismatch');
for(const[p,r]of Object.entries(before.immutableSnapshots)){
 if(p.startsWith('artifacts/')&&!['artifacts/T09.1/full-regression-acceptance.json','artifacts/T09.1/full-regression-mutations.json'].includes(p))assert.equal(sha(await readFile(p)),r.sha256,'Native measurement, original gate log or frozen manifest changed');
}
const archiveHash=createHash('sha256');for await(const b of createReadStream('releases/portable/legal-redactor-portable-full-0.1.0.zip'))archiveHash.update(b);
assert.equal(archiveHash.digest('hex'),state.archiveSha256);
assert.equal(sha(await readFile('artifacts/T09.1/full-regression-acceptance.json')),(await readFile(join(base,'replay-full-before-mutations.sha256'),'utf8')).trim(),'Mutation run did not restore current report');
const mutations=await json('artifacts/T09.1/full-regression-mutations.json');assert.equal(mutations.status,'passed');assert.equal(mutations.mutations.length,15);assert.equal(mutations.restored,true);assert.deepEqual(mutations.disagreements,[]);
for(const p of ['document-replay.exit.txt','document-replay-mutations.exit.txt'])assert.equal(Number((await readFile(join(base,p),'utf8')).trim()),0);
const result={task:'WB-04b',status:'passed',productionReady:false,scope:'local Windows synthetic acceptance plus exact documentation registration',verifiedAt:new Date().toISOString(),originalFresh:{report:originalPath,sha256:before.immutableSnapshots['artifacts/T09.1/full-regression-acceptance.json'].sha256,mode:'full',carriedFromPrevious:[],caseCount:3115,checks:20,mutations:15},documentationReplay:{producer:'tools/regression/run-full-regression.mjs',mode:current.mode,fresh:false,measuredThisRun:current.measuredThisRun,carriedFromPrevious:current.carriedFromPrevious,remeasuredFiles:2,automaticClosingContract:true,unselectedReadingsUnchanged:true,currentSourceBindingsVerified:true,mutations:15,restored:true},changedDocuments,otherFrozenFilesUnchanged:841,archiveSha256:state.archiveSha256,originalGateLogsAndNativeReportsUnchanged:true,noSourceWaiver:true};
await writeFile(join(base,'verification.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({status:result.status,originalFresh:3115,remeasuredFiles:2,otherFrozenFilesUnchanged:841,documentationRegistration:'exact',mutations:15}));
