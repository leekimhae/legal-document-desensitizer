import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {fileURLToPath,pathToFileURL} from 'node:url';
const a=path.dirname(fileURLToPath(import.meta.url)),root=process.cwd(),work=path.resolve('.task-work/r15-preparation'),sha=b=>createHash('sha256').update(b).digest('hex'),read=(d,n)=>fs.readFileSync(path.join(work,d,n),'utf8');
const manifest=JSON.parse(fs.readFileSync(path.join(a,'step03-transfer/manifest.json'),'utf8')),derived=JSON.parse(fs.readFileSync(path.join(a,'derived-files.json'),'utf8'));
const historical=new Set(['prepare-r12-snapshot-sample.ps1','verify-real-step03-samples.mjs','test-real-ocr-step03.mjs','test-real-policy-binding-step03.mjs']);
test('new15 six-case binding and C5 identity match the unchanged previous candidate',()=>{
 const old=JSON.parse(fs.readFileSync('artifacts/WB-08/r4-full-candidate-20261113/full14-20261116-01/tool-preparation/prepared-tools-snapshot/r4-full14/run-config.json','utf8')),cfg=JSON.parse(read('r4-full15','run-config.json'));
 assert.equal(cfg.run,'full15-20261116-01');assert.equal(cfg.round,15);assert.equal(cfg.outputName,'WB08虚拟机输出-R4-20261113-第15次');assert.equal(cfg.guestRunDir,String.raw`C:\Users\Public\Documents\WB08-Acceptance\results\full15-20261116-01`);assert.equal(cfg.install,old.install);assert.deepEqual(cfg.digests,old.digests);assert.deepEqual(cfg.packageIdentity,old.packageIdentity);assert.equal(cfg.packageIdentitySha256,old.packageIdentitySha256);
 assert.match(read('r4-full15-review','review-ui.ps1'),/\$proof\.materials\.Count -ne 6/u);assert.match(read('r4-full15-review','review-ui.ps1'),/DIFFERENT_PRODUCT_WINDOW/u);assert.match(read('r4-full15-review','step03-assertions.ps1'),/\$bindings\.Count -ne 6/u);
});
test('all five canonical frozen02 leaves are full authoritative sources before binding',()=>{
 const frozen=JSON.parse(fs.readFileSync('artifacts/WB-08/step03-button-visibility-20261116/check-01/local-tests/frozen-source-manifest-02.json','utf8'));
 const rows=derived.files.filter(x=>x.kind==='CANONICAL_FROZEN02_FULL_LEAF_REBOUND');assert.equal(rows.length,5);
 for(const f of frozen.files){const row=rows.find(x=>path.basename(x.source)===f.name);assert(row);assert.equal(row.sourceSha256,f.sha256);assert.equal(row.sourceSha256,sha(fs.readFileSync(row.source)));assert.equal(row.sha256,sha(fs.readFileSync(row.destination)));assert(!row.source.includes('专项'));}
 assert.match(read('r4-full15','controls.ps1'),/function Resolve-R15VisibleButton/u);assert.match(read('r4-full15-review','load-policy.ps1'),/-EnsureVisible/u);assert.match(read('r4-full15-review','run-recognition-once.ps1'),/-EnsureVisible/u);
});
test('operational sources have no old current-round scope, bypass or single-case adapter',()=>{
 for(const row of derived.files){if(historical.has(path.basename(row.destination))||! /\.(ps1|mjs|json)$/u.test(row.destination))continue;const s=fs.readFileSync(row.destination,'utf8');assert.doesNotMatch(s,/full14-|r4-full14|r14-control|\bR14|第14次|\.round\s+-(?:ne|eq)\s+(?:12|13|14)\b|assert\.equal\(cfg\.round,(?:12|13|14)\b|ExecutionPolicy\s+Bypass|special-config\.json|parse-proof\.json/u,row.destination);}
 assert.match(read('r4-full15','bridge.mjs'),/guest-connection-session-20261113/u);assert.match(read('r4-full15','bridge.mjs'),/COPYFILE_EXCL/u);assert.match(read('r4-full15','bridge.mjs'),/CreateNew/u);
});
test('nested host audit imports and step2 default repository root resolve to actual approved source',()=>{
 for(const row of derived.files.filter(x=>x.destination.endsWith('.mjs'))){const s=fs.readFileSync(row.destination,'utf8');for(const match of s.matchAll(/(?:from\s+|import\s*)['"]([^'"]+)['"]/gu)){if(match[1].startsWith('.'))assert.ok(fs.existsSync(path.resolve(path.dirname(row.destination),match[1])),'missing import '+row.destination+' '+match[1]);}}
 assert.match(read('r15-control','audit-step2.mjs'),/assert\.equal\(cfg\.round,15\)/u);assert.match(read('r15-control','audit-step2.mjs'),/import\.meta\.url\)\),'\.\.\/\.\.\/\.\.'/u);assert.equal(path.resolve(work,'r15-control','../../..'),root);
});
test('21 declared files and15 self gates exactly match all transitive dependencies',()=>{
 assert.equal(manifest.files.length,21);assert.equal(manifest.entrypoints.length,15);assert.equal(manifest.round15Started,false);assert(!('round13Started'in manifest));
 for(const row of manifest.files){const bytes=fs.readFileSync(path.join(a,'step03-transfer',row.name));assert.equal(bytes.length,row.bytes);assert.equal(sha(bytes),row.sha256);for(const d of row.dependencies)assert(manifest.files.some(x=>x.name===d));if(manifest.entrypoints.includes(row.name))assert.equal(row.entryGate,'BEFORE_ANY_HELPER_LOAD');}
 assert.equal(manifest.files.find(x=>x.name==='invoke-checked-step03.ps1').sha256,'2b3a76ae58180aaee33b1366de2b4776dd579d0cc1af08455135a8d770282c6a');
});
test('15 generated bootstraps pin the new manifest and accepted checker wrapper',async()=>{
 const {checkedBootstrap}=await import(pathToFileURL(path.resolve('tools/wb08/r4-step03/checked-bootstrap.mjs')));const saved=JSON.parse(fs.readFileSync(path.join(a,'checked-entries/checked-entries.json'),'utf8'));assert.equal(saved.rows.length,15);
 for(const entryFile of manifest.entrypoints){const result=checkedBootstrap({transferRoot:path.join(a,'step03-transfer'),toolRoot:String.raw`C:\Users\Public\Documents\WB08-Acceptance\results\full15-20261116-01`,install:String.raw`C:\PaddleCandidate-05\CaseRedactor-Paddle`,entryFile});assert(result.encoded.length<7000);assert.equal(result.manifestSha256,sha(fs.readFileSync(path.join(a,'step03-transfer/manifest.json'))));assert.equal(fs.readFileSync(path.join(a,'checked-entries',entryFile),'utf8'),result.script+'\r\n');}
});
test('27 helpers never include raw gated entries and share all four closure members byte-for-byte',()=>{
 const base=path.join(a,'helper-package/staging'),h=JSON.parse(fs.readFileSync(path.join(base,'helper-libs-manifest.json'),'utf8'));assert.equal(h.members.length,27);let overlap=0;
 for(const row of h.members){assert(!manifest.entrypoints.includes(row.name));const b=fs.readFileSync(path.join(base,row.name));assert.equal(b.length,row.bytes);assert.equal(sha(b),row.sha256);const pin=manifest.files.find(x=>x.name===row.name);if(pin){overlap++;assert.equal(pin.sha256,row.sha256);}}assert.equal(overlap,4);
 assert.match(fs.readFileSync(path.join(base,'postcheck.ps1'),'utf8'),/\$config\.round -eq 15/u);assert.match(fs.readFileSync(path.join(base,'directory-identity.ps1'),'utf8'),/\$preflight\.round -ne 15/u);
});
test('02scan and03resolve/snapshot sequencing retains once-only guards and actual-current proof',()=>{
 assert.match(read('r4-full15','step02-activate.ps1'),/USER_ORDER_SCAN_BEFORE_03/u);assert.doesNotMatch(read('r4-full15','step02-activate.ps1'),/Invoke-R15Page '复核结果'/u);
 const scan=read('r4-full15-review','run-recognition-once.ps1');assert.match(scan,/step03-recognition\.intent\.json/u);assert.equal((scan.match(/Invoke-R15Button '\^运行本案识别\$'/gu)||[]).length,1);
 const load=read('r4-full15-review','load-review.ps1');assert(load.indexOf('Assert-R15CurrentScanProof')<load.indexOf("Invoke-R15Page '复核结果'"));assert.match(load,/GROUP_PREPARATION_VIEW_ONLY/u);
 assert.match(read('r4-full15-review','generate-groups-once.ps1'),/SUBMITTED_REQUIRES_RESOLVE_AUDIT/u);assert.match(read('r4-full15-review','generate-groups-once.ps1'),/GROUPS_ALREADY_SUBMITTED_OBSERVE_ONLY/u);
});
test('11 external members and the same C5 software pins bind only the new15 roots',()=>{
 const dir=path.join(work,'r4-full15-handoff/external-tools'),m=JSON.parse(fs.readFileSync(path.join(dir,'tool-manifest.json'),'utf8'));assert.equal(m.scope,'WB08-R4-round15-independent-tools');assert.equal(m.members.length,11);
 for(const row of m.members){const b=fs.readFileSync(path.join(dir,row.path));assert.equal(b.length,row.bytes);assert.equal(sha(b),row.sha256);assert.doesNotMatch(b.toString('utf8'),/ExecutionPolicy\s+Bypass|full14-/u);}
 const s=JSON.parse(fs.readFileSync(path.join(dir,'round-scope.json'),'utf8')),old=JSON.parse(fs.readFileSync('artifacts/WB-08/r4-full-candidate-20261113/full14-20261116-01/tool-preparation/external-tools/round-scope.json','utf8'));assert.equal(s.run,'full15-20261116-01');assert.deepEqual(s.softwarePins,old.softwarePins);assert.match(s.positivePublishParent,/第15次\\正例$/u);assert.match(read('r4-full15-handoff','stage-tools.ps1'),/Join-Path \$RunDir 'external-tools\.zip'/u);
});
test('archive hashes and the unexecuted35 inventory bind actual admin helper evidence and live broker',()=>{
 const p=JSON.parse(fs.readFileSync(path.join(a,'packages.json'),'utf8'));for(const k of ['step03','helpers','external']){const b=fs.readFileSync(path.join(a,p[k].archive));assert.equal(b.length,p[k].bytes);assert.equal(sha(b),p[k].sha256);}
 const inv=fs.readFileSync(path.join(a,'prepare-existing-inventory.mjs'),'utf8');assert.match(inv,/PREPARATION_RECEIPT_REQUIRED/u);assert.match(inv,/helper-package\/staging/u);assert.match(inv,/rows\.length!==35/u);assert.match(inv,/guest-connection-session-20261113/u);assert.equal(fs.existsSync(path.join(a,'existing-preparation-inventory.json')),false);
});
