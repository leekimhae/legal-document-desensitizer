// Compile the production host against a synthetic worker and a small Python-only
// fixture. No production override argument or model access is introduced.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, readdirSync, existsSync, realpathSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { waitForHostEvent } from './native-host-event-wait.mjs';
export function nativeFixtureOptions(argv=process.argv.slice(2),repo=realpathSync(resolve('.'))) {
 const args={};for(let i=0;i<argv.length;i+=2){assert.ok(['--out','--temp-base'].includes(argv[i])&&argv[i+1]&&!args[argv[i]],'OUTPUT_REQUIRED: --out NEW_PADDLE_EVIDENCE [--temp-base ASCII_DIRECTORY]');args[argv[i]]=argv[i+1];}
 assert.ok(args['--out'],'OUTPUT_REQUIRED');
 const outputRoot=resolve(repo,args['--out']),allowed=join(repo,'artifacts/WB-08/paddle-replacement-20261115/native-fixture'),part=relative(allowed,outputRoot);
 assert.ok(part&&!isAbsolute(part)&&part!=='..'&&!part.startsWith('..\\')&&!part.startsWith('../'),'NEW_PADDLE_EVIDENCE_REQUIRED');
 assert.equal(existsSync(outputRoot),false,'OUTPUT_EXISTS');
 const temporaryBase=resolve(args['--temp-base']??join(process.env.PUBLIC??'C:\\Users\\Public','Documents'));
 assert.ok(/^[\x20-\x7e]+$/.test(temporaryBase),'ASCII_TEMPORARY_ROOT_REQUIRED');
 return {repo,outputRoot,temporaryBase};
}
export async function runNativeTreeFixture({repo,outputRoot,temporaryBase}) {
mkdirSync(temporaryBase,{recursive:true});const owned=mkdtempSync(join(temporaryBase,'paddle-native-tree-'));
const root=join(owned,'install'),recovery=join(owned,'recovery');
mkdirSync(recovery,{recursive:true});
mkdirSync(dirname(outputRoot),{recursive:true});mkdirSync(outputRoot);
const python=join(root,'.runtime/paddleocr-cpu/python');mkdirSync(python,{recursive:true});
// The synthetic probe needs only the carried standard-library interpreter.
// Production Paddle packages/models are neither copied nor imported here.
for(const entry of readdirSync(join(repo,'.runtime/python'),{withFileTypes:true})){
 assert.equal(entry.isSymbolicLink(),false);assert.ok(entry.isFile(),'STANDARD_LIBRARY_FIXTURE_MUST_BE_FLAT');
 copyFileSync(join(repo,'.runtime/python',entry.name),join(python,entry.name));
}
const hash=b=>createHash('sha256').update(b).digest('hex');
const entries=readdirSync(python).map(name=>{const b=readFileSync(join(python,name));return {path:`python/${name}`,bytes:b.length,sha256:hash(b)};});
const lock='references/paddle/runtime-lock.json',worker='python-core/desensitizer_core/mineru_worker.py';
mkdirSync(resolve(root,lock,'..'),{recursive:true});mkdirSync(resolve(root,worker,'..'),{recursive:true});
writeFileSync(join(root,lock),JSON.stringify({modelRevision:'0'.repeat(64),files:entries}));
writeFileSync(join(root,worker),String.raw`import os,sys,json,subprocess,time,struct,ctypes,socket
from pathlib import Path
def exact(n):
 b=b''
 while len(b)<n:
  x=sys.stdin.buffer.read(n-len(b))
  if not x: raise RuntimeError()
  b+=x
 return b
request=json.loads(exact(struct.unpack('>I',exact(4))[0]))
mode={'1':'terminate','2':'parent-eof','3':'host-kill','4':'bad-header','5':'bad-type'}[request['requestId'][0]]
ancestor=Path(__file__).absolute().parents[3]
boundary={}
try: ancestor.stat();boundary['metadataDenied']=False
except PermissionError: boundary['metadataDenied']=True
try: os.listdir(ancestor);boundary['listingDenied']=False
except PermissionError: boundary['listingDenied']=True
try: (ancestor/'t042-native-ungranted-secret.txt').read_bytes();boundary['ungrantedReadDenied']=False
except PermissionError: boundary['ungrantedReadDenied']=True
try:
 with open(__file__,'r+b'): boundary['runtimeWriteDenied']=False
except PermissionError: boundary['runtimeWriteDenied']=True
try:
 with socket.socket() as s: s.settimeout(2);s.connect(('1.1.1.1',443));boundary['networkDenied']=False
except OSError as e: boundary['networkDenied']=getattr(e,'winerror',None)==10013
Path('boundary.json').write_text(json.dumps(boundary))
kernel=ctypes.WinDLL('kernel32',use_last_error=True)
kernel.QueryInformationJobObject.argtypes=[ctypes.c_void_p,ctypes.c_int,ctypes.c_void_p,ctypes.c_ulong,ctypes.c_void_p]
info=ctypes.create_string_buffer(144);cpu=ctypes.create_string_buffer(8)
if not kernel.QueryInformationJobObject(None,9,info,144,None): raise OSError(ctypes.get_last_error())
if not kernel.QueryInformationJobObject(None,15,cpu,8,None): raise OSError(ctypes.get_last_error())
process_bytes,job_bytes=struct.unpack_from('<QQ',info.raw,112)
limits={'processMemoryGiB':process_bytes//2**30,'jobMemoryGiB':job_bytes//2**30,'processes':struct.unpack_from('<I',info.raw,40)[0],'cpuPercent':struct.unpack_from('<I',cpu.raw,4)[0]//100}
Path('limits.json').write_text(json.dumps(limits))
child=subprocess.Popen([sys.executable,'-I','-B','-c','import time;time.sleep(120)'],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
Path('pids.json').write_text(json.dumps([os.getpid(),child.pid]))
if mode=='bad-header': os.write(1,b'raw-secret-sentinel')
elif mode=='bad-type':
 b=json.dumps({'protocolVersion':1,'type':'secret','content':'secret-sentinel'}).encode();os.write(1,struct.pack('>I',len(b))+b)
time.sleep(120)
`);
const trusted=[lock,worker].map(p=>`{"${p}","${hash(readFileSync(join(root,p)))}"}`);
writeFileSync(join(root,'Integrity.cs'),`namespace CaseRedactor{static class SidecarIntegrity{internal const string Engine="mineru";internal const string ModelRevision="${'0'.repeat(64)}";internal static readonly System.Collections.Generic.Dictionary<string,string> Hashes=new System.Collections.Generic.Dictionary<string,string>{${trusted.join(',')}};}}`);
writeFileSync(join(root,'Folder.cs'),`using System;using System.Runtime.InteropServices;class Folder{[DllImport("userenv.dll",CharSet=CharSet.Unicode)]static extern int GetAppContainerFolderPath(string sid,out IntPtr path);static int Main(string[]args){IntPtr p;int h=GetAppContainerFolderPath(args[0],out p);if(h<0)return 1;try{Console.Write(Marshal.PtrToStringUni(p));}finally{Marshal.FreeCoTaskMem(p);}return 0;}}`);
const compiler=join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
for(const [name,files] of [['MineruHost',[join(repo,'desktop/native/SidecarHost.cs'),join(root,'Integrity.cs')]],['Folder',[join(root,'Folder.cs')]]]){
  const built=spawnSync(compiler,['/nologo','/optimize+','/codepage:65001','/platform:x64','/reference:System.Web.Extensions.dll',`/out:${join(root,name+'.exe')}`,...files],{windowsHide:true,encoding:'utf8'});
  assert.equal(built.status,0,built.stdout+built.stderr);
}
writeFileSync(join(owned,'t042-native-ungranted-secret.txt'),'UNGRANTED_SYNTHETIC_CONTENT',{flag:'wx'});
const rows=[],sourceSha256=Object.fromEntries(['desktop/native/SidecarHost.cs','tools/acceptance/run-mineru-native-tree.mjs','tools/acceptance/native-host-event-wait.mjs'].map(p=>[p,hash(readFileSync(join(repo,p),'utf8').replace(/\r\n/g,'\n'))]));
function save(){writeFileSync(join(outputRoot,'native-tree.json'),JSON.stringify({task:'WB08-PADDLE-NATIVE-FIXTURE',status:rows.length===5?'passed':'running',syntheticOnly:true,fixtureRoot:root,sourceSha256,rows},null,2)+'\n');}
function host(){
 const child=spawn(join(root,'MineruHost.exe'),[],{windowsHide:true,stdio:'pipe'});let bytes=Buffer.alloc(0),errors='';const events=[];
 child.stdin.on('error',()=>{});child.stderr.on('data',x=>errors+=x);
 child.stdout.on('data',chunk=>{bytes=Buffer.concat([bytes,chunk]);while(bytes.length>=4&&bytes.length>=bytes.readUInt32BE()+4){const n=bytes.readUInt32BE();assert.ok(n<=1048576);events.push(JSON.parse(bytes.subarray(4,4+n)));bytes=bytes.subarray(4+n);}});
 const done=new Promise((res,rej)=>{child.on('error',rej);child.on('close',code=>{assert.equal(errors,'');res(code);});});
 function send(d){const b=Buffer.from(JSON.stringify({protocolVersion:1,...d})),h=Buffer.alloc(4);h.writeUInt32BE(b.length);child.stdin.write(Buffer.concat([h,b]));}
 function wait(name){return waitForHostEvent({events,name,timeoutMs:30000,pollMs:50,terminate:()=>child.kill()});}
 return {child,events,done,send,wait};
}
async function recover(){const h=host();h.send({type:'host.recover',installRoot:root,recoveryRoot:recovery});await h.wait('recovered');assert.equal(await h.done,0);return h.events.find(e=>e.event==='recovered').jobs;}
save();
await recover();
for(const [index,mode] of ['terminate','parent-eof','host-kill','bad-header','bad-type'].entries()){
 const h=host(),jobId=randomUUID();let prepared;
 try{
  h.send({type:'host.prepare',installRoot:root,recoveryRoot:recovery,jobId});prepared=await h.wait('prepared');
  const folder=spawnSync(join(root,'Folder.exe'),[prepared.sid],{windowsHide:true,encoding:'utf8'});assert.equal(folder.status,0);const work=join(folder.stdout,'Temp');
  h.send({type:'host.run',jobId});await h.wait('started');
  h.send({type:'request',method:'mineru.initialize',params:{},timeoutMs:30000,requestId:`${index+1}1111111-1111-4111-8111-111111111111`,jobId,caseId:randomUUID()});
  for(let i=0;i<300&&!existsSync(join(work,'pids.json'));i++)await new Promise(r=>setTimeout(r,50));
  const pids=JSON.parse(readFileSync(join(work,'pids.json'),'utf8')),boundary=JSON.parse(readFileSync(join(work,'boundary.json'),'utf8'));
  assert.equal(pids.length,2);assert.deepEqual(boundary,{metadataDenied:true,listingDenied:true,ungrantedReadDenied:true,runtimeWriteDenied:true,networkDenied:true});
  const jobLimits=JSON.parse(readFileSync(join(work,'limits.json'),'utf8'));
  assert.deepEqual(jobLimits,{processMemoryGiB:12,jobMemoryGiB:14,processes:2,cpuPercent:50});
  const crash=['parent-eof','host-kill'].includes(mode);
  if(mode==='parent-eof')h.child.stdin.end();else if(mode==='host-kill')h.child.kill();else if(mode==='terminate')h.send({type:'host.terminate',jobId});else await h.wait('failed');
  if(!crash){await h.wait('exited');h.send({type:'host.cleanup',jobId});await h.wait('cleaned');}
  await h.done;
  for(const pid of pids){let alive=true;for(let i=0;i<100&&alive;i++){try{process.kill(pid,0);}catch(e){if(e.code==='ESRCH')alive=false;else throw e;}if(alive)await new Promise(r=>setTimeout(r,50));}assert.equal(alive,false);}
  const recoveredJobs=await recover();assert.equal(recoveredJobs,crash?1:0);assert.deepEqual(readdirSync(recovery),[]);
  assert.equal(spawnSync('reg.exe',['query',`HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppContainer\\Mappings\\${prepared.sid}`],{windowsHide:true,stdio:'ignore'}).status,1);
  assert.equal(existsSync(folder.stdout),false,'Profile storage remains');assert.ok(!JSON.stringify(h.events).includes('secret-sentinel'));
  rows.push({mode,passed:true,pids,boundary,jobLimits,parentAndChildDead:true,journalAbsent:true,profileAbsent:true,recoveredJobs,events:h.events});save();console.log(`${mode}: passed`);
 }finally{if(h.child.exitCode===null)h.child.kill();await h.done;if(prepared)await recover();}
}
save();
}
if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url))await runNativeTreeFixture(nativeFixtureOptions());
