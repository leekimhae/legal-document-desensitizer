import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {activatedPublicationV2Fixture} from './fixtures/activated-publication-v2-fixture.mjs';
import {sha} from './fixtures/publication-v2-fixture.mjs';
import {releaseErrorCodeSchema,releaseFailure,releaseResponseSchema} from '../../desktop/shared/release-contract.ts';
const api=()=>import('../../desktop/electron/release/protected-release-access.ts');
async function fixture(t){const f=await activatedPublicationV2Fixture(t),module=await api();
 const binding=await module.issueProtectedReleaseAccess(f.context,60000,new AbortController().signal);
 const input={workspaceId:f.context.workspaceId,...binding};f.addCleanup(()=>module.releaseProtectedReleaseAccess(input));return {...f,module,input};}
test('WB05 a protected grant pins actual publication bytes until explicit release',async t=>{
 const f=await fixture(t),path=join(f.versionPath,f.documentPath),before=await readFile(path);
 await assert.rejects(writeFile(path,'changed'));
 const read=await f.module.withProtectedReleaseAccess(f.input,new AbortController().signal,
  scope=>scope.publication.read(scope.head.leaseId,f.documentPath));assert.deepEqual(read,before);
 await f.module.releaseProtectedReleaseAccess(f.input);await writeFile(path,before);
 await assert.rejects(f.module.withProtectedReleaseAccess(f.input,new AbortController().signal,()=>assert.fail('released session read')), {code:'PATH_REVOKED'});
});
test('WB05 identical release and manifest with a newer activation invalidate the protected grant',async t=>{
 const f=await fixture(t),head=await f.publication.resolveHead();
 await f.publication.rollback(head.leaseId,f.head.headDigest,{operationId:randomUUID(),tokenDigest:sha('rollback'),requestDigest:sha('rollback')});
 await assert.rejects(f.module.withProtectedReleaseAccess(f.input,new AbortController().signal,()=>assert.fail('old head read')),{code:'PUBLICATION_CHANGED'});
});
test('WB05 late extra names are preserved and never admitted into a controlled read',async t=>{
 const f=await fixture(t),path=join(f.versionPath,'extra.txt');await writeFile(path,'keep');
 await assert.rejects(f.module.withProtectedReleaseAccess(f.input,new AbortController().signal,()=>assert.fail('extra name admitted')),{code:'PUBLICATION_CHANGED'});
 assert.equal(await readFile(path,'utf8'),'keep');
});
test('WB05 protected access rejects another owner and carries the explicit publication changed refusal',async t=>{
 const f=await fixture(t);
 await assert.rejects(f.module.withProtectedReleaseAccess({...f.input,workspaceId:randomUUID()},new AbortController().signal,()=>assert.fail('other owner read')),{code:'PATH_DENIED'});
 assert.equal(releaseErrorCodeSchema.safeParse('PUBLICATION_CHANGED').success,true);
 assert.equal(releaseResponseSchema.safeParse(releaseFailure(randomUUID(),'PUBLICATION_CHANGED')).success,true);
});
