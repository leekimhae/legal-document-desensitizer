import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {fileURLToPath,pathToFileURL} from 'node:url';
const a=path.dirname(fileURLToPath(import.meta.url)),sha=b=>createHash('sha256').update(b).digest('hex'),read=(d,n)=>fs.readFileSync(path.join('.task-work',d,n),'utf8');
const manifest=JSON.parse(fs.readFileSync(path.join(a,'step03-transfer/manifest.json'),'utf8'));
const historical=new Set(['prepare-r12-snapshot-sample.ps1','verify-real-step03-samples.mjs','test-real-ocr-step03.mjs','test-real-policy-binding-step03.mjs','connection-context.ps1','preflight-connection.mjs']);
test('R14 run/config exactly bound to new output with same C5 identity and digests',()=>{
 const old=JSON.parse(read('r4-full13','run-config.json')),cfg=JSON.parse(read('r4-full14','run-config.json'));
 assert.equal(cfg.run,'full14-20261116-01');assert.equal(cfg.round,14);assert.equal(cfg.outputName,'WB08虚拟机输出-R4-20261113-第14次');assert.equal(cfg.guestRunDir,String.raw`C:\Users\Public\Documents\WB08-Acceptance\results\full14-20261116-01`);assert.equal(cfg.install,old.install);assert.deepEqual(cfg.digests,old.digests);assert.deepEqual(cfg.packageIdentity,old.packageIdentity);assert.equal(cfg.packageIdentitySha256,old.packageIdentitySha256);
});
test('operational sources do not retain old run/round bindings or guest Bypass',()=>{
 for(const dir of ['r4-full14','r4-full14-review','r4-full14-preview','r4-full14-handoff','r14-control'])for(const e of fs.readdirSync('.task-work/'+dir,{withFileTypes:true})){
  if(!e.isFile()||historical.has(e.name)||! /\.(ps1|mjs|json)$/u.test(e.name))continue;
  assert.doesNotMatch(read(dir,e.name),/full13-|r4-full13|r13-control|\bR13|第13次|\.round\s+-(?:ne|eq)\s+(?:12|13)\b|(?:assert\.equal\([^\n]*?\.round,)(?:12|13)\b|ExecutionPolicy\s+Bypass/u,dir+'/'+e.name);
 }
 assert.match(read('r4-full14','bridge.mjs'),/guest-connection-step03-20261116/u);assert.match(read('r4-full14','bridge.mjs'),/COPYFILE_EXCL/u);assert.match(read('r4-full14','bridge.mjs'),/CreateNew/u);
});
test('all21 files and15 self gates have exact bytes and complete transitive closure',()=>{
 assert.equal(manifest.files.length,21);assert.equal(manifest.entrypoints.length,15);assert.equal(manifest.round14Started,false);assert(!('round13Started'in manifest));
 for(const row of manifest.files){const bytes=fs.readFileSync(path.join(a,'step03-transfer',row.name));assert.equal(bytes.length,row.bytes);assert.equal(sha(bytes),row.sha256);for(const d of row.dependencies)assert(manifest.files.some(x=>x.name===d));if(manifest.entrypoints.includes(row.name)){assert.equal(row.entryGate,'BEFORE_ANY_HELPER_LOAD');assert.match(bytes.toString('utf8'),/^# Generated dependency gate/u);}}
 assert(manifest.files.some(x=>x.name==='round-bindings.ps1'));assert.equal(manifest.files.find(x=>x.name==='invoke-checked-step03.ps1').sha256,'2b3a76ae58180aaee33b1366de2b4776dd579d0cc1af08455135a8d770282c6a');
});
test('all15 checked bootstraps externally pin this manifest and fixed wrapper',async()=>{
 const {checkedBootstrap}=await import(pathToFileURL(path.resolve('tools/wb08/r4-step03/checked-bootstrap.mjs')));
 const saved=JSON.parse(fs.readFileSync(path.join(a,'checked-entries/checked-entries.json'),'utf8'));assert.equal(saved.rows.length,15);
 for(const entryFile of manifest.entrypoints){const result=checkedBootstrap({transferRoot:path.join(a,'step03-transfer'),toolRoot:String.raw`C:\Users\Public\Documents\WB08-Acceptance\results\full14-20261116-01`,install:String.raw`C:\PaddleCandidate-05\CaseRedactor-Paddle`,entryFile});assert(result.encoded.length<7000);assert.equal(result.wrapperSha256,'2b3a76ae58180aaee33b1366de2b4776dd579d0cc1af08455135a8d770282c6a');assert.equal(result.manifestSha256,sha(fs.readFileSync(path.join(a,'step03-transfer/manifest.json'))));assert.equal(fs.readFileSync(path.join(a,'checked-entries',entryFile),'utf8'),result.script+'\r\n');}
});
test('final27 helper package shares exactly four identical closure members and never raw gated entries',()=>{
 const base=path.join(a,'helper-package-02/staging'),h=JSON.parse(fs.readFileSync(path.join(base,'helper-libs-manifest.json'),'utf8'));assert.equal(h.members.length,27);
 let overlap=0;for(const row of h.members){assert(!manifest.entrypoints.includes(row.name));const b=fs.readFileSync(path.join(base,row.name));assert.equal(b.length,row.bytes);assert.equal(sha(b),row.sha256);const pin=manifest.files.find(x=>x.name===row.name);if(pin){overlap++;assert.equal(pin.sha256,row.sha256);}}
 assert.equal(overlap,4);assert.match(fs.readFileSync(path.join(base,'postcheck.ps1'),'utf8'),/\$config\.round -eq 14/u);assert.match(fs.readFileSync(path.join(base,'directory-identity.ps1'),'utf8'),/\$preflight\.round -ne 14/u);
});
test('02 scan stays once and current scan is required before03; grouping is preparation gated',()=>{
 const parse=read('r4-full14','step02-activate.ps1');assert.match(parse,/USER_ORDER_SCAN_BEFORE_03/u);assert.doesNotMatch(parse,/Invoke-R14Page '复核结果'/u);
 const scan=read('r4-full14-review','run-recognition-once.ps1');assert.match(scan,/step03-recognition\.intent\.json/u);assert.equal((scan.match(/Invoke-R14Button '\^运行本案识别\$'/gu)||[]).length,1);
 const load=read('r4-full14-review','load-review.ps1');assert(load.indexOf('Assert-R14CurrentScanProof')<load.indexOf("Invoke-R14Page '复核结果'"));assert.match(load,/GROUP_PREPARATION_VIEW_ONLY/u);
 const generate=read('r4-full14-review','generate-groups-once.ps1');assert.match(generate,/SUBMITTED_REQUIRES_RESOLVE_AUDIT/u);assert.match(generate,/Assert-R14CurrentScanProof/u);
});
test('host content audit and ordinary postcheck numeric guards are14',()=>{
 assert.match(read('r14-control','audit-step2.mjs'),/assert\.equal\(cfg\.round,14\)/u);assert.match(read('r14-control','postcheck.ps1'),/\$config\.round -eq 14/u);assert.match(read('r14-control','postcheck.ps1'),/full14-read-only-post-close-observation/u);
});
test('external11 members and scope are new14 with same C5 pins and noBypass launcher',()=>{
 const dir='.task-work/r4-full14-handoff/external-tools',m=JSON.parse(fs.readFileSync(path.join(dir,'tool-manifest.json'),'utf8'));assert.equal(m.scope,'WB08-R4-round14-independent-tools');assert.equal(m.members.length,11);
 for(const row of m.members){const b=fs.readFileSync(path.join(dir,row.path));assert.equal(b.length,row.bytes);assert.equal(sha(b),row.sha256);assert.doesNotMatch(b.toString('utf8'),/ExecutionPolicy\s+Bypass/u);}
 const s=JSON.parse(fs.readFileSync(path.join(dir,'round-scope.json'),'utf8')),old=JSON.parse(fs.readFileSync('.task-work/r4-full13-handoff/external-tools/round-scope.json','utf8'));assert.equal(s.run,'full14-20261116-01');assert.deepEqual(s.softwarePins,old.softwarePins);assert.match(s.positivePublishParent,/第14次\\正例$/u);
});
test('final packages bind actual archive hashes and inventory waits for real helper receipt',()=>{
 const p=JSON.parse(fs.readFileSync(path.join(a,'packages-final-02.json'),'utf8'));for(const k of ['step03','helpers','external']){const b=fs.readFileSync(path.join(a,p[k].archive));assert.equal(b.length,p[k].bytes);assert.equal(sha(b),p[k].sha256);}
 const inventory=fs.readFileSync(path.join(a,'prepare-existing-inventory.mjs'),'utf8');assert.match(inventory,/helper-package-02\/staging/u);assert.match(inventory,/bridge-stage-helper-libs\.json/u);assert.match(inventory,/rows\.length!==35/u);assert.match(inventory,/guest-connection-step03-20261116/u);
});
test('external staging reads the same fresh v3 leaf that Root must upload',()=>{
 assert.match(read('r4-full14-handoff','stage-tools.ps1'),/Join-Path \$RunDir 'external-tools-v3\.zip'/u);
 assert.doesNotMatch(read('r4-full14-handoff','stage-tools.ps1'),/external-tools-v2\.zip/u);
});
