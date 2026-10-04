import test from 'node:test';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, readdir, writeFile, readFile, symlink, link, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { importSelected, listImports } from '../../desktop/electron/import/import-store.ts';
import { stoppedProcess, recoverInFreshProcess } from '../../tools/acceptance/recovery-process.mjs';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { createHash, randomUUID } from 'node:crypto';
import { publisherPaths } from '../../desktop/electron/paths/publisher-paths.ts';
import { seedSyntheticAgentRelease } from '../../tools/acceptance/synthetic-agent-release.mjs';

async function fixture(t, checkpoint) {
  const root = await mkdtemp(join(tmpdir(), 't025-recovery-'));
  t.after(async () => { const rel = relative(tmpdir(),root); assert.ok(!isAbsolute(rel) && /^t025-recovery-[\w-]+$/.test(rel)); await rm(root,{recursive:true,force:true}); });
  const internal = join(root,'internal'), parent = join(root,'publish'); await mkdir(internal); await mkdir(parent);
  const store = new WorkspaceStore(internal,'0.1.0',{checkpoint});
  return { root, internal, parent, store };
}

test('reopening rolls back an interrupted configuration and permits retry of the same revision', async(t)=>{
  let fail = false;
  const f = await fixture(t,async(point)=>{if(fail && point==='configuration:version') throw Error('interrupted');});
  const a = await f.store.create(f.parent,'before'); fail = true;
  await assert.rejects(f.store.saveConfiguration(a.workspaceId,1,'unfinished'),/interrupted/);
  const fresh = new WorkspaceStore(f.internal,'0.1.0');
  assert.equal((await fresh.open(a.workspaceId)).caseLabel,'before');
  assert.equal((await fresh.saveConfiguration(a.workspaceId,1,'after')).revision,2);
});

test('interrupted import removes uncommitted copies while retaining earlier receipts and permits retry', async(t)=>{
  let fail=false; const f=await fixture(t,async(point)=>{if(fail && point==='import:copy')throw Error('interrupted');});
  const a=await f.store.create(f.parent,'test'), source=join(f.root,'source.txt');await writeFile(source,'synthetic input');
  const before=await importSelected(f.store,a.workspaceId,[source]);fail=true;
  await assert.rejects(importSelected(f.store,a.workspaceId,[source]),/interrupted/);
  const fresh=new WorkspaceStore(f.internal,'0.1.0');await fresh.open(a.workspaceId);
  assert.deepEqual(await listImports(fresh,a.workspaceId),before);
  assert.deepEqual(await readdir(join(f.internal,a.workspaceId,'01_原始材料')),[before.lastBatch.batchId]);
  assert.equal((await importSelected(fresh,a.workspaceId,[source])).documents.length,2);
});

test('interrupted creation never exposes an incomplete publication and startup finishes it idempotently', async(t)=>{
  const f=await fixture(t,async(point)=>{if(point==='creation:staged')throw Error('interrupted');});
  await assert.rejects(f.store.create(f.parent,'test'),/interrupted/);
  assert.ok(!(await readdir(f.parent)).includes('02_Agent脱敏材料'));
  const fresh=new WorkspaceStore(f.internal,'0.1.0');const result=await fresh.recover();
  assert.equal(result.recovered,1);assert.equal((await fresh.recover()).recovered,0);
  assert.deepEqual(await readdir(f.parent),['02_Agent脱敏材料']);
  const id=(await readdir(f.internal))[0];assert.equal((await fresh.open(id)).revision,1);
});

for(const point of ['creation:journal','creation:configuration','creation:staged','creation:published']) {
  test('real process termination and fresh-process recovery: '+point,async(t)=>{
    const f=await fixture(t),child=await stoppedProcess(f.root,'create','',point);
    await child.kill();
    const before=await readdir(f.parent);
    if(before.includes('02_Agent脱敏材料')) {
      assert.deepEqual((await readdir(join(f.parent,'02_Agent脱敏材料'))).sort(),['current.json','versions']);
      assert.deepEqual(await readdir(join(f.parent,'02_Agent脱敏材料/versions')),[]);
    }
    await recoverInFreshProcess(f.root);await recoverInFreshProcess(f.root);
    assert.deepEqual(await readdir(f.parent),['02_Agent脱敏材料']);
    const ids=await readdir(f.internal);assert.equal(ids.length,1);assert.equal((await f.store.open(ids[0])).revision,1);
  });
}
for(const point of ['configuration:journal','configuration:version:flushed','configuration:version:promoted','configuration:pointer:flushed','configuration:pointer:promoted']) {
  test('real configuration crash selects only its committed revision: '+point,async(t)=>{
    const f=await fixture(t),a=await f.store.create(f.parent,'before'),child=await stoppedProcess(f.root,'configuration',a.workspaceId,point);
    await assert.rejects(f.store.open(a.workspaceId),{code:'BUSY'});
    await assert.rejects(rename(f.internal,f.internal+'-moved'));
    await child.kill();await recoverInFreshProcess(f.root);
    const expected=point==='configuration:pointer:promoted'?2:1;
    assert.equal((await f.store.open(a.workspaceId)).revision,expected);
    assert.equal((await f.store.saveConfiguration(a.workspaceId,expected,'retry')).revision,expected+1);
    assert.deepEqual(await readdir(join(f.internal,a.workspaceId,'04_审计与恢复')),[]);
  });
}
for(const point of ['import:journal','import:mkdir','import:directory','import:copy:flushed','import:copy:promoted','import:receipt:flushed','import:receipt:promoted']) {
  test('real import crash retains receipts and removes only uncommitted copies: '+point,async(t)=>{
    const f=await fixture(t),a=await f.store.create(f.parent,'before');await writeFile(join(f.root,'source.txt'),'synthetic');
    const before=await importSelected(f.store,a.workspaceId,[join(f.root,'source.txt')]);
    const child=await stoppedProcess(f.root,'import',a.workspaceId,point);await child.kill();await recoverInFreshProcess(f.root);
    const result=await listImports(f.store,a.workspaceId),committed=point==='import:receipt:promoted';
    assert.equal(result.documents.length,committed?2:1);assert.deepEqual(result.documents[0],before.documents[0]);
    assert.equal((await readdir(join(f.internal,a.workspaceId,'01_原始材料'))).length,committed?2:1);
    assert.deepEqual(await readdir(join(f.internal,a.workspaceId,'04_审计与恢复')),[]);
    assert.equal(await readFile(join(f.root,'source.txt'),'utf8'),'synthetic');
  });
}

test('recovery itself can be killed after rollback and safely repeated',async(t)=>{
  const f=await fixture(t),a=await f.store.create(f.parent,'before');await writeFile(join(f.root,'source.txt'),'synthetic');
  const importing=await stoppedProcess(f.root,'import',a.workspaceId,'import:copy:promoted');await importing.kill();
  const recovering=await stoppedProcess(f.root,'recover',a.workspaceId,'recovery:cleaned');await recovering.kill();
  await recoverInFreshProcess(f.root);assert.equal((await listImports(f.store,a.workspaceId)).documents.length,0);
  assert.deepEqual(await readdir(join(f.internal,a.workspaceId,'04_审计与恢复')),[]);
});

test('a live ACL lease cannot be recovered; a dead broker lease is actually revoked by a fresh process',async(t)=>{
  const f=await fixture(t),a=await f.store.create(f.parent,'test'),root=join(f.internal,a.workspaceId),journal=join(root,'04_审计与恢复/.path-lease.json');
  const child=await stoppedProcess(f.root,'acl',a.workspaceId,'acl:applied');
  const bytes=await readFile(journal),lease=JSON.parse(bytes).payload,broker=new NativePathBroker();
  assert.equal(lease.schemaVersion,7);
  assert.equal(lease.role,'agent-files');
  try {
    await assert.rejects(f.store.open(a.workspaceId),{code:'BUSY'});assert.deepEqual(await readFile(journal),bytes);
    const r=lease.targets[0].resource;
    await assert.rejects(broker.checkAclAbsent(r.path,lease.sid,{identity:r.identity}),{code:'PATH_COLLISION'});
    const file=join(f.parent,'02_Agent脱敏材料','versions',lease.releaseId,'案件材料索引.md');
    await assert.rejects(broker.checkAclAbsent(file,lease.sid,{}),{code:'PATH_COLLISION'});
    await child.kill();await recoverInFreshProcess(f.root);
    await broker.checkAclAbsent(r.path,lease.sid,{identity:r.identity});
    await broker.checkAclAbsent(file,lease.sid,{});
    assert.deepEqual(await readdir(join(root,'04_审计与恢复')),[]);
  }finally{await child.kill();await broker.close();}
});

test('a moved Agent file keeps the crash journal and blocks recovery',async(t)=>{
  const f=await fixture(t),a=await f.store.create(f.parent,'test');
  const root=join(f.internal,a.workspaceId),journal=join(root,'04_审计与恢复/.path-lease.json');
  const child=await stoppedProcess(f.root,'acl',a.workspaceId,'acl:applied');
  const lease=JSON.parse(await readFile(journal)).payload;
  const version=join(f.parent,'02_Agent脱敏材料','versions',lease.releaseId);
  const old=join(version,'案件材料索引.md'),moved=join(f.parent,'outside-index.md');
  try {
    await child.kill();await rename(old,moved);
    await assert.rejects(f.store.recover(),{code:'WORKSPACE_RECOVERY'});
    assert.equal((await readFile(journal)).length>0,true);
  }finally{
    await child.kill();await rename(moved,old);
    await recoverInFreshProcess(f.root);
  }
  assert.deepEqual(await readdir(join(root,'04_审计与恢复')),[]);
});

test('planner crash recovery revokes named case-only ACLs and retains drifted journals',async(t)=>{
  const f=await fixture(t),a=await f.store.create(f.parent,'test');
  const root=join(f.internal,a.workspaceId),journal=join(root,'04_审计与恢复/.path-lease.json');
  const child=await stoppedProcess(f.root,'acl-planner',a.workspaceId,'acl:applied');
  const lease=JSON.parse(await readFile(journal)).payload;
  assert.equal(lease.schemaVersion,8);assert.equal(lease.role,'planner-safe-text');
  assert.ok(lease.targets.every(target=>target.access==='anchor'
    && target.resource.path.startsWith(root)));
  const packagePath=join(root,'02_解析中间产物',lease.caseJobId,'publish-safe-text');
  const report=join(packagePath,'safety-report.json');
  const page=join(root,'05_发布暂存','regions','pages',`${lease.safePages[0].sha256}.png`);
  const broker=new NativePathBroker();
  try{
    await assert.rejects(broker.checkAclAbsent(report,lease.sid,{}),{code:'PATH_COLLISION'});
    await assert.rejects(broker.checkAclAbsent(page,lease.sid,{}),{code:'PATH_COLLISION'});
    await child.kill();
    const moved=join(f.root,'moved-planner-report.json');
    await rename(report,moved);
    await assert.rejects(f.store.recover(),{code:'WORKSPACE_RECOVERY'});
    assert.ok((await readFile(journal)).length>0);
    await rename(moved,report);
    await recoverInFreshProcess(f.root);
    await broker.checkAclAbsent(report,lease.sid,{});
    await broker.checkAclAbsent(page,lease.sid,{});
    assert.deepEqual(await readdir(join(root,'04_审计与恢复')),[]);
  }finally{await child.kill();await broker.close();}
});

test('publisher ACL journal recovers exact replaced files and committed version after a killed job',async(t)=>{
  const f=await fixture(t),a=await f.store.create(f.parent,'test');
  const root=join(f.internal,a.workspaceId),publication=join(f.parent,'02_Agent脱敏材料');
  const child=await stoppedProcess(f.root,'acl-publisher',a.workspaceId,'acl:applied');
  const journal=join(root,'04_审计与恢复/.path-lease.json');
  const lease=JSON.parse(await readFile(journal)).payload;
  assert.equal(lease.schemaVersion,3);assert.equal(lease.role,'publisher');
  const names=await publisherPaths(publication,lease.binding.jobId,lease.releaseId);
  assert.equal(names.rootKey,lease.rootKey);
  const broker=new NativePathBroker();
  try{
    await writeFile(names.journal,'synthetic journal');
    await mkdir(join(publication,'versions'),{recursive:true});
    await mkdir(names.staging);
    const journalInfo=await broker.inspect(names.journal),stageInfo=await broker.inspect(names.staging);
    await broker.acl(names.journal,lease.sid,'publish-file',false,{identity:journalInfo.identity});
    await broker.acl(names.staging,lease.sid,'output',false,{identity:stageInfo.identity});
    await writeFile(join(names.staging,'safe.md'),'synthetic safe');
    await rename(names.staging,names.version);
    await assert.rejects(f.store.recover(),{code:'BUSY'});
    await child.kill();
    await recoverInFreshProcess(f.root);
    for(const path of [names.parent,publication,names.journal,names.version,
                       join(names.version,'safe.md')])
      await broker.checkAclAbsent(path,lease.sid,{});
    assert.equal(await readFile(join(names.version,'safe.md'),'utf8'),'synthetic safe');
    assert.deepEqual(await readdir(join(root,'04_审计与恢复')),[]);
  }finally{await child.kill();await broker.close();}
});
test('rollback crash recovery revokes its named version read and refuses a forged sibling',async(t)=>{
  const f=await fixture(t),workspace=await f.store.create(f.parent,'rollback read recovery');
  const root=join(f.internal,workspace.workspaceId),publication=join(f.parent,'02_Agent脱敏材料');
  const releaseId=randomUUID(),version=join(publication,'versions',releaseId);
  const seeded=await seedSyntheticAgentRelease(version,releaseId,{'documents/safe.md':'synthetic safe'});
  await writeFile(join(publication,'current.json'),JSON.stringify({schemaVersion:1,releaseId,
    manifestSha256:seeded.manifestSha256})+'\n');
  const child=await stoppedProcess(f.root,'acl-rollback',workspace.workspaceId,'acl:applied');
  const journal=join(root,'04_审计与恢复/.path-lease.json'),original=await readFile(journal);
  const lease=JSON.parse(original).payload,broker=new NativePathBroker();
  try{
    assert.deepEqual(lease.targets.filter(target=>target.access==='read').map(target=>target.resource.path),[version]);
    await assert.rejects(broker.checkAclAbsent(version,lease.sid,{}),{code:'PATH_COLLISION'});
    await child.kill();
    const forged=JSON.parse(original),foreign=await broker.inspect(f.root);
    const read=forged.payload.targets.find(target=>target.access==='read');
    read.resource={path:f.root,identity:foreign.identity,anchor:f.root,anchorIdentity:foreign.identity};
    forged.sha256=createHash('sha256').update(JSON.stringify(forged.payload)).digest('hex');
    await writeFile(journal,JSON.stringify(forged));
    await assert.rejects(f.store.recover(),{code:'WORKSPACE_RECOVERY'});
    assert.ok((await readFile(journal)).length>0);
    await assert.rejects(broker.checkAclAbsent(version,lease.sid,{}),{code:'PATH_COLLISION'});
    await writeFile(journal,original);
    await recoverInFreshProcess(f.root);
    for(const path of [version,join(version,'manifest.json'),join(version,'documents/safe.md')])
      await broker.checkAclAbsent(path,lease.sid,{});
    assert.equal(await readFile(join(version,'documents/safe.md'),'utf8'),'synthetic safe');
    assert.deepEqual(await readdir(join(root,'04_审计与恢复')),[]);
  }finally{await child.kill();await broker.close();}
});

for(const variant of ['complete','one-version-omitted','legacy-version-targets-omitted','logs-and-versions-omitted'])
test(`inspector crash recovery revokes protected versions and publication logs and refuses an external read: ${variant}`,async(t)=>{
  const f=await fixture(t),workspace=await f.store.create(f.parent,'inspector read recovery');
  const root=join(f.internal,workspace.workspaceId),publication=join(f.parent,'02_Agent脱敏材料');
  const versions=[randomUUID(),randomUUID()].map(id=>join(publication,'versions',id));
  for(const version of versions){
    await seedSyntheticAgentRelease(version,version.split(/[\\/]/u).at(-1),{'documents/safe.md':'synthetic safe'});
    const protectedAcl=spawnSync('pwsh.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',
      'tests/fixtures/protect-release-version.ps1','-Version',version],{encoding:'utf8',windowsHide:true});
    assert.equal(protectedAcl.status,0,protectedAcl.stdout+protectedAcl.stderr);
  }
  const names=await publisherPaths(publication,randomUUID(),randomUUID());
  await writeFile(names.journal,'synthetic journal');await writeFile(names.ledger,'synthetic ledger');
  const child=await stoppedProcess(f.root,'acl-inspector',workspace.workspaceId,'acl:applied');
  const journal=join(root,'04_审计与恢复/.path-lease.json'),original=await readFile(journal);
  const lease=JSON.parse(original).payload,broker=new NativePathBroker();
  const evidencePath=join('artifacts/WB-04',`inspector-crash-recovery-${randomUUID()}.json`);
  const evidence={status:'running',lease:JSON.parse(original),versions,variant};
  try{
    assert.equal(lease.schemaVersion,4);assert.equal(lease.targets.length,6);
    for(const version of versions)await assert.rejects(broker.checkAclAbsent(version,lease.sid,{}),{code:'PATH_COLLISION'});
    await child.kill();
    const forged=JSON.parse(original),foreign=await broker.inspect(f.root);
    const read=forged.payload.targets.find(target=>versions.includes(target.resource.path));
    read.resource={path:f.root,identity:foreign.identity,anchor:f.root,anchorIdentity:foreign.identity};
    forged.sha256=createHash('sha256').update(JSON.stringify(forged.payload)).digest('hex');
    await writeFile(journal,JSON.stringify(forged));
    await assert.rejects(f.store.recover(),{code:'WORKSPACE_RECOVERY'});
    assert.ok((await readFile(journal)).length>0);await broker.checkAclAbsent(f.root,lease.sid,{});
    const restored=JSON.parse(original);
    if(variant!=='complete'){
      restored.payload.targets=restored.payload.targets.filter(target=>variant==='one-version-omitted'
        ? target.resource.path!==versions[0] : variant==='legacy-version-targets-omitted'
          ? !versions.includes(target.resource.path)
          : target.resource.path===names.parent || target.resource.path===publication);
      restored.sha256=createHash('sha256').update(JSON.stringify(restored.payload)).digest('hex');
    }
    evidence.recoveredLease=restored;
    await writeFile(journal,JSON.stringify(restored));await recoverInFreshProcess(f.root);
    for(const path of [names.parent,publication,names.journal,names.ledger,...versions,
      ...versions.flatMap(version=>[join(version,'manifest.json'),join(version,'documents/safe.md')])])
      await broker.checkAclAbsent(path,lease.sid,{});
    for(const version of versions)assert.equal(await readFile(join(version,'documents/safe.md'),'utf8'),'synthetic safe');
    assert.equal(await readFile(names.journal,'utf8'),'synthetic journal');
    assert.equal(await readFile(names.ledger,'utf8'),'synthetic ledger');
    assert.deepEqual(await readdir(join(root,'04_审计与恢复')),[]);evidence.status='passed';
  }catch(error){evidence.status='failed';evidence.error=String(error.stack??error);throw error;}
  finally{
    await writeFile(evidencePath,JSON.stringify(evidence,null,2)+'\n');await child.kill();
    // Own synthetic SID and fixed recorded fixture paths only; this is test teardown.
    for(const target of lease.targets)await broker.acl(target.resource.path,lease.sid,target.access,true,
      {identity:target.resource.identity,anchor:target.resource.anchor,anchorIdentity:target.resource.anchorIdentity});
    await broker.close();
  }
});

test('publisher crash recovery revokes exact safe page and noninheriting case anchors',async(t)=>{
  const f=await fixture(t),a=await f.store.create(f.parent,'test');
  const root=join(f.internal,a.workspaceId),journal=join(root,'04_审计与恢复/.path-lease.json');
  const child=await stoppedProcess(f.root,'acl-publisher-safe',a.workspaceId,'acl:applied');
  const lease=JSON.parse(await readFile(journal)).payload;
  const digest=createHash('sha256').update('synthetic current safe page').digest('hex');
  const page=join(root,'05_发布暂存','regions','pages',`${digest}.png`);
  assert.deepEqual(lease.safePages?.map(item=>item.sha256),[digest]);
  const broker=new NativePathBroker();
  try{
    await assert.rejects(broker.checkAclAbsent(page,lease.sid,{}),{code:'PATH_COLLISION'});
    await child.kill();
    await recoverInFreshProcess(f.root);
    for(const path of [root,join(root,'05_发布暂存'),join(root,'05_发布暂存','regions'),
                       join(root,'05_发布暂存','regions','pages'),page])
      await broker.checkAclAbsent(path,lease.sid,{});
    assert.deepEqual(await readdir(join(root,'04_审计与恢复')),[]);
  }finally{await child.kill();await broker.close();}
});
test('rechecksummed safe-page ACL lease cannot redirect recovery to an invented page',async(t)=>{
  const f=await fixture(t),a=await f.store.create(f.parent,'test');
  const root=join(f.internal,a.workspaceId),journal=join(root,'04_审计与恢复/.path-lease.json');
  const child=await stoppedProcess(f.root,'acl-publisher-safe',a.workspaceId,'acl:applied');
  await child.kill();
  const original=await readFile(journal),forged=JSON.parse(original);
  const old=forged.payload.safePages[0].sha256;
  forged.payload.safePages[0].sha256='../outside';
  assert.notEqual(forged.payload.safePages[0].sha256,old);
  forged.sha256=createHash('sha256').update(JSON.stringify(forged.payload)).digest('hex');
  await writeFile(journal,JSON.stringify(forged));
  await assert.rejects(f.store.recover());
  assert.deepEqual(JSON.parse(await readFile(journal)),forged);
  await writeFile(journal,original);
  await recoverInFreshProcess(f.root);
  assert.deepEqual(await readdir(join(root,'04_审计与恢复')),[]);
});
test('rechecksummed legal safe-page name cannot leave the originally granted SID behind',async(t)=>{
  const f=await fixture(t),a=await f.store.create(f.parent,'test');
  const root=join(f.internal,a.workspaceId),journal=join(root,'04_审计与恢复/.path-lease.json');
  const child=await stoppedProcess(f.root,'acl-publisher-safe',a.workspaceId,'acl:applied');
  const broker=new NativePathBroker();
  try{
    await child.kill();
    const forged=JSON.parse(await readFile(journal));
    const oldDigest=forged.payload.safePages[0].sha256;
    const pages=join(root,'05_发布暂存','regions','pages');
    const original=join(pages,`${oldDigest}.png`);
    const otherBytes=Buffer.from('another legitimate safe page');
    const otherDigest=createHash('sha256').update(otherBytes).digest('hex');
    const other=join(pages,`${otherDigest}.png`);
    await writeFile(other,otherBytes);
    forged.payload.safePages=[{sha256:otherDigest,identity:(await broker.inspect(other)).identity}];
    forged.sha256=createHash('sha256').update(JSON.stringify(forged.payload)).digest('hex');
    await writeFile(journal,JSON.stringify(forged));
    await recoverInFreshProcess(f.root);
    await broker.checkAclAbsent(original,forged.payload.sid,{});
    await broker.checkAclAbsent(other,forged.payload.sid,{});
    assert.deepEqual(await readdir(join(root,'04_审计与恢复')),[]);
  }finally{await child.kill();await broker.close();}
});
for(const change of ['deleted','replaced'])
  test(`publisher ACL recovery releases stable grants when an old safe page is ${change}`,async(t)=>{
    const f=await fixture(t),a=await f.store.create(f.parent,'test');
    const root=join(f.internal,a.workspaceId),journal=join(root,'04_审计与恢复/.path-lease.json');
    const child=await stoppedProcess(f.root,'acl-publisher-safe',a.workspaceId,'acl:applied');
    const lease=JSON.parse(await readFile(journal)).payload;
    const digest=lease.safePages[0].sha256;
    const page=join(root,'05_发布暂存','regions','pages',`${digest}.png`);
    const broker=new NativePathBroker();
    try{
      await child.kill();
      await rm(page);
      if(change==='replaced')await writeFile(page,'different synthetic safe page');
      await recoverInFreshProcess(f.root);
      for(const path of [root,join(root,'05_发布暂存'),join(root,'05_发布暂存','regions'),
                         join(root,'05_发布暂存','regions','pages'),
                         f.parent,join(f.parent,'02_Agent脱敏材料')])
        await broker.checkAclAbsent(path,lease.sid,{});
      if(change==='replaced')await broker.checkAclAbsent(page,lease.sid,{});
      assert.deepEqual(await readdir(join(root,'04_审计与恢复')),[]);
    }finally{await child.kill();await broker.close();}
  });

test('rechecksummed publisher ACL journal cannot name an outside parent',async(t)=>{
  const f=await fixture(t),a=await f.store.create(f.parent,'test');
  const root=join(f.internal,a.workspaceId),journal=join(root,'04_审计与恢复/.path-lease.json');
  const child=await stoppedProcess(f.root,'acl-publisher',a.workspaceId,'acl:applied');
  await child.kill();
  const original=await readFile(journal);
  const forged=JSON.parse(original);
  forged.payload.targets.find(target=>target.access==='publish-parent').resource.path=f.root;
  forged.sha256=createHash('sha256').update(JSON.stringify(forged.payload)).digest('hex');
  await writeFile(journal,JSON.stringify(forged));
  await assert.rejects(f.store.recover());
  assert.deepEqual(JSON.parse(await readFile(journal)),forged);
  await writeFile(journal,original);
  await recoverInFreshProcess(f.root);
  assert.deepEqual(await readdir(join(root,'04_审计与恢复')),[]);
});

test('publisher recovery accepts atomically replaced journal and ledger identities',async(t)=>{
  const f=await fixture(t),a=await f.store.create(f.parent,'test');
  const root=join(f.internal,a.workspaceId),publication=join(f.parent,'02_Agent脱敏材料');
  const before=await publisherPaths(publication,randomUUID(),randomUUID());
  await writeFile(before.journal,'old journal');await writeFile(before.ledger,'old ledger');
  const child=await stoppedProcess(f.root,'acl-publisher',a.workspaceId,'acl:applied');
  const lease=JSON.parse(await readFile(join(root,'04_审计与恢复/.path-lease.json'))).payload;
  const names=await publisherPaths(publication,lease.binding.jobId,lease.releaseId);
  assert.equal(lease.targets.filter(target=>target.access==='publish-file').length,2);
  const broker=new NativePathBroker();
  try{
    for(const path of [names.journal,names.ledger]){
      const next=path+'.next';await writeFile(next,'new synthetic record');
      const info=await broker.inspect(next);
      await broker.acl(next,lease.sid,'publish-file',false,{identity:info.identity});
      await rename(next,path);
    }
    await child.kill();await recoverInFreshProcess(f.root);
    for(const path of [names.parent,publication,names.journal,names.ledger])
      await broker.checkAclAbsent(path,lease.sid,{});
    assert.equal(await readFile(names.journal,'utf8'),'new synthetic record');
    assert.equal(await readFile(names.ledger,'utf8'),'new synthetic record');
    assert.deepEqual(await readdir(join(root,'04_审计与恢复')),[]);
  }finally{await child.kill();await broker.close();}
});

test('corrupt and rechecksummed outside-path ACL records cannot authorize recovery mutations',async(t)=>{
  const f=await fixture(t),a=await f.store.create(f.parent,'test'),root=join(f.internal,a.workspaceId),journal=join(root,'04_审计与恢复/.path-lease.json');
  const child=await stoppedProcess(f.root,'acl',a.workspaceId,'acl:applied');await child.kill();const original=await readFile(journal);
  assert.equal(JSON.parse(original).payload.schemaVersion,7);
  const forged=JSON.parse(original);forged.payload.targets[0].resource.path=f.root;
  for(const checksum of ['0'.repeat(64),createHash('sha256').update(JSON.stringify(forged.payload)).digest('hex')]) {
    forged.sha256=checksum;await writeFile(journal,JSON.stringify(forged));
    await assert.rejects(f.store.recover());assert.deepEqual(JSON.parse(await readFile(journal)),forged);
  }
  await writeFile(journal,original);await recoverInFreshProcess(f.root);
});

test('links or directory replacement in uncommitted copies block recovery without touching outside files',async(t)=>{
  for(const kind of ['junction','hardlink']) {
    const f=await fixture(t),a=await f.store.create(f.parent,'test');await writeFile(join(f.root,'source.txt'),'synthetic');
    const child=await stoppedProcess(f.root,'import',a.workspaceId,'import:copy:flushed');await child.kill();
    const raw=join(f.internal,a.workspaceId,'01_原始材料'),batch=join(raw,(await readdir(raw))[0]),outside=join(f.root,'outside');
    await mkdir(outside);const secret=join(outside,'keep.txt');await writeFile(secret,'preserve');
    if(kind==='junction')await symlink(outside,join(batch,'escape'),'junction');else await link(secret,join(batch,'linked.txt'));
    await assert.rejects(f.store.recover());assert.equal(await readFile(secret,'utf8'),'preserve');
    await rm(join(batch,kind==='junction'?'escape':'linked.txt'));await recoverInFreshProcess(f.root);
  }
});

test('a normal replacement directory cannot be mistaken for the interrupted import batch',async(t)=>{
  const f=await fixture(t),a=await f.store.create(f.parent,'test');await writeFile(join(f.root,'source.txt'),'synthetic');
  const child=await stoppedProcess(f.root,'import',a.workspaceId,'import:copy:flushed');await child.kill();
  const raw=join(f.internal,a.workspaceId,'01_原始材料'),batch=join(raw,(await readdir(raw))[0]),original=join(f.root,'original-batch');
  await rename(batch,original);await mkdir(batch);await writeFile(join(batch,'user-document.txt'),'preserve');
  await assert.rejects(f.store.recover());assert.equal(await readFile(join(batch,'user-document.txt'),'utf8'),'preserve');
  await rename(batch,join(f.root,'replacement-batch'));await rename(original,batch);await recoverInFreshProcess(f.root);
});

test('module ACL recovery accepts canonical Windows casing, removes inherited permissions and preserves partial output',async(t)=>{
  const f=await fixture(t),a=await f.store.create(f.parent,'test');await writeFile(join(f.root,'source.txt'),'synthetic');
  await importSelected(f.store,a.workspaceId,[join(f.root,'source.txt')]);
  const child=await stoppedProcess(f.root,'acl-module',a.workspaceId,'acl:applied');
  const journal=join(f.internal,a.workspaceId,'04_审计与恢复/.path-lease.json'),lease=JSON.parse(await readFile(journal)).payload;
  await child.kill();const fresh=new WorkspaceStore(f.internal.toLowerCase(),'0.1.0');assert.equal((await fresh.recover()).recovered,1);
  const broker=new NativePathBroker();try{
    for(const {resource:r} of lease.targets)await broker.checkAclAbsent(r.path,lease.sid,{identity:r.identity});
    const output=join(lease.targets.find(target=>target.access==='output').resource.path,'unfinished.txt');
    await broker.checkAclAbsent(output,lease.sid,{});assert.equal(await readFile(output,'utf8'),'synthetic partial output');
  }finally{await broker.close();}
});

test('a directory disguised as an abandoned creation temporary file is never recursively deleted',async(t)=>{
  const f=await fixture(t),path=join(f.internal,`..creation-${randomUUID()}.json.${randomUUID()}.tmp`);
  await mkdir(path);await writeFile(join(path,'user-document.txt'),'preserve');
  await assert.rejects(f.store.recover());assert.equal(await readFile(join(path,'user-document.txt'),'utf8'),'preserve');
});

test('an import interrupted before directory identity is durable cannot delete newly added content',async(t)=>{
  const f=await fixture(t),a=await f.store.create(f.parent,'test');await writeFile(join(f.root,'source.txt'),'synthetic');
  const child=await stoppedProcess(f.root,'import',a.workspaceId,'import:mkdir');await child.kill();
  const raw=join(f.internal,a.workspaceId,'01_原始材料'),batch=join(raw,(await readdir(raw))[0]);
  await writeFile(join(batch,'user-document.txt'),'preserve');await assert.rejects(f.store.recover());
  assert.equal(await readFile(join(batch,'user-document.txt'),'utf8'),'preserve');
});
