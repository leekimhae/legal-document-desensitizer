import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile,readFile,rename,rm,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {publicationV2Fixture} from './fixtures/publication-v2-fixture.mjs';
const api=()=>import('../../desktop/electron/release/private-publication-candidate.ts');
async function fixture(t){
 const f=await publicationV2Fixture(t),jobId=randomUUID(),path=join(f.context.caseRoot,'05_发布暂存','publication-candidates',jobId);
 await mkdir(path,{recursive:true});const candidate={path,identity:(await f.broker.inspect(path)).identity};
 return {...f,jobId,candidate};
}
test('WB05 private output identities are Main-created before worker write and cleanup accepts partial bytes',async t=>{
 const {createPrivatePublicationCandidate,cleanupPrivatePublicationCandidate}=await api(),f=await fixture(t);
 const owned=await createPrivatePublicationCandidate(f.broker,f.context.storage,f.jobId,f.candidate,f.input);
 assert.equal(owned.candidate.files.length,4);
 for(const item of owned.candidate.files)assert.equal((await f.broker.inspect(join(f.candidate.path,item.name))).identity,item.identity);
 await writeFile(join(f.candidate.path,'案件材料索引.md'),'interrupted partial bytes');
 await cleanupPrivatePublicationCandidate(f.broker,f.context.storage,owned.ownership);
 await assert.rejects(readFile(join(f.candidate.path,'案件材料索引.md')),{code:'ENOENT'});
 await cleanupPrivatePublicationCandidate(f.broker,f.context.storage,owned.ownership);
 assert.equal((await f.broker.heldStats()).leases,0);
});
test('WB05 private cleanup validates all names and identities before deleting any material',async t=>{
 const {createPrivatePublicationCandidate,cleanupPrivatePublicationCandidate}=await api(),f=await fixture(t);
 const owned=await createPrivatePublicationCandidate(f.broker,f.context.storage,f.jobId,f.candidate,f.input);
 const extra=join(f.candidate.path,'unknown');await writeFile(extra,'preserve');
 await assert.rejects(cleanupPrivatePublicationCandidate(f.broker,f.context.storage,owned.ownership));
 assert.equal((await readdir(f.candidate.path)).includes('safety-report.json'),true);assert.equal(await readFile(extra,'utf8'),'preserve');await rm(extra);
 const material=join(f.candidate.path,'safety-report.json');await rename(material,material+'.original');await writeFile(material,'foreign');
 await rm(material+'.original');
 await assert.rejects(cleanupPrivatePublicationCandidate(f.broker,f.context.storage,owned.ownership));
 assert.equal(await readFile(material,'utf8'),'foreign');assert.equal((await readdir(f.candidate.path)).includes('案件材料索引.md'),true);
});
test('WB05 ownership capability is bound to registered case, job and journal bytes',async t=>{
 const {createPrivatePublicationCandidate,cleanupPrivatePublicationCandidate}=await api(),f=await fixture(t);
 const owned=await createPrivatePublicationCandidate(f.broker,f.context.storage,f.jobId,f.candidate,f.input);
 await assert.rejects(cleanupPrivatePublicationCandidate(f.broker,f.context.storage,{...owned.ownership,jobId:randomUUID()}));
 await assert.rejects(cleanupPrivatePublicationCandidate(f.broker,f.context.storage,{...owned.ownership,sha256:'0'.repeat(64)}));
 assert.equal((await readdir(f.candidate.path)).includes('safety-report.json'),true);
});
