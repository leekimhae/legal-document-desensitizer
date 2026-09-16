import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, openSync, closeSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
const root=resolve('.');
const recovery=join(root,'.runtime/t032-native-recovery');
const working=join(root,'.runtime/t032-native-work');
mkdirSync(recovery,{recursive:true});mkdirSync(working,{recursive:true});
function host() {
  const p=spawn(join(root,'out/native/SidecarHost.exe'),[],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  let pending=Buffer.alloc(0),errors='',closed=false;const events=[],waiters=[];
  p.stderr.on('data',b=>errors+=b);p.stdin.on('error',()=>{});
  p.stdout.on('data',b=>{pending=Buffer.concat([pending,b]);while(pending.length>=4&&pending.length>=pending.readUInt32BE()+4){const n=pending.readUInt32BE();events.push(JSON.parse(pending.subarray(4,4+n)));pending=pending.subarray(4+n);for(const check of waiters.slice())check();}});
  const done=new Promise((res,rej)=>{p.on('error',rej);p.on('close',code=>{closed=true;for(const check of waiters.slice())check();assert.equal(errors,'');res(code);});});
  function send(value){const b=Buffer.from(JSON.stringify({protocolVersion:1,...value}));const h=Buffer.alloc(4);h.writeUInt32BE(b.length);p.stdin.write(Buffer.concat([h,b]));}
  function wait(name){return new Promise((res,rej)=>{const timer=setTimeout(()=>{p.kill();rej(Error(`Timed out waiting for ${name}: ${JSON.stringify(events)}`));},90000);const check=()=>{const e=events.find(x=>x.event===name||x.event==='failed');if(e||closed){clearTimeout(timer);waiters.splice(waiters.indexOf(check),1);if(e?.event===name)res(e);else rej(Error(`Expected ${name}: ${JSON.stringify(events)}`));}};waiters.push(check);check();});}
  return {p,send,wait,done,events};
}
async function recover(){const h=host();h.send({type:'host.recover',installRoot:root,recoveryRoot:recovery});await h.wait('recovered');assert.equal(await h.done,0);}
await recover();
const h=host(),jobId=randomUUID();h.send({type:'host.prepare',jobId,installRoot:root,recoveryRoot:recovery});
const prepared=await h.wait('prepared');assert.match(prepared.sid,/^S-1-15-2-/);
assert.throws(()=>{const fd=openSync(join(root,'.runtime/python/python.exe'),'r+');closeSync(fd);});
if(process.argv.includes('--run')) {
  // This standalone acceptance does not grant material access. AppContainer is
  // allowed a private working directory only, via its own exact SID.
  const acl=spawn('icacls.exe',[working,'/grant',`*${prepared.sid}:(OI)(CI)(M)`],{windowsHide:true,stdio:'ignore'});
  assert.equal(await new Promise(r=>acl.on('close',r)),0);
  h.send({type:'host.run',jobId,workingDirectory:working});await h.wait('started');
  h.send({type:'request',requestId:randomUUID(),jobId,caseId:randomUUID(),method:'core.status',params:{},timeoutMs:30000});
  await h.wait('exited');assert.ok(h.events.some(x=>x.type==='result'));
  const revoke=spawn('icacls.exe',[working,'/remove:g',`*${prepared.sid}`],{windowsHide:true,stdio:'ignore'});assert.equal(await new Promise(r=>revoke.on('close',r)),0);
}
h.send({type:'host.cleanup',jobId});await h.wait('cleaned');assert.equal(await h.done,0);
assert.equal(readdirSync(recovery).length,0);
const fd=openSync(join(root,'.runtime/python/python.exe'),'r+');closeSync(fd);
await recover();
writeFileSync(join(root,'.runtime/t032-native-acceptance.json'),JSON.stringify({passed:true,events:h.events},null,2));
console.log(JSON.stringify({passed:true,events:h.events}));
