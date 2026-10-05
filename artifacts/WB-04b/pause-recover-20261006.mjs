// Scoped pause cleanup through the existing native recovery protocol.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile,writeFile,copyFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import {finishReleaseWindow} from '../../tools/acceptance/release-window-cleanup.mjs';
const repo=resolve('.'),root=join(repo,'.wb04a-release-uSssgJ'),base=join(repo,'artifacts/WB-04b');
assert.ok((await readFile(join(root,'cancel.cjs'),'utf8')).includes('e8ff45b3-17e9-4c07-984a-9ed14c8aff05'));
const progressPath=join(base,'post-lock-formal-progress.json');
const state=JSON.parse(await readFile(progressPath));
state.status='paused';state.pausedAt=new Date().toISOString();state.pauseReason='explicit-user-pause';state.formalPass=false;
for(const row of state.steps)if(row.status==='running'){row.status='paused';row.interruptedAt=state.pausedAt;row.interruptedNotPassed=true;}
await writeFile(progressPath,JSON.stringify(state,null,2)+'\n');
const recoveryRoot=join(root,'recovery');const records=await readdir(recoveryRoot);const events=[];
for(const name of records){
 assert.match(name,/^[a-f0-9-]{36}\.sidecar\.json$/);
 const bytes=await readFile(join(recoveryRoot,name));const record=JSON.parse(bytes);
 await writeFile(join(base,`user-pause-20261006-before-${name}`),bytes);
 const candidates=[repo,join(root,'checkpoint-runtime')];
 const installRoot=candidates.find(p=>createHash('sha256').update(p.toUpperCase()).digest('hex').toUpperCase()===record.installKey);
 assert.ok(installRoot,'Native install key must match a known owned runtime');
 const child=spawn(join(installRoot,'out/native/SidecarHost.exe'),[],{windowsHide:true,stdio:['pipe','pipe','pipe']});
 const timeout=setTimeout(()=>child.kill(),60000);let pending=Buffer.alloc(0),errors='';
 child.stderr.on('data',b=>errors+=b);child.stdin.on('error',()=>{});
 child.stdout.on('data',b=>{pending=Buffer.concat([pending,b]);while(pending.length>=4&&pending.length>=pending.readUInt32BE()+4){const n=pending.readUInt32BE();events.push(JSON.parse(pending.subarray(4,4+n)));pending=pending.subarray(4+n);}});
 const done=new Promise((ok,fail)=>{child.once('error',fail);child.once('close',(code,signal)=>ok({code,signal}));});
 const body=Buffer.from(JSON.stringify({protocolVersion:1,type:'host.recover',installRoot,recoveryRoot}));const header=Buffer.alloc(4);header.writeUInt32BE(body.length);child.stdin.end(Buffer.concat([header,body]));
 const exit=await done;clearTimeout(timeout);assert.equal(exit.code,0);assert.equal(exit.signal,null);assert.equal(errors,'');
}
assert.ok(events.some(e=>e.event==='recovered')||records.length===0);
const cleanup=await finishReleaseWindow(root,false);
await writeFile(join(base,'user-pause-20261006-cleanup.json'),JSON.stringify({formalPass:false,rootOwnershipVerified:true,events,cleanup,verifiedAt:new Date().toISOString()},null,2)+'\n');
console.log(JSON.stringify({events,cleanup}));
