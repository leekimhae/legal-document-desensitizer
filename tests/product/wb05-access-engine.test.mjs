import test from 'node:test';
import assert from 'node:assert/strict';
import {access} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {activatedPublicationV2Fixture} from './fixtures/activated-publication-v2-fixture.mjs';
import {issueReleaseAccessBinding,readReleaseBoundary,runReleaseAccessMaterialJob} from '../../desktop/electron/release/release-access-engine-session.ts';
import {releaseProtectedReleaseAccess} from '../../desktop/electron/release/protected-release-access.ts';
async function fixture(t){const f=await activatedPublicationV2Fixture(t),signal=new AbortController().signal;
 const deps={store:f.store,installRoot:resolve('.'),recoveryRoot:join(f.root,'recovery')};
 const issued=await issueReleaseAccessBinding(deps,f.context.workspaceId,signal,180000);
 const binding={...issued,workspaceId:f.context.workspaceId};f.addCleanup(()=>releaseProtectedReleaseAccess(binding));
 return {...f,deps,binding,signal};}
test('WB05 v2 controlled boundary is virtual and its instructions require mediated reads',async t=>{
 const f=await fixture(t);assert.ok(f.binding.privateSessionId);
 const pointer=await readReleaseBoundary(f.deps,{...f.binding,path:'current.json'},f.signal);
 assert.deepEqual(JSON.parse(pointer),{schemaVersion:1,releaseId:f.releaseId,manifestSha256:f.manifestSha256});
 await assert.rejects(access(join(f.context.publishRoot,'current.json')));
 const instructions=(await readReleaseBoundary(f.deps,{...f.binding,path:'AGENTS.md'},f.signal)).toString();
 assert.match(instructions,/access\.read/u);assert.match(instructions,/PUBLICATION_CHANGED/u);
 await assert.rejects(runReleaseAccessMaterialJob(f.deps,{...f.binding,path:'../04_审计与恢复/private.json'},f.signal),{code:'PATH_DENIED'});
 await releaseProtectedReleaseAccess(f.binding);
 await assert.rejects(readReleaseBoundary(f.deps,{...f.binding,path:'current.json'},f.signal),{code:'PATH_REVOKED'});
});
test('WB05 v2 controlled material read uses the actual isolated worker and releases its ACL',async t=>{
 const f=await fixture(t);
 const result=await runReleaseAccessMaterialJob(f.deps,{...f.binding,path:`versions/${f.releaseId}/${f.documentPath}`},f.signal);
 const entry=f.manifest.entries.find(row=>row.path===f.documentPath);
 assert.equal(result.material.path,f.documentPath);assert.equal(result.material.digest,entry.digest);assert.equal(result.material.byteSize,entry.byteSize);
 assert.ok(['markdown','first-paragraph','none'].includes(result.headingOrigin));
 await assert.rejects(access(join(f.context.caseRoot,'04_审计与恢复','.path-lease.json')));
});
