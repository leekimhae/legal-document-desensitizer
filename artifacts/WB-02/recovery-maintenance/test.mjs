import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { buildRecovery } from './build.mjs';
const area=resolve('.runtime/wb02-bulk-recovery');
const root=join(area,'fixture-'+randomUUID());
const recoveryRoot=join(root,'journals');
const controlRoot=join(root,'control');
for(const p of [recoveryRoot,controlRoot,join(root,'.runtime/python'),join(root,'.runtime/markitdown-0.1.7'),join(root,'references/runtime'),join(root,'references/markitdown')])mkdirSync(p,{recursive:true});
const content=Buffer.from('synthetic runtime, never executed');
const entry=name=>({path:name,bytes:content.length,sha256:createHash('sha256').update(content).digest('hex')});
writeFileSync(join(root,'.runtime/python/python.exe'),content);
writeFileSync(join(root,'.runtime/markitdown-0.1.7/probe.txt'),content);
writeFileSync(join(root,'references/runtime/python-3.12.10-embed-amd64.files.json'),JSON.stringify({entries:[entry('python.exe')]}));
writeFileSync(join(root,'references/markitdown/runtime-lock.json'),JSON.stringify({files:[entry('probe.txt')]}));
const integrity=join(root,'Integrity.cs');
writeFileSync(integrity,'namespace CaseRedactor { static class SidecarIntegrity { internal const string Engine="markitdown"; internal static readonly System.Collections.Generic.Dictionary<string,string> Hashes=new System.Collections.Generic.Dictionary<string,string>(); }}');
const original=join(root,'Original.exe');
const compiled=spawnSync('C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe',['/nologo','/optimize+','/codepage:65001','/platform:x64','/target:exe','/reference:System.Web.Extensions.dll',`/out:${original}`,resolve('desktop/native/SidecarHost.cs'),integrity],{encoding:'utf8',windowsHide:true});
assert.equal(compiled.status,0,compiled.stdout+compiled.stderr);
function call(exe,body){
 const b=Buffer.from(JSON.stringify({protocolVersion:1,...body}));const h=Buffer.alloc(4);h.writeUInt32BE(b.length);
 const r=spawnSync(exe,[],{input:Buffer.concat([h,b]),timeout:60000,windowsHide:true});
 assert.equal(r.stderr.length,0);let bytes=r.stdout;const events=[];
 while(bytes.length){assert.ok(bytes.length>=4);const n=bytes.readUInt32BE(0);assert.ok(bytes.length>=n+4);events.push(JSON.parse(bytes.subarray(4,n+4)));bytes=bytes.subarray(n+4);}
 return{status:r.status,events};
}
function recover(exe,dir=recoveryRoot){return call(exe,{type:'host.recover',installRoot:root,recoveryRoot:dir});}
function acl(){
 const script=`$a=[System.IO.File]::GetAccessControl('${join(root,'.runtime/python/python.exe').replaceAll("'","''")}'); $a.GetSecurityDescriptorSddlForm([System.Security.AccessControl.AccessControlSections]::Access)`;
 const r=spawnSync('powershell.exe',['-NoProfile','-Command',script],{encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);return r.stdout.trim();
}
const ids=[randomUUID(),randomUUID()];const control=randomUUID();
const sids=[];
for(const [jobId,dir] of [...ids.map(id=>[id,recoveryRoot]),[control,controlRoot]]){
 const r=call(original,{type:'host.prepare',jobId,installRoot:root,recoveryRoot:dir});
 assert.equal(r.status,0,JSON.stringify(r));assert.equal(r.events[0].event,'prepared');sids.push(r.events[0].sid);
}
const before=acl();for(const sid of sids)assert.ok(before.includes(sid));
const exe=buildRecovery({installRoot:root,recoveryRoot,ids,output:join(root,'batch'),integrity});
const journal=join(recoveryRoot,ids[1]+'.sidecar.json');const saved=readFileSync(journal);
const altered=JSON.parse(saved);altered.installKey='BAD';writeFileSync(journal,JSON.stringify(altered));
assert.equal(recover(exe).status,2);assert.equal(acl(),before,'invalid journal must not alter ACL');assert.equal(readdirSync(recoveryRoot).length,2);writeFileSync(journal,saved);
assert.equal(recover(exe,controlRoot).status,2);assert.equal(acl(),before,'wrong root must not alter ACL');
assert.equal(call(exe,{type:'host.prepare',jobId:randomUUID(),installRoot:root,recoveryRoot}).status,2);assert.equal(acl(),before);
const other=buildRecovery({installRoot:root,recoveryRoot,ids:[ids[0],randomUUID()],output:join(root,'wrong-ids'),integrity});
assert.equal(recover(other).status,2);assert.equal(acl(),before,'unapproved job must not alter ACL');
const result=recover(exe);assert.deepEqual(result,{status:0,events:[{type:'host',protocolVersion:1,event:'recovered',jobs:2}]});
const after=acl();for(const sid of sids.slice(0,2))assert.ok(!after.includes(sid));assert.ok(after.includes(sids[2]),'unrelated job permission preserved');
const withoutOwned=before.split(/(?=\()/).filter(part=>!sids.slice(0,2).some(s=>part.includes(s))).join('');
assert.equal(after,withoutOwned,'all other access rules unchanged');assert.equal(readdirSync(recoveryRoot).length,0);
assert.deepEqual(recover(original,controlRoot),{status:0,events:[{type:'host',protocolVersion:1,event:'recovered',jobs:1}]});
assert.ok(!acl().includes(sids[2]));
console.log(JSON.stringify({passed:true,root,checks:['invalid journal no mutation','wrong root no mutation','prepare refused','unapproved UUID no mutation','two jobs reclaimed','unrelated ACL preserved','journals removed after success','original recovery remains functional']}));
