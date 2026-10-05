import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,readFile,writeFile,readdir,rm,cp,lstat} from 'node:fs/promises';
import {join,resolve,relative} from 'node:path';
import {WorkspaceStore} from '../../desktop/electron/workspace/workspace-store.ts';
import {importSelected} from '../../desktop/electron/import/import-store.ts';
import {MineruOcrService} from '../../desktop/electron/sidecar/mineru-ocr-service.ts';
import {NativeHostTransport} from '../../desktop/electron/sidecar/host-transport.ts';
const root=resolve('.'),art=join(root,'artifacts/T04.3'),sha=b=>createHash('sha256').update(b).digest('hex');
await mkdir(art,{recursive:true});
const temporary=await mkdtemp(join(root,'.t04.3-ocr-'));
assert.match(relative(root,temporary),/^\.t04\.3-ocr-[A-Za-z0-9]+$/);
const internal=join(temporary,'内部'),publication=join(temporary,'发布');await mkdir(internal);await mkdir(publication);
const sources=['desktop/shared/ocr-contract.ts','desktop/shared/sidecar-contract.ts','desktop/electron/ipc/sidecar-codec.ts','desktop/electron/sidecar/mineru-ocr-service.ts',
 'desktop/native/SidecarHost.cs','tools/windows/build-mineru-host.mjs','python-core/desensitizer_core/mineru_ocr.py','python-core/desensitizer_core/mineru_worker.py','python-core/desensitizer_core/mineru_adapter.py','references/mineru/ocr-policy.json','tools/acceptance/run-mineru-ocr.mjs'];
async function hashes(){return Object.fromEntries(await Promise.all(sources.map(async f=>[f,sha((await readFile(f,'utf8')).replace(/\r\n/g,'\n'))])));}
const evidence={task:'T04.3',status:'running',syntheticOnly:true,productionReady:false,capturedAt:new Date().toISOString(),sourceSha256:await hashes(),nativeBinarySha256:sha(await readFile('out/native/MineruHost.exe')),jobs:{}};
const save=()=>writeFile(join(art,'ocr-acceptance.json'),JSON.stringify(evidence,null,2)+'\n');
let service,events=[];
const emit=NativeHostTransport.prototype.emit;
NativeHostTransport.prototype.emit=function(name,...args){if(name==='message'){events.push(args[0]);if(args[0].event)console.log('Native:',args[0].event);}return emit.call(this,name,...args);};
function osClean(){
 for(const e of events.filter(e=>e.event==='prepared'))assert.equal(spawnSync('reg.exe',['query',`HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppContainer\\Mappings\\${e.sid}`],{windowsHide:true,stdio:'ignore'}).status,1);
 for(const e of events.filter(e=>e.event==='started')){assert.ok(Number.isSafeInteger(e.pid));assert.equal(spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',`if(Get-Process -Id ${e.pid} -ErrorAction SilentlyContinue){exit 1}else{exit 0}`],{windowsHide:true,stdio:'ignore'}).status,0);}
 return {workerExited:true,profileMappingAbsent:true};
}
function overlap(a,b){const area=r=>(r[2]-r[0])*(r[3]-r[1]);const i=Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]));return i/(area(a)+area(b)-i);}
async function noLinks(path){const info=await lstat(path);assert.ok(!info.isSymbolicLink());if(info.isDirectory())for(const name of await readdir(path))await noLinks(join(path,name));}
try{
 const store=new WorkspaceStore(internal,'0.1.0'),workspace=await store.create(publication,'T04.3 合成 OCR 验收'),caseRoot=join(internal,workspace.workspaceId);
 const imported=await importSelected(store,workspace.workspaceId,[join(root,'tests/fixtures/T04.3/synthetic-scan.pdf'),join(root,'tests/fixtures/T03.4/text-short.pdf')]);
 assert.equal(imported.documents.length,2);assert.deepEqual(imported.lastBatch.rejected,[]);
 const allowed=JSON.parse(await readFile('references/mineru/ocr-policy.json','utf8')).allowedSourceSha256[0];
 const material=imported.documents.find(d=>d.sha256===allowed);
 assert.ok(material);
 service=new MineruOcrService(store);await service.recover();
 const other=imported.documents.find(d=>d.materialId!==material.materialId);
 await assert.rejects(service.convert({workspaceId:workspace.workspaceId,materialId:other.materialId}),{code:'FORBIDDEN'});
 evidence.unlistedInputRejected=true;
 for(const mode of ['ready','cancel','timeout']){
  events=[];const progress=[],abort=new AbortController(),started=performance.now();
  const before=await readdir(join(caseRoot,'02_解析中间产物'));
  console.log('Starting',mode);evidence.lastAttempt={mode,progress,events};await save();
  const work=service.convert({workspaceId:workspace.workspaceId,materialId:material.materialId,timeoutMs:mode==='timeout'?1:840000},{signal:abort.signal,onProgress:(stage,percent)=>{
   progress.push({stage,percent});console.log(mode,stage,percent);if(mode==='cancel'&&stage==='recognizing')abort.abort();
  }});
  if(mode==='ready'){
   const result=await work;assert.equal(result.state,'ocr-complete');assert.equal(result.pageCount,2);assert.equal(result.productionReady,false);
   const output=join(caseRoot,'02_解析中间产物',result.jobId),doc=JSON.parse(await readFile(join(output,'ocr.json'),'utf8'));
   assert.equal(JSON.parse(await readFile(join(output,'ocr-complete.json'),'utf8')).result.sha256,result.sha256);
   await cp(output,join(art,'output'),{recursive:true});
   const expected=JSON.parse(await readFile('tests/fixtures/T04.3/expected.json','utf8'));
   const checks=expected.regions.map(r=>{
    const p=doc.pages[r.page-1],box=r.bbox.map((v,i)=>v*(i%2?p.height/800:p.width/600));
    const matches=doc.blocks.filter(b=>b.page===r.page&&b.kind===r.kind&&(!r.contains||(b.text+(b.html??'')).includes(r.contains)));
    const best=Math.max(0,...matches.map(b=>overlap(b.bbox,box)));assert.ok(best>(r.kind==='paragraph'?.15:.55),`Region ${r.page}/${r.kind} not matched: ${best}`);
    return {page:r.page,kind:r.kind,intersectionOverUnion:best,contentMatched:!!matches.length};
   });
   evidence.regions=checks;evidence.result=result;
  }else{
   await assert.rejects(work,{code:mode==='cancel'?'CANCELLED':'TIMEOUT'});
   const created=(await readdir(join(caseRoot,'02_解析中间产物'))).filter(n=>!before.includes(n));assert.equal(created.length,1);
   assert.ok(!(await readdir(join(caseRoot,'02_解析中间产物',created[0]))).includes('ocr-complete.json'));
  }
  assert.ok(events.some(e=>e.event==='cleaned'&&e.runtimeAclRemoved&&e.profileDeleted));
  assert.deepEqual(await readdir(join(internal,'.mineru-runtime')),[]);assert.deepEqual(await readdir(join(caseRoot,'04_审计与恢复')),[]);
  const cleanup=osClean();await service.recover();await service.recover();
  evidence.jobs[mode]={passed:true,durationMs:Math.round(performance.now()-started),progress,cleanup,journalAbsent:true,recoveryIdempotent:true,events};await save();console.log(mode,'passed');
 }
 assert.deepEqual(await hashes(),evidence.sourceSha256);assert.equal(sha(await readFile('out/native/MineruHost.exe')),evidence.nativeBinarySha256);
 evidence.status='passed';delete evidence.lastAttempt;
}catch(error){evidence.status='failed';evidence.failureCode=error?.code??'ACCEPTANCE_FAILED';console.error(error);process.exitCode=1;}
finally{
 await service?.close();NativeHostTransport.prototype.emit=emit;
 if(evidence.status==='passed'){await noLinks(temporary);await rm(temporary,{recursive:true,force:true});evidence.temporaryRemoved=true;}
 await save();
}
