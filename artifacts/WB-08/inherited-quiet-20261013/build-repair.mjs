import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const root=resolve('.'),dir=join(root,'artifacts/WB-08/inherited-quiet-20261013'),bundle=join(dir,'repair-bundle');
const productSourceCommit='e51b9c7b851629e024192df327c85ce16019ff7a';
const hash=b=>createHash('sha256').update(b).digest('hex');
const fingerprint=b=>({bytes:b.length,sha256:hash(b)});
const base=JSON.parse(readFileSync(join(dir,'base-package-binding.json')));
const original=readFileSync(join(dir,'base-portable-manifest.json'));
assert.deepEqual(fingerprint(original),{bytes:base.portableManifest.bytes,sha256:base.portableManifest.sha256});
const manifest=JSON.parse(original),prior=structuredClone(manifest);
const paths=['python-core/desensitizer_core/sidecar_worker.py','python-core/desensitizer_core/mineru_worker.py','python-core/desensitizer_core/stdio_runtime.py','out/native/SidecarHost.exe','out/native/MineruHost.exe'];
const entries=[];
for(const path of paths){
 const input=path.startsWith('out/native/')?join(dir,'native',path.split('/').at(-1)):join(root,path);
 const bytes=readFileSync(input);
 const committed=execFileSync('git',['show',`${productSourceCommit}:${path.startsWith('out/native/')?'artifacts/WB-08/inherited-quiet-20261013/native/'+path.split('/').at(-1):path}`],{cwd:root,maxBuffer:1024*1024});
 assert.deepEqual(bytes,committed,`Uncommitted payload ${path}`);
 const old=base.oldPayload.find(row=>row.path===path);
 const priorRow=prior.entries.find(row=>row.path===path);
 if(old)assert.deepEqual({bytes:priorRow.bytes,sha256:priorRow.sha256},{bytes:old.bytes,sha256:old.sha256});else assert.equal(priorRow,undefined);
 const next=fingerprint(bytes);
 const destination=join(bundle,'payload',...path.split('/'));mkdirSync(dirname(destination),{recursive:true});writeFileSync(destination,bytes);
 if(priorRow){const row=manifest.entries.find(row=>row.path===path);row.bytes=next.bytes;row.sha256=next.sha256;}
 else manifest.entries.push({path,group:'engine',...next});
 entries.push({path,old:old?{bytes:old.bytes,sha256:old.sha256}:null,next});
}
manifest.entries.sort((a,b)=>a.path.localeCompare(b.path,'en'));
manifest.declaredEntries=manifest.entries.length+1;
const contentBytes=manifest.entries.reduce((sum,row)=>sum+row.bytes,0);let encoded;
for(let i=0;i<12;i++){encoded=Buffer.from(JSON.stringify(manifest,null,2)+'\n');const total=contentBytes+encoded.length;if(manifest.declaredBytes===total)break;manifest.declaredBytes=total;}
assert.equal(manifest.declaredBytes,contentBytes+encoded.length);assert.equal(manifest.declaredEntries,30448);
writeFileSync(join(bundle,'payload','便携清单.json'),encoded);
entries.push({path:'便携清单.json',old:fingerprint(original),next:fingerprint(encoded)});
const unchanged=prior.entries.filter(row=>!paths.includes(row.path));
for(const row of unchanged)assert.deepEqual(manifest.entries.find(next=>next.path===row.path),row);
for(const key of Object.keys(prior).filter(key=>!['entries','declaredEntries','declaredBytes'].includes(key)))assert.deepEqual(manifest[key],prior[key]);
const contract={schemaVersion:1,purpose:'WB08InheritedQuietRepair',baseZipSha256:base.baseZip.sha256,productSourceCommit,entries,functionalAcceptance:false,distributionAllowed:false,productionReady:false};
writeFileSync(join(bundle,'repair-contract.json'),JSON.stringify(contract,null,2)+'\n');
writeFileSync(join(bundle,'.gitattributes'),'* -text\n*.cmd -text whitespace=cr-at-eol\n');
const legacy=join(root,'artifacts/WB-08/remote-ui-20261013/bootstrap-probe-v5');
for(const name of ['cleanup-existing.ps1','cleanup-existing.cmd','cleanup-existing.test.mjs']){
 const source=readFileSync(join(legacy,name),'utf8');
 const clone=source.replaceAll('a6347d8d3a314ad1b5bc1db59d79908f','879b3adfee0a4c91803d0611dadc869a').replaceAll('测试V4','测试v5').replaceAll('v5 accepts','repair cleanup accepts');
 writeFileSync(join(bundle,name),clone);
}
writeFileSync(join(dir,'candidate-binding.json'),JSON.stringify({schemaVersion:1,purpose:'WB08InheritedQuietCandidateBinding',baseZipSha256:base.baseZip.sha256,productSourceCommit,oldManifest:fingerprint(original),nextManifest:fingerprint(encoded),newDeclaredEntries:manifest.declaredEntries,newDeclaredBytes:manifest.declaredBytes,unchangedEntries:unchanged.length,entries,functionalAcceptance:false,distributionAllowed:false,productionReady:false},null,2)+'\n');
process.stdout.write(`PASS: committed five-file payload and manifest bound; ${unchanged.length} other entries unchanged.\n`);
