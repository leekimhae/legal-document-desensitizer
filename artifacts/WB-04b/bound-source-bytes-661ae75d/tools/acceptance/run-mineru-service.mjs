import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import { openSync, closeSync } from 'node:fs';
import { resolve, join, relative, isAbsolute } from 'node:path';
import { MineruService } from '../../desktop/electron/sidecar/mineru-service.ts';
import { NativeHostTransport } from '../../desktop/electron/sidecar/host-transport.ts';

const root=resolve('.'),artifacts=join(root,'artifacts/T04.2');await mkdir(artifacts,{recursive:true});
const temporary=await mkdtemp(join(root,'.t04.2-service-'));
const own=relative(root,temporary);assert.ok(!isAbsolute(own)&&/^\.t04\.2-service-[A-Za-z0-9]+$/.test(own));
const recovery=join(temporary,'中文恢复目录');await mkdir(recovery);
const evidence={task:'T04.2',status:'running',syntheticOnly:true,capturedAt:new Date().toISOString(),jobs:{},
  productionReady:false,scope:'Real pinned CPU model and MinerUClient initialization; no document API or case input',
  limits:{processMemoryGiB:12,jobMemoryGiB:14,processes:2,cpuPercent:50}};
let service;
const sha=b=>createHash('sha256').update(b).digest('hex');
const sources=['desktop/electron/sidecar/mineru-service.ts','desktop/electron/sidecar/supervisor.ts',
    'desktop/electron/sidecar/host-transport.ts','desktop/electron/ipc/sidecar-codec.ts',
    'desktop/shared/sidecar-contract.ts','desktop/shared/ipc-contract.ts','desktop/native/SidecarHost.cs',
    'python-core/desensitizer_core/mineru_adapter.py','python-core/desensitizer_core/mineru_worker.py',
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
  for(const file of ['python/python.exe','models/model.safetensors']){
    const fd=openSync(join(root,'.runtime/mineru-3.4.5-cpu',file),'r');closeSync(fd);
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
      assert.deepEqual(result,{engine:'mineru',state:'ready',device:'cpu',modelRevision:'bff20d4ae2bf202df9f45284b4d43681555a97ed',productionReady:false});
      assert.deepEqual(progress.map(p=>p.stage),['starting','checking','loading-model','ready']);
    }else await assert.rejects(work,{code:mode==='cancel'?'CANCELLED':'TIMEOUT'});
    assert.ok(events.some(e=>e.event==='cleaned'&&e.runtimeAclRemoved&&e.profileDeleted));
    assert.deepEqual(await readdir(recovery),[]);
    const cleanup=osCleanup(events);
    await service.recover();await service.recover();await service.close();
    evidence.jobs[mode]={passed:true,durationMs:Math.round(performance.now()-started),progress,cleanup,
      journalAbsent:true,recoveryIdempotent:true,events};await save();console.log(`${mode}: passed`);
  }
  evidence.lockSha256=sha(await readFile(join(root,'references/mineru/runtime-lock.json')));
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
console.log('MinerU service acceptance passed.');
