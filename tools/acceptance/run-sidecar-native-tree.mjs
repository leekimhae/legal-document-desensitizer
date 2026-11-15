// A synthetic installation uses an explicitly compiled probe hash. Product host
// code is identical; no override switch or arbitrary worker path exists in it.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
const repo=resolve('.'), root=join(repo,'.runtime/t032-native-fixture'), evidence=[];
const hash=value=>createHash('sha256').update(value).digest('hex');
const sources=['desktop/native/SidecarHost.cs','tools/acceptance/run-sidecar-native-tree.mjs','tests/product/sidecar-native-acceptance-contract.test.mjs'];
const sourceSha256=Object.fromEntries(sources.map(p=>[p,hash(readFileSync(join(repo,p),'utf8').replace(/\r\n/g,'\n'))]));
mkdirSync(root,{recursive:true});
for(const tree of ['.runtime/python','.runtime/markitdown-0.1.7'])if(!existsSync(join(root,tree)))cpSync(join(repo,tree),join(root,tree),{recursive:true});
const files=['references/runtime/python-3.12.10-embed-amd64.files.json','references/markitdown/runtime-lock.json','python-core/desensitizer_core/markitdown_runtime.py','python-core/desensitizer_core/markitdown_adapter.py'];
for(const file of files){mkdirSync(join(root,file,'..'),{recursive:true});cpSync(join(repo,file),join(root,file));}
const worker='python-core/desensitizer_core/sidecar_worker.py';
writeFileSync(join(root,worker),String.raw`import os,sys,json,subprocess,time,struct,ctypes,socket
from pathlib import Path
mode=Path('mode').read_text()
ancestor=Path(__file__).absolute().parents[3]
boundary={}
try: ancestor.stat();boundary['metadataDenied']=False
except PermissionError: boundary['metadataDenied']=True
try: os.listdir(ancestor);boundary['listingDenied']=False
except PermissionError: boundary['listingDenied']=True
try: (ancestor/'t032-native-ungranted-secret.txt').read_bytes();boundary['ungrantedReadDenied']=False
except PermissionError: boundary['ungrantedReadDenied']=True
Path('boundary.json').write_text(json.dumps(boundary))
child=subprocess.Popen([sys.executable,'-I','-B','-c','import time;time.sleep(120)'],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
Path('pids.json').write_text(json.dumps([os.getpid(),child.pid]))
if mode=='bad-header':
 sys.stdout.buffer.write(b'raw-secret-sentinel');sys.stdout.buffer.flush()
elif mode=='bad-type':
 b=json.dumps({'protocolVersion':1,'type':'diagnostic','secret':'secret-sentinel'}).encode();sys.stdout.buffer.write(struct.pack('>I',len(b))+b);sys.stdout.buffer.flush()
else:
 os.write(2,b'secret-sentinel-stderr')
time.sleep(120)
`);
files.push(worker);const hashes=files.map(p=>`{"${p}","${createHash('sha256').update(readFileSync(join(root,p))).digest('hex')}"}`);
writeFileSync(join(root,'Integrity.cs'),`namespace CaseRedactor{static class SidecarIntegrity{internal const string Engine="markitdown";internal const string ModelRevision="${'a'.repeat(64)}";internal static readonly System.Collections.Generic.Dictionary<string,string> Hashes=new System.Collections.Generic.Dictionary<string,string>{${hashes.join(',')}};}}`);
const compiler=join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
const build=spawnSync(compiler,['/nologo','/optimize+','/codepage:65001','/platform:x64','/reference:System.Web.Extensions.dll',`/out:${join(root,'SidecarHost.exe')}`,join(repo,'desktop/native/SidecarHost.cs'),join(root,'Integrity.cs')],{encoding:'utf8',windowsHide:true});assert.equal(build.status,0,build.stdout);
const generatedSha256={probe:hash(readFileSync(join(root,worker))),integrity:hash(readFileSync(join(root,'Integrity.cs'))),binary:hash(readFileSync(join(root,'SidecarHost.exe')))};
function save(){mkdirSync(join(repo,'artifacts/T03.2'),{recursive:true});writeFileSync(join(repo,'artifacts/T03.2/native-tree-acceptance.json'),JSON.stringify({schemaVersion:1,task:'T03.2',passed:evidence.length===5,probeOnly:true,sourceSha256,generatedSha256,evidence},null,2));}
const recovery=join(root,'recovery');mkdirSync(recovery,{recursive:true});
writeFileSync(join(root,'../t032-native-ungranted-secret.txt'),'UNGRANTED_SYNTHETIC_CONTENT');
function host(){
 const p=spawn(join(root,'SidecarHost.exe'),[],{windowsHide:true,stdio:['pipe','pipe','pipe']});let b=Buffer.alloc(0),err='';const events=[];p.stdin.on('error',()=>{});p.stderr.on('data',x=>err+=x);p.stdout.on('data',x=>{b=Buffer.concat([b,x]);while(b.length>=4&&b.length>=b.readUInt32BE()+4){let n=b.readUInt32BE();assert.ok(n<=1048576);events.push(JSON.parse(b.subarray(4,4+n)));b=b.subarray(4+n);}});const done=new Promise((r,j)=>{p.on('error',j);p.on('close',code=>{assert.equal(err,'');r(code);});});
 function send(d){let x=Buffer.from(JSON.stringify({protocolVersion:1,...d})),h=Buffer.alloc(4);h.writeUInt32BE(x.length);p.stdin.write(Buffer.concat([h,x]));}
 async function wait(name){for(let i=0;i<900;i++){let e=events.find(x=>x.event===name);if(e)return e;if(name!=='failed'&&name!=='cleaned'&&events.some(x=>x.event==='failed'))throw Error(JSON.stringify(events));await new Promise(r=>setTimeout(r,100));}p.kill();throw Error(`timeout ${name} ${JSON.stringify(events)}`);}
 return{p,events,done,send,wait};
}
async function recover(){let h=host();h.send({type:'host.recover',installRoot:root,recoveryRoot:recovery});await h.wait('recovered');assert.equal(await h.done,0);return h.events;}
async function acl(path,sid,remove=false){const p=spawn('icacls.exe',[path,remove?'/remove:g':'/grant',remove?`*${sid}`:`*${sid}:(OI)(CI)(M)`],{windowsHide:true,stdio:'ignore'});assert.equal(await new Promise(r=>p.on('close',r)),0);}
await recover();
for(const mode of ['terminate','parent-eof','host-kill','bad-header','bad-type']){
 const work=join(root,'work-'+randomUUID());mkdirSync(work);writeFileSync(join(work,'mode'),mode);
 const h=host(),jobId=randomUUID();h.send({type:'host.prepare',installRoot:root,recoveryRoot:recovery,jobId});let prepared=await h.wait('prepared');await acl(work,prepared.sid);
 try{h.send({type:'host.run',jobId,workingDirectory:work});await h.wait('started');for(let i=0;i<200&&!existsSync(join(work,'pids.json'));i++)await new Promise(r=>setTimeout(r,50));let pids=JSON.parse(readFileSync(join(work,'pids.json'),'utf8'));assert.equal(pids.length,2);
 const boundary=JSON.parse(readFileSync(join(work,'boundary.json'),'utf8'));assert.deepEqual(boundary,{metadataDenied:true,listingDenied:true,ungrantedReadDenied:true});
 if(mode==='parent-eof')h.p.stdin.end();else if(mode==='host-kill')h.p.kill();else if(mode==='terminate')h.send({type:'host.terminate',jobId});else await h.wait('failed');
 if(mode!=='parent-eof'&&mode!=='host-kill'){for(let i=0;i<100&&!h.events.some(x=>x.event==='exited');i++)await new Promise(r=>setTimeout(r,50));assert.ok(h.events.some(x=>x.event==='exited'&&x.treeReaped));await acl(work,prepared.sid,true);h.send({type:'host.cleanup',jobId});await h.wait('cleaned');}
 await h.done;
 for(const pid of pids){let alive=true;for(let i=0;i<100&&alive;i++){try{process.kill(pid,0);}catch(e){if(e.code==='ESRCH')alive=false;else throw e;}if(alive)await new Promise(r=>setTimeout(r,50));}assert.equal(alive,false,`descendant ${pid} survived ${mode}`);}
 await acl(work,prepared.sid,true);const recovered=await recover();assert.equal(readdirSync(recovery).length,0);assert.ok(!JSON.stringify(h.events).includes('secret-sentinel'));
 const registry=`Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppContainer\\Mappings\\${prepared.sid}`;
 const inspect=spawnSync('reg.exe',['query',`HKCU\\${registry}`],{windowsHide:true,stdio:'ignore'});assert.equal(inspect.status,1,'AppContainer profile registry mapping remains');
 evidence.push({mode,passed:true,pids,checks:{parentAndChildDead:true,journalAbsent:true,profileMappingAbsent:true,stdoutSecretAbsent:true,...boundary,cleanupAcknowledged:mode==='parent-eof'||mode==='host-kill'?false:h.events.some(x=>x.event==='cleaned'),recoveredJobs:recovered.find(x=>x.event==='recovered').jobs},events:h.events,recovery:recovered});save();console.log(`${mode}: passed`);
 }finally{if(h.p.exitCode===null)h.p.kill();await acl(work,prepared.sid,true);}
}
save();
