import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import { openSync, closeSync, existsSync, realpathSync } from 'node:fs';
import { resolve, join, relative, isAbsolute, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MineruService } from '../../desktop/electron/sidecar/mineru-service.ts';
import { NativeHostTransport } from '../../desktop/electron/sidecar/host-transport.ts';

const SCRIPT_ROOT=realpathSync(resolve(dirname(fileURLToPath(import.meta.url)),'../..'));
export function paddleServiceOptions(argv=process.argv.slice(2),repo=SCRIPT_ROOT) {
  const args={};for(let i=0;i<argv.length;i+=2){assert.ok(['--install','--out'].includes(argv[i])&&argv[i+1]&&!args[argv[i]],'EXPLICIT_INSTALL_AND_OUTPUT_REQUIRED');args[argv[i]]=argv[i+1];}
  assert.ok(args['--install']&&args['--out'],'EXPLICIT_INSTALL_AND_OUTPUT_REQUIRED');
  const root=resolve(repo,args['--install']),artifacts=resolve(repo,args['--out']);
  assert.ok(/^[\x20-\x7e]+$/.test(root),'ASCII_INSTALLATION_REQUIRED');
  assert.equal(realpathSync(root),realpathSync(repo),'RUN_SERVICE_FROM_ITS_OWN_ASCII_SOURCE_TREE');
  const part=relative(join(repo,'artifacts/WB-08/paddle-replacement-20261115/initialization'),artifacts);
  assert.ok(part&&!isAbsolute(part)&&part!=='..'&&!part.startsWith('..\\')&&!part.startsWith('../'),'NEW_PADDLE_EVIDENCE_REQUIRED');
  assert.equal(existsSync(artifacts),false,'OUTPUT_EXISTS');
  return {root,artifacts};
}
export async function runPaddleServiceAcceptance({root,artifacts}) {
root=realpathSync(root);assert.ok(/^[\x20-\x7e]+$/.test(root),'ASCII_INSTALLATION_REQUIRED');
// Static TS imports and NativePathBroker resolve from this same source/build tree.
// The packaged guest path is tested separately by tools/paddle/vm-smoke.ts.
assert.equal(root,SCRIPT_ROOT,'RUN_SERVICE_FROM_ITS_OWN_ASCII_SOURCE_TREE');
assert.equal(existsSync(artifacts),false,'OUTPUT_EXISTS');await mkdir(dirname(artifacts),{recursive:true});await mkdir(artifacts);
const lock=JSON.parse(await readFile(join(root,'references/paddle/runtime-lock.json'),'utf8'));
assert.match(lock.modelRevision,/^[0-9a-f]{64}$/);
const temporary=await mkdtemp(join(root,'.paddle-initialize-'));
const own=relative(root,temporary);assert.ok(!isAbsolute(own)&&/^\.paddle-initialize-[A-Za-z0-9]+$/.test(own));
const recovery=join(temporary,'中文恢复目录');await mkdir(recovery);
const evidence={task:'WB08-PADDLE-INITIALIZATION',status:'running',syntheticOnly:true,capturedAt:new Date().toISOString(),jobs:{},
  productionReady:false,scope:'Pinned local PaddleOCR CPU initialization; no document API or case input',
  limits:{processMemoryGiB:12,jobMemoryGiB:14,processes:2,cpuPercent:50}};
let service;
const sha=b=>createHash('sha256').update(b).digest('hex');
const sources=['desktop/electron/sidecar/mineru-service.ts','desktop/electron/sidecar/supervisor.ts',
    'desktop/electron/sidecar/host-transport.ts','desktop/electron/ipc/sidecar-codec.ts',
    'desktop/shared/sidecar-contract.ts','desktop/shared/ipc-contract.ts','desktop/native/SidecarHost.cs',
    'python-core/desensitizer_core/paddle_adapter.py','python-core/desensitizer_core/paddle_ocr.py',
    'python-core/desensitizer_core/mineru_worker.py','python-core/desensitizer_core/mineru_ocr.py',
    'tools/windows/build-mineru-host.mjs','tools/acceptance/run-mineru-service.mjs'];
async function sourceHashes(){return Object.fromEntries(await Promise.all(sources.map(async path=>[path,sha((await readFile(join(root,path),'utf8')).replace(/\r\n/g,'\n'))])));}
evidence.sourceSha256=await sourceHashes();
evidence.nativeBinarySha256=sha(await readFile(join(root,'out/native/MineruHost.exe')));
async function save(){await writeFile(join(artifacts,'mineru-service.json'),JSON.stringify(evidence,null,2)+'\n');}
function factory(events){return ()=>{const host=new NativeHostTransport(root,'mineru');
  host.on('message',event=>{events.push(event);if(event.type==='host')console.log(`Native: ${event.event}${event.event==='failed'?' '+event.code:event.event==='exited'?' exitCode='+event.exitCode:''}`);else if(event.type==='error')console.log(`Worker: ${event.error.code}`);});
  return host;};}
function osCleanup(events){
  const prepared=events.filter(e=>e.event==='prepared');
  for(const event of prepared){
    const mapping=`HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppContainer\\Mappings\\${event.sid}`;
    assert.equal(spawnSync('reg.exe',['query',mapping],{windowsHide:true,stdio:'ignore'}).status,1,'Profile remains');
  }
  for(const {pid} of events.filter(e=>e.event==='started')){
    const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',`if(Get-Process -Id ${pid} -ErrorAction SilentlyContinue){exit 1}else{exit 0}`],{windowsHide:true,stdio:'ignore'});
    assert.equal(result.status,0,'Worker remains alive');
  }
  const model=lock.files.find(row=>row.path.startsWith('models/')&&row.path.endsWith('.pdiparams'));
  assert.ok(model,'LOCKED_PADDLE_MODEL_REQUIRED');
  for(const file of ['python/python.exe',model.path]){
    const fd=openSync(join(root,'.runtime/paddleocr-cpu',file),'r');closeSync(fd);
  }
  return {workerExited:true,profileMappingAbsent:true,runtimeReadableAfterCleanup:true};
}
try{
  for(const mode of ['ready','cancel','timeout']){
    const events=[],progress=[],abort=new AbortController();const started=performance.now();
    evidence.lastAttempt={mode,events,progress};
    service=new MineruService(root,recovery,factory(events));await service.recover();
    console.log(`Starting ${mode}`);
    const work=service.initialize({timeoutMs:mode==='timeout'?1:300000},{signal:abort.signal,onProgress:(stage,percent)=>{
      progress.push({stage,percent});console.log(`${mode}: ${stage} ${percent}`);
      if(mode==='cancel'&&stage==='loading-model')abort.abort();
    }});
    if(mode==='ready'){
      const result=await work;
      assert.deepEqual(result,{engine:'mineru',state:'ready',device:'cpu',modelRevision:lock.modelRevision,productionReady:false});
      assert.deepEqual(progress.map(p=>p.stage),['starting','checking','loading-model','ready']);
    }else await assert.rejects(work,{code:mode==='cancel'?'CANCELLED':'TIMEOUT'});
    assert.ok(events.some(e=>e.event==='cleaned'&&e.runtimeAclRemoved&&e.profileDeleted));
    assert.deepEqual(await readdir(recovery),[]);
    const cleanup=osCleanup(events);
    await service.recover();await service.recover();await service.close();
    evidence.jobs[mode]={passed:true,durationMs:Math.round(performance.now()-started),progress,cleanup,
      journalAbsent:true,recoveryIdempotent:true,events};await save();console.log(`${mode}: passed`);
  }
  evidence.lockSha256=sha(await readFile(join(root,'references/paddle/runtime-lock.json')));
  assert.deepEqual(await sourceHashes(),evidence.sourceSha256,'Sources changed during acceptance');
  assert.equal(sha(await readFile(join(root,'out/native/MineruHost.exe'))),evidence.nativeBinarySha256,'Binary changed during acceptance');
  delete evidence.lastAttempt;
  evidence.status='passed';
}catch(error){evidence.status='failed';evidence.failureCode=error?.code??'ACCEPTANCE_FAILED';await save();throw error;}
finally{
  await service?.close();
  // Preserve failed recovery evidence; only remove this exact owned test root after success.
  if(evidence.status==='passed'){await rm(temporary,{recursive:true,force:true});evidence.temporaryRemoved=true;}
  await save();
}
console.log('PaddleOCR service acceptance passed.');
}
if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url))await runPaddleServiceAcceptance(paddleServiceOptions());
