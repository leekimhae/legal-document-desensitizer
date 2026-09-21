import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,readdirSync,mkdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {buildRecovery} from './build.mjs';
const root=resolve('.'),area=join(root,'.runtime/wb02-bulk-recovery');
const recoveryRoot=join(root,'.runtime/case-engine-recovery');
const names=readdirSync(recoveryRoot).filter(n=>n.endsWith('.sidecar.json')).sort();
assert.equal(names.length,233,'only the authorized frozen batch may be recovered');
const ids=names.map(n=>n.slice(0,-'.sidecar.json'.length));
const backup=join(area,'records-before');mkdirSync(backup,{recursive:true});
for(const name of names)writeFileSync(join(backup,name),readFileSync(join(recoveryRoot,name)),{flag:'wx'});
const idsPath=join(area,'real-ids.json');writeFileSync(idsPath,JSON.stringify(ids));
const probe=join(area,'AclSnapshot.exe');
const compiled=spawnSync('C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe',['/nologo','/optimize+','/reference:System.Web.Extensions.dll',`/out:${probe}`,join(area,'AclSnapshot.cs')],{encoding:'utf8',windowsHide:true});
assert.equal(compiled.status,0,compiled.stdout+compiled.stderr);
const paths=[root,join(root,'.runtime/python/python.exe'),join(root,'python-core/desensitizer_core/sidecar_worker.py')];
function snapshot(){const p=spawnSync(probe,[idsPath,...paths],{encoding:'utf8',windowsHide:true});assert.equal(p.status,0,p.stderr);return JSON.parse(p.stdout);}
const before=snapshot();writeFileSync(join(area,'acl-before.json'),JSON.stringify(before,null,2));
const exe=buildRecovery({installRoot:root,recoveryRoot,ids,output:join(area,'real'),integrity:join(root,'out/native/SidecarIntegrity.cs')});
const body=Buffer.from(JSON.stringify({protocolVersion:1,type:'host.recover',installRoot:root,recoveryRoot}));
const header=Buffer.alloc(4);header.writeUInt32BE(body.length);
console.log(JSON.stringify({stage:'batch-start',jobs:ids.length,capturedAt:new Date().toISOString()}));
const started=Date.now();
const r=spawnSync(exe,[],{input:Buffer.concat([header,body]),windowsHide:true,timeout:600000});
const result={exitCode:r.status,error:r.error?.code??null,stderrBytes:r.stderr?.length??null,durationMs:Date.now()-started};
writeFileSync(join(area,'batch-result.json'),JSON.stringify(result,null,2));
assert.equal(r.status,0,JSON.stringify(result));assert.equal(r.stderr.length,0);assert.ok(r.stdout.length>=4);assert.equal(r.stdout.readUInt32BE(0),r.stdout.length-4);
const event=JSON.parse(r.stdout.subarray(4));assert.deepEqual(event,{protocolVersion:1,type:'host',event:'recovered',jobs:233});
assert.equal(readdirSync(recoveryRoot).filter(n=>n.endsWith('.sidecar.json')).length,0);
const after=snapshot();writeFileSync(join(area,'acl-after.json'),JSON.stringify(after,null,2));
const owned=new Set(before.sids);for(const path of paths){
 const expected=before.samples[path].rules.filter(rule=>!owned.has(rule.split('|')[0]));
 assert.deepEqual(after.samples[path].rules,expected,`unrelated permissions changed: ${path}`);
}
const digest=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
const report={status:'passed',scope:'one-off cleanup of 233 abandoned case-engine test jobs; not product acceptance',capturedAt:new Date().toISOString(),...result,event,remaining:0,unrelatedAclPreserved:true,samples:paths,sourceSha256:Object.fromEntries(['desktop/native/SidecarHost.cs','.runtime/wb02-bulk-recovery/build.mjs','.runtime/wb02-bulk-recovery/test.mjs'].map(p=>[p,digest(p)]))};
writeFileSync(join(area,'completed.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
