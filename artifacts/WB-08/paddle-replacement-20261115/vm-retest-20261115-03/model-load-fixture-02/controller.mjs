// Independent diagnostic copy only. This file never invokes OCR or opens material.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,writeFileSync,readdirSync,realpathSync,lstatSync} from 'node:fs';
import {dirname,join,resolve,parse} from 'node:path';
import {fileURLToPath} from 'node:url';
import {waitForHostEvent} from './native-host-event-wait.mjs';

export const INSTALL=String.raw`C:\PaddleManual-20261115\Diagnostic-02\CaseRedactor-Paddle`;
const HERE=dirname(fileURLToPath(import.meta.url)),BASE=dirname(INSTALL),EVIDENCE=join(BASE,'evidence'),RECOVERY=join(EVIDENCE,'recovery');
const EXE=join(INSTALL,'DiagnosticHost.exe'),WORKER='python-core/desensitizer_core/mineru_worker.py',ORIGINAL='python-core/desensitizer_core/diagnostic_production_worker.py';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=(path,value)=>writeFileSync(path,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const manifest=()=>JSON.parse(readFileSync(join(HERE,'manifest.json'),'utf8').replace(/^\uFEFF/,''));

export function createDecoder(accept){let bytes=Buffer.alloc(0);return chunk=>{
 bytes=Buffer.concat([bytes,chunk]);
 while(bytes.length>=4){const length=bytes.readUInt32BE();assert.ok(length>=1&&length<=1048576,'INVALID_NATIVE_FRAME');
  if(bytes.length<4+length)return;
  const value=JSON.parse(bytes.subarray(4,4+length).toString('utf8'));accept(value);bytes=bytes.subarray(4+length);
 }
};}
export function initializationRequest(jobId){return {type:'request',method:'mineru.initialize',params:{},timeoutMs:180000,requestId:randomUUID(),jobId,caseId:randomUUID()};}
export function naturalWorkerExit(exited,events){return exited.treeReaped===true&&[0,2].includes(exited.exitCode)&&!events.some(e=>e.event==='failed');}

function fixedRoot(){
 assert.equal(process.platform,'win32');assert.ok(existsSync(INSTALL),'EXTRACT_SEPARATE_COPY_FIRST');
 assert.equal(realpathSync(INSTALL).toLowerCase(),INSTALL.toLowerCase(),'NO_ROOT_REDIRECTION');
 let path=INSTALL;while(path!==parse(path).root){assert.equal(lstatSync(path).isSymbolicLink(),false,'NO_REPARSE_ROOT');path=dirname(path);}
}
function verifyFixture(m){for(const [name,digest]of Object.entries(m.fixtureInputs))assert.equal(sha(readFileSync(join(HERE,name))),digest,'FIXTURE_INPUT_SHA:'+name);}
function verifyOriginal(m){for(const [name,digest]of Object.entries(m.originalTrustedInputs))assert.equal(sha(readFileSync(join(INSTALL,name))),digest,'ORIGINAL_INPUT_SHA:'+name);}
function nativeSession(){
 const child=spawn(EXE,[],{windowsHide:true,stdio:'pipe'}),events=[];let hostError='',closed=false,code=null,sessionFailure=null;
 let rejectFatal;const fatal=new Promise((_,reject)=>{rejectFatal=reject;});fatal.catch(()=>{});
 const fail=error=>{sessionFailure=error;rejectFatal(error);child.kill();};
 child.stdin.on('error',()=>{});child.stderr.on('data',bytes=>{try{assert.ok(hostError.length+bytes.length<1048576,'HOST_STDERR_LIMIT');hostError+=bytes.toString('utf8');}catch(error){fail(error);}});
 const push=createDecoder(value=>{events.push(value);assert.ok(events.length<=1024,'EVENT_LIMIT');});
 child.stdout.on('data',bytes=>{try{push(bytes);}catch(error){hostError+='\n'+error.message;fail(error);}});
 const done=new Promise((resolveDone,reject)=>{child.on('error',error=>{reject(error);fail(error);});child.on('close',value=>{closed=true;code=value;resolveDone(value);});});
 done.catch(()=>{});
 const send=value=>{const bytes=Buffer.from(JSON.stringify({protocolVersion:1,...value})),header=Buffer.alloc(4);header.writeUInt32BE(bytes.length);child.stdin.write(Buffer.concat([header,bytes]));};
 const wait=(name,timeoutMs=30000)=>waitForHostEvent({events,name,timeoutMs,pollMs:50,terminate:()=>child.kill(),failure:()=>sessionFailure});
 const finish=async()=>{const result=await Promise.race([fatal,done,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('HOST_EXIT_TIMEOUT')),30000);timer.unref();})]);return result;};
 return {child,events,done,send,wait,finish,get closed(){return closed;},get code(){return code;},get hostError(){return hostError;}};
}

export function prepare(){
 fixedRoot();const m=manifest();verifyFixture(m);verifyOriginal(m);
 assert.equal(existsSync(EVIDENCE),false,'EVIDENCE_EXISTS');assert.equal(existsSync(EXE),false,'DIAGNOSTIC_HOST_EXISTS');
 assert.equal(existsSync(join(INSTALL,ORIGINAL)),false,'ORIGINAL_WORKER_COPY_EXISTS');
 mkdirSync(EVIDENCE);mkdirSync(RECOVERY);
 // Replace only this new diagnostic copy's worker. Preserve its exact original bytes.
 writeFileSync(join(INSTALL,ORIGINAL),readFileSync(join(INSTALL,WORKER)),{flag:'wx'});
 writeFileSync(join(INSTALL,WORKER),readFileSync(join(HERE,'diagnostic_worker.py')));
 const trusted={...m.originalTrustedInputs,[WORKER]:m.fixtureInputs['diagnostic_worker.py'],[ORIGINAL]:m.originalTrustedInputs[WORKER]};
 const entries=Object.entries(trusted).map(([path,digest])=>`{"${path}","${digest}"}`).join(',');
 const integrity=join(EVIDENCE,'DiagnosticIntegrity.cs');
 writeFileSync(integrity,`namespace CaseRedactor{static class SidecarIntegrity{internal const string Engine="mineru";internal const string ModelRevision="${m.modelRevision}";internal static readonly System.Collections.Generic.Dictionary<string,string> Hashes=new System.Collections.Generic.Dictionary<string,string>{${entries}};}}\n`,{flag:'wx'});
 const compiler=join(process.env.SystemRoot??'C:\\Windows','Microsoft.NET/Framework64/v4.0.30319/csc.exe');
 const args=['/nologo','/optimize+','/codepage:65001','/target:exe','/platform:x64','/reference:System.Web.Extensions.dll',`/out:${EXE}`,join(HERE,'SidecarHost.cs'),integrity];
 const built=spawnSync(compiler,args,{windowsHide:true,encoding:'utf8'});
 writeFileSync(join(EVIDENCE,'compile.stdout.log'),built.stdout??'',{flag:'wx'});writeFileSync(join(EVIDENCE,'compile.stderr.log'),built.stderr??'',{flag:'wx'});
 assert.equal(built.error,undefined,'COMPILER_START_FAILED');assert.equal(built.status,0,'COMPILE_FAILED');
 json(join(EVIDENCE,'prepared.json'),{fixtureOnly:true,install:INSTALL,utc:new Date().toISOString(),originalPackageSha256:m.originalPackageSha256,
  hostSourceSha256:m.fixtureInputs['SidecarHost.cs'],workerSha256:trusted[WORKER],originalWorkerSha256:trusted[ORIGINAL],trusted,
  integritySourceSha256:sha(readFileSync(integrity)),compilerSha256:sha(readFileSync(compiler)),compilerArgs:args,diagnosticHostSha256:sha(readFileSync(EXE)),
  productionHostUnchanged:true,runtimeUnchanged:true,modelsExecuted:false,ocrExecuted:false});
 console.log(JSON.stringify({prepared:true,fixtureOnly:true,install:INSTALL,evidence:EVIDENCE}));
}

async function recover(){
 const h=nativeSession();try{h.send({type:'host.recover',installRoot:INSTALL,recoveryRoot:RECOVERY});const event=await h.wait('recovered',180000);assert.equal(await h.finish(),0);return {event,events:h.events};}
 finally{if(!h.closed)h.child.kill();await h.done.catch(()=>{});}
}
export async function run(){
 fixedRoot();const m=manifest();verifyFixture(m);
 const prepared=JSON.parse(readFileSync(join(EVIDENCE,'prepared.json'),'utf8'));
 assert.equal(sha(readFileSync(EXE)),prepared.diagnosticHostSha256,'DIAGNOSTIC_HOST_SHA');
 for(const [path,digest]of Object.entries(prepared.trusted))assert.equal(sha(readFileSync(join(INSTALL,path))),digest,'TRUSTED_INPUT_CHANGED:'+path);
 assert.equal(readdirSync(RECOVERY).length,0,'RECOVERY_NOT_EMPTY');
 assert.equal(existsSync(join(EVIDENCE,'run-started.json')),false,'RUN_ALREADY_STARTED');
 const jobId=randomUUID(),request=initializationRequest(jobId);
 json(join(EVIDENCE,'run-started.json'),{fixtureOnly:true,utc:new Date().toISOString(),jobId,request,install:INSTALL,ocrExecuted:false});
 const h=nativeSession(),report={fixtureOnly:true,businessAcceptance:false,ocrExecuted:false,materialInput:false,jobId,install:INSTALL,request,started:new Date().toISOString()};
 try{
  h.send({type:'host.prepare',installRoot:INSTALL,recoveryRoot:RECOVERY,jobId});report.prepared=await h.wait('prepared',180000);
  h.send({type:'host.run',jobId});report.workerStarted=await h.wait('started');h.send(request);
  report.workerExited=await h.wait('exited',210000);report.naturalWorkerExit=naturalWorkerExit(report.workerExited,h.events);
  h.send({type:'host.cleanup',jobId});report.cleanup=await h.wait('cleaned',180000);report.hostExitCode=await h.finish();
  assert.equal(report.hostExitCode,0);assert.equal(report.cleanup.runtimeAclRemoved,true);assert.equal(report.cleanup.profileDeleted,true);
  report.terminal=h.events.find(e=>e.type==='result'||e.type==='error')??null;
  report.diagnosticOutcome=report.terminal?.type==='result'?'MODEL_INITIALIZATION_SUCCEEDED_DIAGNOSTIC_ONLY':report.terminal?.error?.code??'NO_WORKER_TERMINAL';
 }catch(error){report.controllerError=error.message;}
 finally{
  if(!h.closed){h.child.kill();await h.done.catch(()=>{});}
  report.events=h.events;report.hostStderr=h.hostError;report.completed=new Date().toISOString();
  if(!report.cleanup){try{report.recovery=await recover();}catch(error){report.recoveryError=error.message;}}
  report.recoveryEntries=readdirSync(RECOVERY);report.privateStderr=join(RECOVERY+'.logs',jobId+'.stderr.log');report.privateStdout=join(RECOVERY+'.logs',jobId+'.stdout.log');
  json(join(EVIDENCE,'result.json'),report);
 }
 console.log(JSON.stringify({fixtureOnly:true,outcome:report.diagnosticOutcome??'CONTROLLER_FAILED',evidence:EVIDENCE,cleanup:!!report.cleanup,recovery:report.recovery?.event??null}));
 if(report.controllerError||report.recoveryError||report.recoveryEntries.length)process.exitCode=1;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 assert.equal(process.argv.length,3,'USE_prepare_OR_run_ONLY');
 if(process.argv[2]==='prepare')prepare();else if(process.argv[2]==='run')await run();else throw Error('USE_prepare_OR_run_ONLY');
}
