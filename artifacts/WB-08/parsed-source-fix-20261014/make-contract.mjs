import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../../..'),bundle=resolve(here,'repair-bundle');
const digest=raw=>createHash('sha256').update(raw).digest('hex');
const git=(...args)=>{const p=spawnSync('git',args,{cwd:root,encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
const sourceCommit=git('rev-parse','HEAD');assert.match(sourceCommit,/^[a-f0-9]{40}$/);
const build=JSON.parse(readFileSync(resolve(here,'payload-build.json'),'utf8'));
for(const pin of build.productSourceFiles){
 git('diff','--quiet','HEAD','--',pin.path);
 const raw=readFileSync(resolve(root,pin.path));assert.equal(digest(raw),pin.sha256);
 const blob=spawnSync('git',['show',sourceCommit+':'+pin.path],{cwd:root});assert.equal(blob.status,0);
 assert.equal(blob.stdout.toString('utf8').replaceAll('\r\n','\n'),raw.toString('utf8').replaceAll('\r\n','\n'));
}
const oldRaw=readFileSync(resolve(root,'artifacts/WB-08/inherited-quiet-20261013/repair-bundle/payload/便携清单.json'));
const old=JSON.parse(oldRaw),fingerprint=p=>{const raw=readFileSync(p);return{bytes:raw.length,sha256:digest(raw)};};
const paths=['out/main/index.js','out/main/chunks/acceptance-material-DlOrjlWm.js','out/main/chunks/acceptance-ocr-BlMgRvh2.js','out/main/chunks/window-Bsmbn-rA.js','便携清单.json'];
const contract={schemaVersion:1,purpose:'WB08ParsedSourceRepair',verificationScope:'five-main-files-after-inherited-quiet-e51',
 baseZipSha256:'70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9',productSourceCommit:sourceCommit,
 entries:paths.map(path=>({path,old:path==='便携清单.json'?{bytes:oldRaw.length,sha256:digest(oldRaw)}:
  (({bytes,sha256})=>({bytes,sha256}))(old.entries.find(e=>e.path===path)),next:fingerprint(resolve(bundle,'payload',path))})),
 prerequisites:['python-core/desensitizer_core/sidecar_worker.py','python-core/desensitizer_core/mineru_worker.py','python-core/desensitizer_core/stdio_runtime.py','out/native/SidecarHost.exe','out/native/MineruHost.exe'].map(path=>{
  const e=old.entries.find(e=>e.path===path);assert.ok(e);return{path,bytes:e.bytes,sha256:e.sha256};}),
 functionalAcceptance:false,distributionAllowed:false,productionReady:false};
const raw=Buffer.from(JSON.stringify(contract,null,2)+'\n'),path=resolve(bundle,'repair-contract.json');assert.ok(!existsSync(path));writeFileSync(path,raw);
console.log(JSON.stringify({productSourceCommit:sourceCommit,contract:{bytes:raw.length,sha256:digest(raw)},entries:contract.entries,prerequisites:contract.prerequisites}));
