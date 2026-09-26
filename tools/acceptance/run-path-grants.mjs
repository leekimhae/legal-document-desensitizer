import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, rm, readdir, unlink } from 'node:fs/promises';
import { dirname, join, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { importSelected } from '../../desktop/electron/import/import-store.ts';
import { PathGrantService } from '../../desktop/electron/paths/path-grant-service.ts';
import { seedSyntheticAgentRelease } from './synthetic-agent-release.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const inventory = JSON.parse(await readFile(join(root,'references/runtime/python-3.12.10-embed-amd64.files.json')));
for (const item of inventory.entries) { const bytes = await readFile(join(root,'.runtime/python',item.path)); assert.equal(bytes.length,item.bytes); assert.equal(hash(bytes),item.sha256); }
const temporary = await mkdtemp(join(root,'.t02.3-smoke-')); const own = relative(root,temporary);
assert.ok(!isAbsolute(own) && /^\.t02\.3-smoke-[a-zA-Z0-9]+$/.test(own));
const executable = join(process.env.SystemRoot ?? 'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
function harness() {
  const child = spawn(executable,['-NoProfile','-ExecutionPolicy','Bypass','-File',join(root,'tools/windows/path-acl-harness.ps1')],{windowsHide:true,stdio:'pipe'});
  let buffer = ''; let pending; let exited = false;
  const finish=(error,value)=>{if(!pending)return;clearTimeout(pending.timer);const current=pending;pending=undefined;if(error)current.reject(error);else current.resolve(value);};
  child.stdout.setEncoding('utf8'); child.stdout.on('data',(chunk)=> {
    buffer += chunk;if(buffer.length>65536){finish(Error('ACL harness output limit'));child.stdin.end();return;}
    const end=buffer.indexOf('\n');if(end<0)return;const line=buffer.slice(0,end);buffer=buffer.slice(end+1);
    try {const result=JSON.parse(line);if(!result.ok)finish(Error(`ACL harness failed: ${result.code} at ${result.stage}${result.detail?` (${result.detail})`:''}`));else finish(null,result);}catch(error){finish(error);}
  });
  child.stderr.on('data',(chunk)=>finish(Error(`ACL harness stderr: ${String(chunk).trim().slice(0,500)}`)));child.on('error',()=>finish(Error('ACL harness unavailable')));
  child.on('exit',(code)=>{exited=true;finish(Error(`ACL harness exited: code ${code}`));});
  return {async request(data) {assert.ok(!pending&&!exited);return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{finish(Error('ACL harness timeout'));child.stdin.end();},35000);pending={resolve,reject,timer};child.stdin.write(JSON.stringify(data)+'\n');
  });},async end(){child.stdin.end();if(!exited)await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{child.kill();reject(Error('ACL harness cleanup timeout'));},35000);child.once('exit',()=>{clearTimeout(timer);resolve();});
  });}};
}
let service; let worker; const failures=[]; const evidence = {schemaVersion:1,task:'T02.3',status:'passed',capturedAt:new Date().toISOString(),checks:{}};
try {
  const internal=join(temporary,'内部'),parent=join(temporary,'发布');await mkdir(internal);await mkdir(parent);
  const store=new WorkspaceStore(internal,'0.1.0');const workspace=await store.create(parent,'合成权限验收');
  const selected=join(temporary,'source.txt');await writeFile(selected,'synthetic input');const result=await importSelected(store,workspace.workspaceId,[selected]);
  const material=result.documents[0]; const caseRoot=join(internal,workspace.workspaceId);const source=join(caseRoot,'01_原始材料',result.lastBatch.batchId,material.materialId+'.txt');
  const jobId=randomUUID(),owner=randomUUID();const binding={owner,workspaceId:workspace.workspaceId,jobId};
  service=new PathGrantService(store);const moduleGrant=await service.grantModule(binding,[material.materialId]);
  const publishRoot=join(parent,'02_Agent脱敏材料'),releaseId=randomUUID();
  const version=join(publishRoot,'versions',releaseId);
  const {manifestSha256}=await seedSyntheticAgentRelease(version,releaseId);
  await writeFile(join(publishRoot,'current.json'),JSON.stringify({schemaVersion:1,releaseId,
    manifestSha256})+'\n');
  const agentBinding={owner:randomUUID(),workspaceId:workspace.workspaceId};const agentGrant=await service.grantAgent(agentBinding);
  const output=join(caseRoot,'02_解析中间产物',jobId),publication=join(version,'synthetic.txt');
  await writeFile(publication,'synthetic safe publication');
  const other=join(internal,'other-case.txt'),mapping=join(caseRoot,'03_实体与映射','mapping.txt'),config=join(caseRoot,'00_任务配置','current.json');await writeFile(other,'other');await writeFile(mapping,'mapping');
  const paths=[source,output,publication,other,mapping,config];
  worker=harness();let profile=await worker.request({op:'create'});
  await service.applyAcl(moduleGrant.id,binding,profile.sid);let probe=(await worker.request({op:'probe',mode:'module',paths})).result;
  for(const [name,value] of Object.entries(probe)) assert.equal(value,['sourceRead','outputWrite','outputRead','existingOutputRead','existingOutputWrite'].includes(name),`module ${name}`);
  evidence.checks.module=probe;await service.revoke(moduleGrant.id,binding);
  const revoked=(await worker.request({op:'probe',mode:'revoked',paths})).result;assert.ok(Object.values(revoked).every((value)=>value===false));evidence.checks.revocation=revoked;
  evidence.checks.moduleCleanup=await worker.request({op:'close'});await worker.end();worker=undefined;
  worker=harness();profile=await worker.request({op:'create'});await service.applyAcl(agentGrant.id,agentBinding,profile.sid);
  probe=(await worker.request({op:'probe',mode:'agent',paths})).result;
  for(const [name,value] of Object.entries(probe))assert.equal(value,name==='publicationRead',`agent ${name}`);
  evidence.checks.agent=probe;await service.revoke(agentGrant.id,agentBinding);evidence.checks.agentCleanup=await worker.request({op:'close'});await worker.end();worker=undefined;
  // A separate fresh process SID proves that expiry removes OS access without
  // another service operation triggering cleanup. The probe itself has no capabilities.
  worker=harness();profile=await worker.request({op:'create'});
  await unlink(publication);const expiryGrant=await service.grantAgent(agentBinding,2000);await writeFile(publication,'synthetic safe publication');
  await service.applyAcl(expiryGrant.id,agentBinding,profile.sid);
  probe=(await worker.request({op:'probe',mode:'agent',paths})).result;assert.equal(probe.publicationRead,true);
  await new Promise(resolve=>setTimeout(resolve,2200));
  const expired=(await worker.request({op:'probe',mode:'expired',paths})).result;assert.ok(Object.values(expired).every(value=>value===false));
  evidence.checks.expiry=expired;evidence.checks.expiryCleanup=await worker.request({op:'close'});await worker.end();worker=undefined;
  assert.deepEqual(await readdir(join(caseRoot,'04_审计与恢复')),[]);evidence.journalRemoved=true;
  await service.close();service=undefined;
  const sources=['desktop/native/PathBroker.cs','desktop/electron/paths/native-broker.ts','desktop/electron/paths/path-grant-service.ts','desktop/electron/import/import-store.ts','desktop/electron/import/source-path.ts','desktop/electron/import/source-copy.ts','desktop/electron/workspace/layout.ts','tools/windows/build-path-broker.mjs','tools/windows/path-acl-harness.ps1','tools/windows/AppContainerHarness.cs','python-core/tests/path_grants_probe.py','tools/acceptance/run-path-grants.mjs','tools/acceptance/synthetic-agent-release.mjs'];
  evidence.sourceSha256=Object.fromEntries(await Promise.all(sources.map(async(file)=>[file,hash((await readFile(join(root,file),'utf8')).replace(/\r\n/g,'\n'))])));
  evidence.nativeBinarySha256=hash(await readFile(join(root,'out/native/PathBroker.exe')));
  evidence.scope='Synthetic zero-capability AppContainer probes consume production PathGrantService ACL leases. Agent access is limited to the version bound at issuance, not the publication root. This T02.3 regression does not exercise crash recovery; T02.5 tests recovery separately. Business sidecar/Agent startup remains a later task.';
} catch(error) {failures.push(error);} finally {
  const cleanupErrors=[];
  if(worker)try{await worker.end();}catch(error){cleanupErrors.push(error);}
  if(service)try{await service.close();}catch(error){cleanupErrors.push(error);}
  if(cleanupErrors.length===0)await rm(temporary,{recursive:true,force:true});
  else failures.push(new AggregateError(cleanupErrors,'ACL acceptance cleanup failed; synthetic workspace retained'));
}
if(failures.length)throw new AggregateError(failures,'ACL acceptance failed');
evidence.temporaryRemoved=true;await mkdir(join(root,'artifacts/T02.3'),{recursive:true});await writeFile(join(root,'artifacts/T02.3/path-grants-acceptance.json'),JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify({task:evidence.task,status:evidence.status,module:evidence.checks.module,agent:evidence.checks.agent,revocation:true,expiry:true,cleanup:true}));
