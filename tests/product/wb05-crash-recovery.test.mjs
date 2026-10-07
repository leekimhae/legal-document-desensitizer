import test from 'node:test';
import assert from 'node:assert/strict';
import {fork,execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,readFile,writeFile,readdir,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {WorkspaceStore} from '../../desktop/electron/workspace/workspace-store.ts';
import {withRegisteredCaseStorage} from '../../desktop/electron/case/case-storage.ts';
import {readLedger} from '../../desktop/electron/case/commit-store.ts';
import {PublicationGenerationStore} from '../../desktop/electron/release/publication-generation-store.ts';
import {buildPublicationManifest} from '../../desktop/electron/release/publication-manifest.ts';
import {reconcilePublicationPendingV2} from '../../desktop/electron/release/publication-intent-v2.ts';
import {inspectMigration,migrateLegacyWorkspace} from '../../desktop/electron/workspace/migration-coordinator.ts';
const sha=b=>createHash('sha256').update(b).digest('hex');
async function fixture(t){const root=await mkdtemp(join(tmpdir(),'wb05-crash-')),internal=join(root,'internal'),parent=join(root,'publish');
 await mkdir(internal);await mkdir(parent);t.after(()=>rm(root,{recursive:true,force:true}));return {root,internal,parent,store:new WorkspaceStore(internal,'0.1.0')};}
async function killAt(t,f,spec){const path=join(f.root,randomUUID()+'.json');await writeFile(path,JSON.stringify(spec));
 const child=fork(resolve('tests/product/fixtures/wb05-crash-child.mjs'),[path],{execArgv:['--experimental-strip-types'],windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});
 let output='',exited=false;child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);child.once('exit',()=>{exited=true;});
 const closed=new Promise(done=>child.once('close',(code,signal)=>done({code,signal})));
 const kill=()=>{if(!exited)execFileSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'pipe'});};
 t.after(async()=>{kill();await closed;});
 await new Promise((done,reject)=>{const timer=setTimeout(()=>{reject(Error('crash checkpoint timeout '+output));},30000);
   child.once('error',error=>{clearTimeout(timer);reject(error);});child.once('exit',()=>{clearTimeout(timer);reject(Error('early child exit '+output));});
   child.on('message',value=>{if(value.phase===spec.phase){assert.equal(value.pid,child.pid);clearTimeout(timer);done();}});});
 kill();const exit=await closed;assert.ok(exit.code!==0||exit.signal,'child must have been actually terminated');
 console.log(JSON.stringify({kind:spec.kind,phase:spec.phase,terminatedPid:child.pid,exit}));
}
for(const phase of ['before-activation','after-activation'])test(`WB05 actual process termination ${phase} reconciles one publication and all owned fences`,{timeout:60000},async t=>{
 const f=await fixture(t),created=await f.store.createV2(f.parent,'crash synthetic'),context=await f.store.storageContext(created.workspaceId);
 const source=join(context.caseRoot,'05_发布暂存',randomUUID());await mkdir(source);await writeFile(join(source,'safety-report.json'),'{}');await writeFile(join(source,'案件材料索引.md'),'abc');
 const manifest=buildPublicationManifest({workspaceId:context.workspaceId,epochId:context.publication.epochId,releaseId:randomUUID(),
   entries:[{path:'safety-report.json',byteSize:2,digest:sha('{}')},{path:'案件材料索引.md',byteSize:3,digest:sha('abc')}],
   provenance:{sourcePlanDigest:sha('plan'),indexDigest:sha('abc'),reportDigest:sha('{}')}}),token=randomUUID();
 await killAt(t,f,{kind:'publication',phase,context,source,manifest,token});
 await withRegisteredCaseStorage(context,async broker=>{const storage=await PublicationGenerationStore.open(broker,context),head=await storage.resolveHead();
   try{assert.equal(head.sequence,phase==='after-activation'?1:0);await reconcilePublicationPendingV2(broker,context,storage,head);
     const ledger=await readLedger(broker,context.caseRoot);assert.equal(ledger.ok,true);
     assert.equal(ledger.rows.filter(row=>row.token===token&&row.state===(phase==='after-activation'?'committed':'abandoned')).length,1);
     if(phase==='after-activation')assert.equal((await storage.read(head.leaseId,'案件材料索引.md')).toString(),'abc');
   }finally{await storage.releaseHead(head.leaseId);}});
 await withRegisteredCaseStorage(context,async()=>{});
});
for(const phase of ['migration:reserved','migration:registered'])test(`WB05 actual process termination at ${phase} preserves source and explicit registration outcome`,{timeout:60000},async t=>{
 const f=await fixture(t),old=await f.store.create(f.parent,'legacy crash'),source=join(f.internal,old.workspaceId,'00_任务配置/current.json'),before=await readFile(source);
 f.store.activateProductStoragePolicy();const view=await inspectMigration(f.store,old.workspaceId),target=join(f.root,'target');await mkdir(target);
 const input={workspaceId:old.workspaceId,sourceDigest:view.sourceDigest,clientToken:randomUUID()};
 await killAt(t,f,{kind:'migration',phase,internal:f.internal,target,input,recovery:join(f.root,'recovery')});
 const intent=JSON.parse(await readFile(join(f.internal,'.migrations',input.clientToken,'intent.json')));
 assert.deepEqual(await readFile(source),before);await f.store.recover();
 if(phase==='migration:reserved')await assert.rejects(f.store.open(intent.targetWorkspaceId));
 else{assert.equal((await f.store.open(intent.targetWorkspaceId)).storageFormat,'activation-v2');
   const replay=await migrateLegacyWorkspace({store:f.store,installRoot:process.cwd(),recoveryRoot:join(f.root,'recovery')},input,target,new AbortController().signal);
   assert.equal(replay.receipt.operationId,intent.operationId);}
 assert.equal((await readdir(f.internal)).filter(name=>/^[a-f0-9-]{36}$/u.test(name)).length,2);
});
