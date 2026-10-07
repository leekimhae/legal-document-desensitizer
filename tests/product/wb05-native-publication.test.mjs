import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {NativePathBroker} from '../../desktop/electron/paths/native-broker.ts';
import {formatBytes,recordBytes,canonicalBytes} from '../../desktop/shared/activation-contract.ts';
import {buildPublicationManifest,publicationManifestBytes} from '../../desktop/electron/release/publication-manifest.ts';
const sha=b=>createHash('sha256').update(b).digest('hex');
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'wb05-publication-native-')),broker=new NativePathBroker();
 t.after(async()=>{await broker.close();await rm(root,{recursive:true,force:true});});
 const source=join(root,'source'),publication=join(root,'publication');
 for(const p of [source,publication])await mkdir(p);
 for(const p of ['versions','activation-v2','activation-v2/successors','activation-v2/operations'])await mkdir(join(publication,p));
 const check={anchor:publication,anchorIdentity:(await broker.inspect(publication)).identity};
 const input=join(source,'file.md');await writeFile(input,'synthetic material');
 const workspaceId=randomUUID(),epochId=randomUUID(),anchor=Buffer.from(formatBytes({schemaVersion:2,protocol:'wb05-activation-v2',workspaceId,epochId,rootRole:'publication',resourceKeys:['publication']}));
 const previous=await broker.createHeldFile(join(publication,'publication-format.v2.json'),anchor,check);
 for(const [name,bytes] of [['safety-report.json','{}'],['案件材料索引.md','abc']])await writeFile(join(source,name),bytes);
 return {root,broker,source,publication,check,previous,input,workspaceId,epochId,anchor};
}
async function request(f){const releaseId=randomUUID(),operationId=randomUUID(),predecessorDigest=sha(`WB05-GENESIS\n${sha(f.anchor)}\npublication`);
 const paths=[['documents/file.md',f.input,'synthetic material'],['safety-report.json',join(f.source,'safety-report.json'),'{}'],['案件材料索引.md',join(f.source,'案件材料索引.md'),'abc']];
 const doc=buildPublicationManifest({workspaceId:f.workspaceId,epochId:f.epochId,releaseId,entries:paths.map(([path,,bytes])=>({path,byteSize:Buffer.byteLength(bytes),digest:sha(bytes)})),provenance:{sourcePlanDigest:sha('plan'),indexDigest:sha('index semantic'),reportDigest:sha('report semantic')}}),manifest=Buffer.from(publicationManifestBytes(doc));
 const record=Buffer.from(recordBytes({schemaVersion:2,protocol:'wb05-activation-v2',workspaceId:f.workspaceId,epochId:f.epochId,resourceKey:'publication',sequence:1,predecessorDigest,operationId,tokenDigest:sha('token'),requestDigest:sha('request'),object:{kind:'publication',releaseId,manifestSha256:sha(manifest),contentDigest:doc.contentDigest,entryCount:3,byteCount:23,sourcePlanDigest:doc.provenance.sourcePlanDigest}}));
 return {path:join(f.publication,'versions',releaseId),check:{...f.check,sourceAnchor:f.source,sourceAnchorIdentity:(await f.broker.inspect(f.source)).identity,
  files:await Promise.all(paths.map(async([relative,path,bytes])=>({relative,path,identity:(await f.broker.inspect(path)).identity,bytes:Buffer.byteLength(bytes),sha256:sha(bytes)}))),
  manifest,activation:record,activationPath:join(f.publication,'activation-v2/successors',`next-${predecessorDigest}.json`),operationPath:join(f.publication,'activation-v2/operations',operationId+'.jsonl'),leases:[f.previous.leaseId]}};
}
test('WB05 final publication construction is one Main-only native operation',()=>{
 assert.equal(typeof NativePathBroker.prototype.commitPublicationHeld,'function');
});
test('WB05 protected publication reads use the original held handle on demand',async t=>{
 const f=await fixture(t);assert.equal(typeof f.broker.readHeldFile,'function');
 assert.deepEqual(await f.broker.readHeldFile(f.previous.leaseId),f.anchor);
 await f.broker.releaseHeld(f.previous.leaseId);await assert.rejects(f.broker.readHeldFile(f.previous.leaseId),{code:'PATH_EXPIRED'});
});
test('WB05 final release directory is born with a protected owner-only ACL boundary',async t=>{
 const f=await fixture(t),r=await request(f),result=await f.broker.commitPublicationHeld(r.path,r.check);
 const quoted="'"+r.path.replaceAll("'","''")+"'";
 const reading=JSON.parse(execFileSync('powershell',['-NoProfile','-Command',`$ErrorActionPreference='Stop'; $acl=[System.IO.Directory]::GetAccessControl(${quoted}); @{protected=$acl.AreAccessRulesProtected; sids=@($acl.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier]) | ForEach-Object {$_.IdentityReference.Value})} | ConvertTo-Json -Compress`],{encoding:'utf8',windowsHide:true}));
 assert.equal(reading.protected,true);assert.equal(reading.sids.some(sid=>sid.startsWith('S-1-15-')),false);
 for(const id of result.leases)await f.broker.releaseHeld(id);
});
test('WB05 native publication copies protected source and keeps final material through activation',async t=>{
 const f=await fixture(t),r=await request(f),result=await f.broker.commitPublicationHeld(r.path,r.check);
 assert.equal(await readFile(join(r.path,'documents/file.md'),'utf8'),'synthetic material');
 assert.deepEqual(await readFile(r.check.activationPath),r.check.activation);
 for(const p of [f.input,join(r.path,'documents/file.md'),join(r.path,'manifest.json')])
  await assert.rejects(writeFile(p,'late mutation'),e=>['EACCES','EPERM','EBUSY'].includes(e.code));
 for(const id of result.leases)await f.broker.releaseHeld(id);
 await writeFile(f.input,'released');
 assert.ok((await readFile(r.check.operationPath,'utf8')).includes(result.materials[0].identity));
});
test('WB05 native publication refuses a manifest or activation inconsistent with actual output facts',async t=>{
 const f=await fixture(t),r=await request(f),manifest=JSON.parse(r.check.manifest);manifest.counts.byteCount++;
 r.check.manifest=Buffer.from(canonicalBytes(manifest));
 await assert.rejects(f.broker.commitPublicationHeld(r.path,r.check),{code:'PATH_CHANGED'});
 await assert.rejects(readFile(r.check.activationPath),{code:'ENOENT'});
});
test('WB05 native publication refuses changed source and never overwrites occupied successor',async t=>{
 const f=await fixture(t),r=await request(f);await writeFile(f.input,'changed source');
 await assert.rejects(f.broker.commitPublicationHeld(r.path,r.check),{code:'PATH_CHANGED'});
 await assert.rejects(readFile(r.check.activationPath),{code:'ENOENT'});
 await writeFile(f.input,'synthetic material');const next=await request(f);
 await writeFile(next.check.activationPath,'another writer');
 await assert.rejects(f.broker.commitPublicationHeld(next.path,next.check),{code:'PATH_COLLISION'});
 assert.equal(await readFile(next.check.activationPath,'utf8'),'another writer');
});
