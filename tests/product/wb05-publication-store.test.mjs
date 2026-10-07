import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {WorkspaceStore} from '../../desktop/electron/workspace/workspace-store.ts';
import {NativePathBroker} from '../../desktop/electron/paths/native-broker.ts';
import {buildPublicationManifest} from '../../desktop/electron/release/publication-manifest.ts';
const sha=b=>createHash('sha256').update(b).digest('hex');
const api=()=>import('../../desktop/electron/release/publication-generation-store.ts');
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'wb05-publication-store-')),internal=join(root,'internal'),parent=join(root,'publish');
 await mkdir(internal);await mkdir(parent);const workspace=new WorkspaceStore(internal,'0.1.0'),created=await workspace.createV2(parent,'合成发布');
 const context=await workspace.storageContext(created.workspaceId),broker=new NativePathBroker(),brokers=[broker];
 t.after(async()=>{await Promise.all(brokers.map(item=>item.close()));await rm(root,{recursive:true,force:true});});
 const source=join(context.caseRoot,'05_发布暂存',randomUUID());await mkdir(source);
 await writeFile(join(source,'safety-report.json'),'{}');await writeFile(join(source,'案件材料索引.md'),'abc');
 const entries=[{path:'safety-report.json',byteSize:2,digest:sha('{}')},{path:'案件材料索引.md',byteSize:3,digest:sha('abc')}];
 const manifest=buildPublicationManifest({workspaceId:created.workspaceId,epochId:context.publication.epochId,releaseId:randomUUID(),entries,
  provenance:{sourcePlanDigest:sha('plan'),indexDigest:sha('abc'),reportDigest:sha('{}')}});
 const {PublicationGenerationStore}=await api(),store=await PublicationGenerationStore.open(broker,context);
 return {root,context,broker,brokers,source,manifest,store};
}
test('WB05 publication snapshot and one-request commit use registered roots and exact manifest files',async t=>{
 const f=await fixture(t),head=await f.store.resolveHead();assert.equal(head.sequence,0);
 const commit=await f.store.commit(head.leaseId,{sourceRoot:f.source,manifest:f.manifest,operationId:randomUUID(),tokenDigest:sha('token'),requestDigest:sha('request')});
 assert.equal(commit.sequence,1);const snapshot=await f.store.resolveHead();
 assert.equal(snapshot.headDigest,commit.headDigest);assert.equal(snapshot.manifest.releaseId,f.manifest.releaseId);
 assert.equal((await f.store.read(snapshot.leaseId,'案件材料索引.md')).toString(),'abc');
 await assert.rejects(f.store.read(snapshot.leaseId,'mapping.json'));
 await assert.rejects(writeFile(join(f.context.publishRoot,'versions',f.manifest.releaseId,'案件材料索引.md'),'mutated'));
 assert.equal((await readdir(f.context.publishRoot)).includes('current.json'),false);
 await f.store.releaseHead(snapshot.leaseId);
});
test('WB05 publication refuses extra/missing material, malformed successor and changed anchor without fallback',async t=>{
 const f=await fixture(t),head=await f.store.resolveHead();
 await f.store.commit(head.leaseId,{sourceRoot:f.source,manifest:f.manifest,operationId:randomUUID(),tokenDigest:sha('t'),requestDigest:sha('r')});
 const dir=join(f.context.publishRoot,'versions',f.manifest.releaseId),extra=join(dir,'unexpected.md');await writeFile(extra,'extra');
 await assert.rejects(f.store.resolveHead(),{code:'OBJECT_INCOMPLETE'});await rm(extra);
 const records=await readdir(join(f.context.publishRoot,'activation-v2/successors')),path=join(f.context.publishRoot,'activation-v2/successors',records[0]),old=await readFile(path);
 await rename(path,path+'.held');await assert.rejects(f.store.resolveHead());await rename(path+'.held',path);
 await writeFile(path,'{}');await assert.rejects(f.store.resolveHead(),{code:'ACTIVATION_INVALID'});await writeFile(path,old);
 const format=join(f.context.publishRoot,'publication-format.v2.json'),formatBytes=await readFile(format);await writeFile(format,'{}');
 await assert.rejects(f.store.resolveHead(),{code:'FORMAT_UNSUPPORTED'});await writeFile(format,formatBytes);
 const healthy=await f.store.resolveHead();assert.equal(healthy.sequence,1);await f.store.releaseHead(healthy.leaseId);
});
test('WB05 rollback activates a new successor only to an already activated protected release',async t=>{
 const f=await fixture(t),one=await f.store.resolveHead();const a=await f.store.commit(one.leaseId,{sourceRoot:f.source,manifest:f.manifest,operationId:randomUUID(),tokenDigest:sha('a'),requestDigest:sha('a')});
 const bManifest=buildPublicationManifest({workspaceId:f.manifest.workspaceId,epochId:f.manifest.epochId,releaseId:randomUUID(),entries:f.manifest.entries,provenance:f.manifest.provenance});const two=await f.store.resolveHead();
 await f.store.commit(two.leaseId,{sourceRoot:f.source,manifest:bManifest,operationId:randomUUID(),tokenDigest:sha('b'),requestDigest:sha('b')});
 const three=await f.store.resolveHead();const result=await f.store.rollback(three.leaseId,a.headDigest,{operationId:randomUUID(),tokenDigest:sha('c'),requestDigest:sha('c')});
 assert.equal(result.sequence,3);const current=await f.store.resolveHead();assert.equal(current.manifest.releaseId,f.manifest.releaseId);
 await f.store.releaseHead(current.leaseId);
 const last=await f.store.resolveHead();await assert.rejects(f.store.rollback(last.leaseId,sha('unactivated'),{operationId:randomUUID(),tokenDigest:sha('d'),requestDigest:sha('d')}));await f.store.releaseHead(last.leaseId);
});

test('WB05 rollback binding and replay require the exact activated operation and protected historical bytes',async t=>{
 const f=await fixture(t),one=await f.store.resolveHead();
 const a=await f.store.commit(one.leaseId,{sourceRoot:f.source,manifest:f.manifest,operationId:randomUUID(),tokenDigest:sha('a'),requestDigest:sha('a')});
 const manifest=buildPublicationManifest({workspaceId:f.manifest.workspaceId,epochId:f.manifest.epochId,releaseId:randomUUID(),entries:f.manifest.entries,provenance:f.manifest.provenance});
 const two=await f.store.resolveHead();await f.store.commit(two.leaseId,{sourceRoot:f.source,manifest,operationId:randomUUID(),tokenDigest:sha('b'),requestDigest:sha('b')});
 const head=await f.store.resolveHead(),meta={operationId:randomUUID(),tokenDigest:sha('rollback'),requestDigest:sha('rollback')};
 assert.equal(f.store.activationHistory(head.leaseId).length,2);
 const binding=f.store.rollbackBinding(head.leaseId,a.headDigest,meta);
 assert.deepEqual(await f.store.recoverRollback(head.leaseId,binding),{state:'absent'});
 const result=await f.store.rollback(head.leaseId,a.headDigest,meta);assert.equal(result.headDigest,binding.activationSha256);
 const current=await f.store.resolveHead();
 assert.deepEqual(await f.store.recoverRollback(current.leaseId,binding),{state:'committed',headDigest:result.headDigest});
 await assert.rejects(f.store.recoverRollback(current.leaseId,{...binding,manifestSha256:sha('wrong')}));
 await f.store.releaseHead(current.leaseId);
 const target=join(f.context.publishRoot,'versions',manifest.releaseId,'案件材料索引.md');
 await writeFile(target,'changed');
 const live=await f.store.resolveHead();
 await assert.rejects(f.store.rollback(live.leaseId,f.store.activationHistory(live.leaseId)[1].headDigest,{...meta,operationId:randomUUID()}));
});
test('WB05 losing publication cleans only journal-bound candidate and preserves the activated winner',async t=>{
 const f=await fixture(t),{PublicationGenerationStore}=await api(),second=new NativePathBroker();f.brokers.push(second);
 const other=await PublicationGenerationStore.open(second,f.context),a=await f.store.resolveHead(),b=await other.resolveHead();
 const loser=buildPublicationManifest({workspaceId:f.manifest.workspaceId,epochId:f.manifest.epochId,releaseId:randomUUID(),entries:f.manifest.entries,provenance:f.manifest.provenance});
 const metadata={operationId:randomUUID(),tokenDigest:sha('loser'),requestDigest:sha('loser')},binding=other.candidateBinding(b.leaseId,loser,metadata);
 await f.store.commit(a.leaseId,{sourceRoot:f.source,manifest:f.manifest,operationId:randomUUID(),tokenDigest:sha('winner'),requestDigest:sha('winner')});
 await assert.rejects(other.commit(b.leaseId,{sourceRoot:f.source,manifest:loser,...metadata}),{code:'OUTCOME_UNCERTAIN'});
 const current=await other.resolveHead(),candidate=join(f.context.publishRoot,'versions',loser.releaseId),extra=join(candidate,'unknown.md');
 await writeFile(extra,'unknown');await assert.rejects(other.recoverCandidate(current.leaseId,binding),{code:'OUTCOME_UNCERTAIN'});
 assert.equal(await readFile(extra,'utf8'),'unknown');await rm(extra);
 assert.deepEqual(await other.recoverCandidate(current.leaseId,binding),{state:'cleaned'});
 await assert.rejects(readFile(join(candidate,'manifest.json')),{code:'ENOENT'});
 assert.equal(current.manifest.releaseId,f.manifest.releaseId);await other.releaseHead(current.leaseId);
});
test('WB05 recovery observes an activated operation without deleting it',async t=>{
 const f=await fixture(t),head=await f.store.resolveHead(),metadata={operationId:randomUUID(),tokenDigest:sha('recover'),requestDigest:sha('recover')};
 const binding=f.store.candidateBinding(head.leaseId,f.manifest,metadata),committed=await f.store.commit(head.leaseId,{sourceRoot:f.source,manifest:f.manifest,...metadata});
 const current=await f.store.resolveHead();assert.deepEqual(await f.store.recoverCandidate(current.leaseId,binding),{state:'committed',headDigest:committed.headDigest});
 assert.equal((await f.store.read(current.leaseId,'案件材料索引.md')).toString(),'abc');await f.store.releaseHead(current.leaseId);
});

test('WB05 explicit adoption protects an owned unactivated candidate and creates a fresh operation',async t=>{
 const f=await fixture(t),{PublicationGenerationStore}=await api(),second=new NativePathBroker();f.brokers.push(second);
 const other=await PublicationGenerationStore.open(second,f.context),a=await f.store.resolveHead(),b=await other.resolveHead();
 const loser=buildPublicationManifest({workspaceId:f.manifest.workspaceId,epochId:f.manifest.epochId,releaseId:randomUUID(),entries:f.manifest.entries,provenance:f.manifest.provenance});
 const meta={operationId:randomUUID(),tokenDigest:sha('loser'),requestDigest:sha('loser')},binding=other.candidateBinding(b.leaseId,loser,meta);
 await f.store.commit(a.leaseId,{sourceRoot:f.source,manifest:f.manifest,operationId:randomUUID(),tokenDigest:sha('winner'),requestDigest:sha('winner')});
 await assert.rejects(other.commit(b.leaseId,{sourceRoot:f.source,manifest:loser,...meta}));
 const current=await other.resolveHead(),candidate=await other.holdAdoptionCandidate(current.leaseId,binding);
 assert.deepEqual(candidate.manifest,loser);
 const newMeta={operationId:randomUUID(),tokenDigest:sha('adopt'),requestDigest:sha('adopt')};
 const adoptedBinding=other.adoptionBinding(current.leaseId,candidate.leaseId,newMeta);
 await assert.rejects(writeFile(join(f.context.publishRoot,'versions',loser.releaseId,'案件材料索引.md'),'mutation'));
 const adopted=await other.adopt(current.leaseId,candidate.leaseId,newMeta);assert.equal(adopted.headDigest,adoptedBinding.activationSha256);
 const fresh=await other.resolveHead();assert.equal(fresh.sequence,2);assert.equal(fresh.manifest.releaseId,loser.releaseId);
 assert.deepEqual(await other.recoverCandidate(fresh.leaseId,binding),{state:'superseded',headDigest:adopted.headDigest});
 assert.deepEqual(await other.recoverRollback(fresh.leaseId,adoptedBinding),{state:'committed',headDigest:adopted.headDigest});
 await other.releaseHead(fresh.leaseId);
 const latest=await other.resolveHead();await assert.rejects(other.holdAdoptionCandidate(latest.leaseId,binding));await other.releaseHead(latest.leaseId);
 assert.equal((await second.heldStats()).leases,0);
});
