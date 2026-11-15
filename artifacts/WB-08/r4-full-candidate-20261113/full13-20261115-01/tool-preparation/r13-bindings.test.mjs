import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';
import {checkedBootstrap} from '../../../../../tools/wb08/r4-step03/checked-bootstrap.mjs';
const root=process.cwd(),a=path.resolve('artifacts/WB-08/r4-full-candidate-20261113/full13-20261115-01/tool-preparation'),transfer=path.join(a,'step03-transfer');
const read=(dir,name)=>fs.readFileSync(path.join(root,'.task-work',dir,name),'utf8'),sha=b=>createHash('sha256').update(b).digest('hex');
test('run13 identity is exact, C5 pins remain unchanged',()=>{
 const old=JSON.parse(read('r4-full12','run-config.json')),cfg=JSON.parse(read('r4-full13','run-config.json'));
 assert.equal(cfg.run,'full13-20261115-01');assert.equal(cfg.round,13);assert.equal(cfg.outputName,'WB08虚拟机输出-R4-20261113-第13次');assert.equal(cfg.guestRunDir,String.raw`C:\Users\Public\Documents\WB08-Acceptance\results\full13-20261115-01`);assert.equal(cfg.install,String.raw`C:\PaddleCandidate-05\CaseRedactor-Paddle`);assert.deepEqual(cfg.digests,old.digests);assert.deepEqual(cfg.packageIdentity,old.packageIdentity);assert.equal(cfg.packageIdentitySha256,old.packageIdentitySha256);
 assert.match(read('r4-full13','run-context.ps1'),/\.round -ne 13/u);
});
test('only connection service keeps12; no old run/output/functions in operational sources',()=>{
 for(const dir of ['r4-full13','r4-full13-review','r4-full13-preview','r4-full13-handoff','r13-control'])for(const entry of fs.readdirSync(path.join(root,'.task-work',dir),{withFileTypes:true})){
  if(!entry.isFile()||entry.name.startsWith('test-')||['audit-current-step03.mjs','step03-guard.mjs','prepare-r12-snapshot-sample.ps1','verify-real-step03-samples.mjs'].includes(entry.name)||! /\.(ps1|mjs|json)$/u.test(entry.name))continue;
  const s=read(dir,entry.name);assert.doesNotMatch(s,/full12-|r4-full12|r12-control|\bR12|第12次|\b(?:Get|Find|Set|Invoke|Send|Confirm)-R4[A-Z]/u,dir+'/'+entry.name);
 }
 assert.match(read('r4-full13','bridge.mjs'),/guest-connection-r4-12-20261115/u);
 assert.match(read('r4-full13','bridge.mjs'),/COPYFILE_EXCL/u);assert.match(read('r4-full13','bridge.mjs'),/CreateNew/u);
});
test('21 closure is byte exact and all15 entries gate before source helper load',()=>{
 const m=JSON.parse(fs.readFileSync(path.join(transfer,'manifest.json'),'utf8'));assert.equal(m.files.length,21);assert.equal(m.entrypoints.length,15);
 for(const row of m.files){const b=fs.readFileSync(path.join(transfer,row.name));assert.equal(b.length,row.bytes);assert.equal(sha(b),row.sha256);for(const dep of row.dependencies)assert.ok(m.files.some(x=>x.name===dep));if(m.entrypoints.includes(row.name)){assert.equal(row.entryGate,'BEFORE_ANY_HELPER_LOAD');assert.ok(b.toString('utf8').indexOf('DEPENDENCY_CHECKER_REQUIRED')<b.toString('utf8').indexOf("'review-ui.ps1'"));}}
 assert.ok(m.files.some(x=>x.name==='round-bindings.ps1'));assert.ok(m.files.some(x=>x.name==='step03-assertions.ps1'));
});
test('new bootstrap is short and pins manifest/wrapper for all15 entries',()=>{
 const m=JSON.parse(fs.readFileSync(path.join(transfer,'manifest.json'),'utf8'));for(const entryFile of m.entrypoints){const b=checkedBootstrap({transferRoot:transfer,toolRoot:String.raw`C:\Users\Public\Documents\WB08-Acceptance\results\full13-20261115-01`,install:String.raw`C:\PaddleCandidate-05\CaseRedactor-Paddle`,entryFile});assert.ok(b.encoded.length<7000);assert.equal(b.businessStarted,false);assert.match(b.script,/CHECKED_WRAPPER_SHA256_DIFFERS/u);}
});
test('helper archive manifest never contains raw gated entries and shares exact pinned helpers',()=>{
 const m=JSON.parse(fs.readFileSync(path.join(transfer,'manifest.json'),'utf8')),h=JSON.parse(fs.readFileSync(path.join(a,'helper-libs-staging/helper-libs-manifest.json'),'utf8'));assert.equal(h.members.length,27);assert.equal(new Set(h.members.map(x=>x.name)).size,27);
 for(const row of h.members){assert.ok(!m.entrypoints.includes(row.name));const pin=m.files.find(x=>x.name===row.name);if(pin)assert.equal(row.sha256,pin.sha256);assert.equal(row.sha256,sha(fs.readFileSync(path.join(a,'helper-libs-staging',row.name))));}
 for(const name of ['focus-policy.ps1','focus-review-data.ps1'])assert.ok(h.members.some(x=>x.name===name));
});
test('parse remains02, scan submit stays once and entry3 must validate current scan before03',()=>{
 const parse=read('r4-full13','step02-activate.ps1');assert.match(parse,/USER_ORDER_SCAN_BEFORE_03/u);assert.doesNotMatch(parse,/Find-R13Element[^\r\n]*复核结果|Invoke-R13Page '复核结果'/u);
 const scan=read('r4-full13-review','run-recognition-once.ps1');assert.match(scan,/step03-recognition\.intent\.json/u);assert.equal((scan.match(/Invoke-R13Button '\^运行本案识别\$'/gu)||[]).length,1);
 const entry=read('r4-full13-review','load-review.ps1');assert.ok(entry.indexOf('Assert-R13CurrentScanProof')<entry.indexOf("Invoke-R13Page '复核结果'"));assert.match(entry,/读取本案复核数据/u);assert.match(entry,/生成初始跨文件分组/u);
});
test('position helpers cannot invoke controls or navigate, and preserve scope/status',()=>{
 for(const name of ['focus-policy.ps1','focus-review-data.ps1']){const s=read('r13-control',name);assert.match(s,/Assert-R13ActiveCase/u);assert.match(s,/ScrollItemPattern/u);assert.match(s,/\.SetFocus\(\)/u);assert.match(s,/POSITION_OBSERVED_ONLY/u);assert.doesNotMatch(s,/InvokePattern|\.Invoke\(|Invoke-R13|Send-R13|敏感\.scan/u);}
});
