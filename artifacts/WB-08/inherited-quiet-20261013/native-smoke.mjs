import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync, rmSync, realpathSync, lstatSync } from 'node:fs';
import { resolve, join, relative, isAbsolute } from 'node:path';
import { randomUUID } from 'node:crypto';
const root=resolve('.');const evidence=resolve('artifacts/WB-08/inherited-quiet-20261013');
const runId=randomUUID();const owned=join(evidence,`owned-native-${runId}`);mkdirSync(owned);
const recovery=join(owned,'recovery');const working=join(owned,'work');mkdirSync(recovery);mkdirSync(working);
const jobId=randomUUID();const events=[];const started=Date.now();let sid=null,granted=false,cleaned=false;
const child=spawn(join(evidence,'native/SidecarHost.exe'),[],{windowsHide:true,stdio:['pipe','pipe','pipe']});
let pending=Buffer.alloc(0),errorBytes=0,closed=false;const waiters=[];
child.stdin.on('error',()=>{});child.stderr.on('data',b=>{errorBytes+=b.length;});
child.stdout.on('data',b=>{pending=Buffer.concat([pending,b]);while(pending.length>=4&&pending.length>=pending.readUInt32BE()+4){const n=pending.readUInt32BE();assert.ok(n<=1048576);events.push(JSON.parse(pending.subarray(4,n+4)));pending=pending.subarray(n+4);for(const check of [...waiters])check();}});
const done=new Promise((res,rej)=>{child.on('error',rej);child.on('close',code=>{closed=true;for(const check of [...waiters])check();res(code);});});
function send(value){const bytes=Buffer.from(JSON.stringify({protocolVersion:1,...value}));const header=Buffer.alloc(4);header.writeUInt32BE(bytes.length);child.stdin.write(Buffer.concat([header,bytes]));}
function wait(predicate){return new Promise((res,rej)=>{const timer=setTimeout(()=>{waiters.splice(waiters.indexOf(check),1);rej(Error('NATIVE_WAIT_TIMEOUT'));},90000);const check=()=>{const entry=events.find(predicate);if(entry||closed){clearTimeout(timer);waiters.splice(waiters.indexOf(check),1);if(entry)res(entry);else rej(Error('NATIVE_EARLY_EXIT'));}};waiters.push(check);check();});}
async function acl(remove){const args=remove?[working,'/remove:g',`*${sid}`]:[working,'/grant',`*${sid}:(OI)(CI)(M)`];const process=spawn('icacls.exe',args,{windowsHide:true,stdio:'ignore'});assert.equal(await new Promise(r=>process.on('close',r)),0);granted=!remove;}
let passed=false;let failureCode=null;let exitCode=null;
try{
 send({type:'host.prepare',jobId,installRoot:root,recoveryRoot:recovery});const prepared=await wait(e=>e.event==='prepared'||e.event==='failed');assert.equal(prepared.event,'prepared');sid=prepared.sid;
 await acl(false);send({type:'host.run',jobId,workingDirectory:working});assert.equal((await wait(e=>e.event==='started'||e.event==='failed')).event,'started');
 send({type:'request',jobId,requestId:randomUUID(),caseId:randomUUID(),method:'core.status',params:{},timeoutMs:30000});
 const exited=await wait(e=>e.event==='exited'||e.event==='failed');assert.equal(exited.event,'exited');assert.equal(exited.exitCode,0);assert.equal(exited.stderrBytes,0);assert.equal(exited.treeReaped,true);
 assert.ok(events.some(e=>e.type==='progress'&&e.stage==='starting'));assert.ok(events.some(e=>e.type==='result'));
 await acl(true);send({type:'host.cleanup',jobId});assert.equal((await wait(e=>e.event==='cleaned'||e.event==='failed')).event,'cleaned');cleaned=true;exitCode=await done;assert.equal(exitCode,0);assert.equal(errorBytes,0);assert.equal(readdirSync(recovery).length,0);passed=true;
}catch{failureCode='NATIVE_SCOPED_CHECK_FAILED';}
finally{
 if(granted){try{await acl(true);}catch{failureCode='NATIVE_GRANT_CLEANUP_UNVERIFIED';}}
 if(!cleaned&&!closed){try{send({type:'host.terminate',jobId});await wait(e=>e.event==='exited'||e.event==='failed');send({type:'host.cleanup',jobId});cleaned=(await wait(e=>e.event==='cleaned'||e.event==='failed')).event==='cleaned';exitCode=await done;}catch{failureCode='NATIVE_HOST_CLEANUP_UNVERIFIED';}}
 const actual=realpathSync(owned),part=relative(realpathSync(evidence),actual);assert.ok(part&&!isAbsolute(part)&&!part.startsWith('..'));assert.equal(lstatSync(owned).isSymbolicLink(),false);
 const privateFields=events.map(e=>{const copy={...e};delete copy.sid;return copy;});
 const clean=cleaned&&!granted&&closed&&errorBytes===0&&readdirSync(recovery).length===0;
 if(clean){for(const dir of [recovery,working])assert.equal(lstatSync(dir).isSymbolicLink(),false);rmSync(owned,{recursive:true,force:true});}
 writeFileSync(join(evidence,`native-smoke-${runId}.json`),JSON.stringify({schemaVersion:1,purpose:'WB08InheritedQuietNativeSmoke',localSynthetic:true,runId,jobId,passed:passed&&clean,failureCode,exitCode,elapsedMs:Date.now()-started,bootstrapStderrBytes:errorBytes,treeAndHostCleaned:clean,ownedRootRemoved:clean,events:privateFields,functionalAcceptance:false,distributionAllowed:false,productionReady:false},null,2)+'\n');
}
if(!passed||!cleaned||failureCode)process.exitCode=1;
