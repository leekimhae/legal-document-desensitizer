import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,relative,isAbsolute} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {WorkspaceStore} from '../../desktop/electron/workspace/workspace-store.ts';
import {importSelected,importedInputs} from '../../desktop/electron/import/import-store.ts';
import {withParsingSession} from '../../desktop/electron/workspace/parsing-session.ts';
import {PathGrantService} from '../../desktop/electron/paths/path-grant-service.ts';
import {NativePathBroker} from '../../desktop/electron/paths/native-broker.ts';
import {recoverPathLease} from '../../desktop/electron/paths/path-recovery.ts';
import {snapshotParsingInputs} from '../../desktop/electron/sidecar/parsing-source.ts';
import {DocumentRoutingService} from '../../desktop/electron/sidecar/document-routing-service.ts';
import {SidecarService} from '../../desktop/electron/sidecar/service.ts';
import {MineruOcrService} from '../../desktop/electron/sidecar/mineru-ocr-service.ts';

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'batch-native-'));
 t.after(async()=>{const path=relative(resolve(tmpdir()),resolve(root));assert.ok(!isAbsolute(path)&&path.startsWith('batch-native-')&&!path.includes('..'));await rm(root,{recursive:true,force:true});});
 const internal=join(root,'internal'),publish=join(root,'publish');await mkdir(internal);await mkdir(publish);
 const store=new WorkspaceStore(internal,'0.1.0'),workspace=await store.create(publish,'batch synthetic');
 const sources=['a.txt','b.txt'].map(name=>join(root,name));for(const source of sources)await writeFile(source,'synthetic public fixture '+source.slice(-5));
 const imported=await importSelected(store,workspace.workspaceId,sources);
 return {root,store,id:workspace.workspaceId,materialIds:imported.documents.map(item=>item.materialId),caseRoot:join(internal,workspace.workspaceId)};
}
test('native batch grants overlap, preserve sibling SID and block recovery until all workers drain',async t=>{
 const f=await fixture(t);let escaped;
 await withParsingSession(f.store,f.id,async scoped=>{
  escaped=scoped;const services=[new PathGrantService(scoped),new PathGrantService(scoped)];
  const bindings=f.materialIds.map(()=>({owner:randomUUID(),workspaceId:f.id,jobId:randomUUID()}));
  const sids=['S-1-15-2-111-211-311-411-511-611-711','S-1-15-2-112-212-312-412-512-612-712'];
  const grants=await Promise.all(services.map((service,index)=>service.grantModule(bindings[index],[f.materialIds[index]])));
  try{
   await Promise.all(services.map((service,index)=>service.applyAcl(grants[index].id,bindings[index],sids[index])));
   const journals=await readdir(join(f.caseRoot,'04_审计与恢复'));assert.equal(journals.filter(name=>name.startsWith('.path-lease-')).length,2);
   const checker=new NativePathBroker();try{
    await assert.rejects(checker.checkAclAbsent(f.caseRoot,sids[0]));await assert.rejects(checker.checkAclAbsent(f.caseRoot,sids[1]));
    await assert.rejects(recoverPathLease(checker,f.caseRoot,f.id,()=>f.store.businessContext(f.id)),{code:'PATH_BUSY'});
    await assert.rejects(f.store.open(f.id),{code:'BUSY'});
    await services[0].revoke(grants[0].id,bindings[0]);await checker.checkAclAbsent(f.caseRoot,sids[0]);
    await assert.rejects(checker.checkAclAbsent(f.caseRoot,sids[1]),'sibling SID must remain after first revoke');
    assert.throws(()=>scoped.transaction(randomUUID(),async()=>{}),{code:'WORKSPACE_CONFLICT'});
   }finally{await checker.close();}
  }finally{for(const service of services)await service.close();}
 });
 assert.throws(()=>escaped.transaction(f.id,async()=>{}),{code:'WORKSPACE_CONFLICT'});
 assert.equal((await readdir(join(f.caseRoot,'04_审计与恢复'))).filter(name=>name.startsWith('.path-lease-')).length,0);
 await f.store.open(f.id);
});
test('selected lookup validates metadata but does not rehash unrelated source bytes',async t=>{
 const f=await fixture(t),sources=await importedInputs(f.store,f.id);
 await chmod(sources[1].path,0o600);await writeFile(sources[1].path,'changed');
 assert.equal((await importedInputs(f.store,f.id,new Set([f.materialIds[0]]))).length,1);
 await assert.rejects(importedInputs(f.store,f.id,new Set([f.materialIds[1]])),{code:'IMPORT_INTEGRITY'});
 await assert.rejects(importedInputs(f.store,f.id),{code:'IMPORT_INTEGRITY'});
});
test('restart recovers both immutable per-job journals after Main exits',async t=>{
 const f=await fixture(t),result=spawnSync(process.execPath,[fileURLToPath(new URL('./fixtures/parsing-crash-child.mjs',import.meta.url)),f.store.internalRoot,f.id,...f.materialIds],{windowsHide:true,encoding:'utf8',timeout:20000});
 assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/BATCH_LEASES_PERSISTED/);
 assert.equal((await readdir(join(f.caseRoot,'04_审计与恢复'))).filter(name=>name.startsWith('.path-lease-')).length,2);
 await f.store.recover();
 assert.equal((await readdir(join(f.caseRoot,'04_审计与恢复'))).filter(name=>name.startsWith('.path-lease-')).length,0);
 const checker=new NativePathBroker();try{for(let index=0;index<2;index++)await checker.checkAclAbsent(f.caseRoot,`S-1-15-2-${121+index}-221-321-421-521-621-721`,{});}finally{await checker.close();}
 await f.store.open(f.id);
});
test('pre-grant scope rejection closes its lifecycle lock and clean scoped reset never recovers siblings',async t=>{
 const f=await fixture(t);
 await assert.rejects(withParsingSession(f.store,f.id,async()=>{throw {code:'FORBIDDEN'};}),{code:'FORBIDDEN'});
 await f.store.open(f.id);
 await withParsingSession(f.store,f.id,async scoped=>{
  for(const service of [new SidecarService(scoped),new MineruOcrService(scoped)]){
   service.blocked=true;await service.recover();assert.equal(service.blocked,false);
   service.isolationFailed=true;await assert.rejects(service.recover(),{code:'ISOLATION_REQUIRED'});await assert.rejects(service.close(),{code:'ISOLATION_REQUIRED'});
  }
 });
 await f.store.open(f.id);
});
test('a queued document stays bound to the initial bytes even when source and receipt change together',async t=>{
 const f=await fixture(t);
 await withParsingSession(f.store,f.id,async scoped=>{
  const source=(await snapshotParsingInputs(scoped,f.id,new Set([f.materialIds[0]])))[0],changed=Buffer.alloc(source.bytes,0x78),digest=createHash('sha256').update(changed).digest('hex');
  await chmod(source.path,0o600);await writeFile(source.path,changed);await chmod(source.path,0o444);
  const receipts=join(f.caseRoot,'00_任务配置/imports');for(const name of await readdir(receipts)){
   const path=join(receipts,name),receipt=JSON.parse(await readFile(path,'utf8'));
   for(const record of receipt.files)if(record.materialId===source.materialId){record.sha256=digest;record.sourceSha256=digest;}
   await writeFile(path,JSON.stringify(receipt));
  }
  assert.equal((await importedInputs(scoped,f.id,new Set([source.materialId])))[0].sha256,digest,'coupled current receipt is self-consistent');
  const router=new DocumentRoutingService(scoped);try{await assert.rejects(router.route({workspaceId:f.id,materialId:source.materialId,mode:'auto',timeoutMs:1000},{expectedSource:source}),{code:'INVALID_RESPONSE'});}finally{await router.close();}
 });
 assert.equal((await readdir(join(f.caseRoot,'04_审计与恢复'))).filter(name=>name.startsWith('.path-lease-')).length,0);
});
