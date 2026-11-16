import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const base=path.dirname(fileURLToPath(import.meta.url)),root=process.cwd();
const relative=p=>path.relative(root,p).replaceAll('\\','/');
const own=relative(base)+'/';
const sha=async p=>{const hash=createHash('sha256');for await(const chunk of fs.createReadStream(p))hash.update(chunk);return hash.digest('hex');};
const before=path.join(base,'protected-host-evidence-before.json');
const mode=process.argv[2]??'before';assert.ok(['before','after'].includes(mode));
if(mode==='before'){
 const candidates=execFileSync('git',['ls-files','-z','--','artifacts/WB-08/r4-full-candidate-20261113','artifacts/WB-08/r4-step03-execution-20261116','artifacts/WB-08/r4-step03-tool-dependencies-20261115','artifacts/WB-08/step03-button-visibility-20261116','docs/verification/WB08-R4-第14次完整复测-20261116.md','docs/verification/WB08-第3步按钮可见性修复-20261116.md','tests/product/wb08-r4-attempt14-evidence.test.mjs']).toString('utf8').split('\0').filter(Boolean).filter(p=>!p.startsWith(own));
 const files=[];for(const p of candidates){const stat=fs.statSync(p);assert.ok(stat.isFile());files.push({path:p,bytes:stat.size,sha256:await sha(p)});}
 fs.writeFileSync(before,JSON.stringify({run:'full15-20261116-01',phase:'BEFORE_PRODUCT_START',utc:new Date().toISOString(),scope:'exact tracked prior WB08 R4 and dependency/execution evidence; no modification of prior files',files},null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({phase:'BEFORE_PRODUCT_START',files:files.length,bytes:files.reduce((n,x)=>n+x.bytes,0)}));
}else{
 const prior=JSON.parse(fs.readFileSync(before,'utf8')),differences=[];
 for(const row of prior.files){try{const stat=fs.statSync(row.path),actual=await sha(row.path);if(stat.size!==row.bytes||actual!==row.sha256)differences.push({path:row.path,bytes:stat.size,sha256:actual});}catch(error){differences.push({path:row.path,error:error.message});}}
 const report={run:prior.run,phase:'AFTER_STOP',utc:new Date().toISOString(),filesChecked:prior.files.length,unchanged:differences.length===0,differences};
 fs.writeFileSync(path.join(base,'protected-host-evidence-after.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(report));assert.equal(differences.length,0);
}
