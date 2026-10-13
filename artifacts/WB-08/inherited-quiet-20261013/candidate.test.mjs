import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readCentralDirectory, readEntry } from '../../../tools/portable/zip-read.mjs';
const root=resolve('.'),dir=join(root,'artifacts/WB-08/inherited-quiet-20261013'),bundle=join(dir,'repair-bundle');
const sha=b=>createHash('sha256').update(b).digest('hex');
const contract=JSON.parse(readFileSync(join(bundle,'repair-contract.json')));
const base=JSON.parse(readFileSync(join(dir,'base-portable-manifest.json')));
const nextBytes=readFileSync(join(bundle,'payload/便携清单.json')),next=JSON.parse(nextBytes);
const productCommit='e51b9c7b851629e024192df327c85ce16019ff7a';
test('six candidate files bind five committed product files and the original ZIP identity',()=>{
 assert.equal(contract.productSourceCommit,productCommit);
 assert.equal(contract.baseZipSha256,'70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9');
 assert.equal(contract.entries.length,6);assert.equal(new Set(contract.entries.map(e=>e.path)).size,6);
 for(const row of contract.entries){const bytes=readFileSync(join(bundle,'payload',row.path));assert.equal(bytes.length,row.next.bytes);assert.equal(sha(bytes),row.next.sha256);
  if(row.path!=='便携清单.json'){const path=row.path.startsWith('out/native/')?'artifacts/WB-08/inherited-quiet-20261013/native/'+row.path.split('/').at(-1):row.path;assert.deepEqual(bytes,execFileSync('git',['show',`${productCommit}:${path}`],{maxBuffer:1024*1024}));}}
 assert.equal(contract.functionalAcceptance,false);assert.equal(contract.distributionAllowed,false);assert.equal(contract.productionReady,false);
});
test('manifest remains compatible, accounts for its own bytes and preserves every unrelated payload entry',()=>{
 assert.equal(next.declaredEntries,30448);assert.equal(next.entries.length+1,next.declaredEntries);
 assert.equal(next.declaredBytes,next.entries.reduce((total,e)=>total+e.bytes,0)+nextBytes.length);
 const changed=new Set(contract.entries.map(e=>e.path));let count=0;
 for(const row of base.entries){if(!changed.has(row.path)){assert.deepEqual(next.entries.find(e=>e.path===row.path),row);count++;}}
 assert.equal(count,30442);
 for(const key of Object.keys(base).filter(k=>!['entries','declaredEntries','declaredBytes'].includes(k)))assert.deepEqual(next[key],base[key]);
 assert.equal(next.entries.find(e=>e.path==='python-core/desensitizer_core/stdio_runtime.py').group,'engine');
 for(const name of ['Sidecar','Mineru'])assert.match(readFileSync(join(dir,`native/${name}Integrity.cs`),'utf8'),/stdio_runtime\.py/);
});
test('recovery is the previously tested guard with only the fixed latest run tuple changed',()=>{
 const old=readFileSync(join(root,'artifacts/WB-08/remote-ui-20261013/bootstrap-probe-v5/cleanup-existing.ps1'),'utf8');
 assert.equal(readFileSync(join(bundle,'cleanup-existing.ps1'),'utf8'),old.replaceAll('a6347d8d3a314ad1b5bc1db59d79908f','879b3adfee0a4c91803d0611dadc869a').replaceAll('测试V4','测试v5'));
});
test('user entry stops on cleanup failure before applying and contains only portable ASCII CRLF commands',()=>{
 const bytes=readFileSync(join(bundle,'repair-and-check.cmd'));assert.ok([...bytes].every(b=>b<128));const text=bytes.toString('ascii');
 assert.doesNotMatch(text,/(?<!\r)\n/);assert.match(text,/cleanup-existing\.ps1[^\r]+\r\nif errorlevel 1 goto failed\r\npowershell\.exe[^\r]+apply-repair\.ps1/);
 assert.doesNotMatch(text,/taskkill|Stop-Process|del |rmdir|start-trace|run-bootstrap/i);
});
test('ZIP contains only the reviewed handoff files and exact CRC/hash-bound payload, without target/local receipts',()=>{
 const zip=join(dir,'WB08-startup-repair-e51b9c7b.zip');assert.equal(existsSync(zip),true);
 const expected=['README.txt','repair-and-check.cmd','apply-repair.cmd','apply-repair.ps1','cleanup-existing.cmd','cleanup-existing.ps1','repair-contract.json',...contract.entries.map(e=>'payload/'+e.path)].sort();
 assert.deepEqual(readCentralDirectory(zip).map(e=>e.name).sort(),expected);
 for(const name of expected){const member=readEntry(zip,name);assert.equal(member.crcAgrees,true);assert.equal(member.sizeAgrees,true);assert.deepEqual(member.data,readFileSync(join(bundle,name)));}
});
