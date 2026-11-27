import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { ROOT, formalDraft, inside, inspectFile, sha, validateCatalog } from '../../tools/wb08/c04-preflight/audit.mjs';
import { renderChecklist } from '../../tools/wb08/c04-preflight/render-checklist.mjs';

const catalog=JSON.parse(await readFile(join(ROOT,'tools/wb08/c04-preflight/catalog.json'),'utf8'));
const inventory=JSON.parse(await readFile(join(ROOT,'artifacts/WB-08/c04-preflight-20261124/inventory.json'),'utf8'));
const source=await readFile(join(ROOT,'tools/wb08/c04-preflight/audit.mjs'),'utf8');

test('catalog enumerates precisely 48 non-G files plus one separate strict G',()=>{
 assert.equal(validateCatalog(catalog),true);
 assert.equal(catalog.rows.filter(r=>!r.strictG).length,48);
 assert.deepEqual(Object.values(Object.groupBy(catalog.rows,r=>r.family)).map(a=>a.length).sort((a,b)=>a-b),[1,1,1,1,1,1,3,40]);
 assert.equal(catalog.rows.find(r=>r.strictG).file,'tests/product/sidecar-host-contention.test.mjs');
 const markdown=renderChecklist(inventory);for(const r of catalog.rows)assert.ok(markdown.includes(r.file),r.file);for(const w of inventory.wheels)assert.ok(markdown.includes(w.filename),w.filename);
 assert.ok(markdown.includes('严格 G（与 48 非 G 严格分列）'));
});
for(const [name,mutate] of [
 ['missing item',c=>c.rows.pop()],
 ['duplicate item',c=>c.rows[1].file=c.rows[0].file],
 ['missing producer',c=>c.rows[0].producers=[]],
 ['missing member',c=>c.rows[0].inputs=[]],
 ['unsafe member',c=>c.rows[0].inputs=['../old-descriptor.json']],
 ['mixed strict G',c=>c.rows[0].strictG=true],
 ['wrong family count',c=>c.rows[0].family='UNKNOWN'],
 ['duplicate stable id',c=>c.rows[1].id=c.rows[0].id],
])test('catalog rejects '+name,()=>{const c=structuredClone(catalog);mutate(c);assert.throws(()=>validateCatalog(c));});

test('each historical row retains raw-log attribution and separate current evidence status',()=>{
 assert.equal(inventory.historyPin.status,'READY');assert.equal(inventory.historySummary.result,'FULL_FAILED');assert.equal(inventory.historySummary.originalCounts.fail,170);assert.equal(inventory.historySummary.originalCounts.pending,0);assert.equal(inventory.historySummary.caseCounterConsistency,false);
 assert.equal(inventory.rows.length,49);
 for(const r of inventory.rows){assert.ok(r.rawLog.startLine<=r.rawLog.endLine);assert.ok(r.historicalRawCause);assert.equal(r.generationStatus,r.family==='CURRENT_GENERATION_EVIDENCE_MISSING'||r.strictG?'MISSING_NEW_GENERATION_EVIDENCE':'NOT_GENERATION_EVIDENCE_CATEGORY');for(const m of r.members)if(m.proposedCurrent)assert.notEqual(m.proposedCurrent.status,'READY');}
 assert.deepEqual(inventory.summary,{nonG:{total:48,ready:5,CODEX_REPAIR:42,PHYSICAL_OR_DECISION:1},strictG:{total:1,ready:0,PHYSICAL_OR_DECISION:1}});
});
test('40 current-generation files each name their own primary members and producer paths',()=>{
 for(const r of inventory.rows.filter(r=>r.family==='CURRENT_GENERATION_EVIDENCE_MISSING')){assert.ok(r.members.length);assert.ok(r.producerSources.length);assert.ok(r.expansion.includes('no aggregate substitute'));for(const p of r.producerSources)assert.equal(p.current.status,'READY',p.logical);}
});
test('candidate09 original package and fifteen streamed key payloads match frozen pins',()=>{
 assert.equal(inventory.candidate.productCommit,'35d420c971d8abcc2ef9ee9efdf7cc2119b46d32');
 assert.equal(inventory.candidate.sha256,'52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30');
 assert.equal(inventory.candidate.archiveObservation.status,'READY');
 assert.equal(inventory.candidate.archiveObservation.after.status,'READY');
 const p=inventory.candidate.packageInspection;assert.equal(p.status,'READY');assert.equal(p.pins.length,15);assert.ok(p.pins.every(r=>r.status==='READY'));assert.equal(p.members,20741);assert.equal(p.manifestEntries,20740);
 for(const component of ['Python','Electron','MarkItDown','PaddleOCR','Models','Native'])assert.ok(p.components[component].files>0,component);
 assert.equal(p.modelPayloads.length,4);assert.ok(p.modelPayloads.every(r=>r.status==='READY'));
 assert.equal(p.components.Models.files,11);
});
test('wheel inventory is lock-derived, not three invented wheel filenames',()=>{
 assert.equal(inventory.wheels.filter(w=>w.engine==='markitdown').length,35);
 const p=inventory.wheels.find(w=>w.engine==='mineru');assert.equal(p.filename,'packaging-26.3-py3-none-any.whl');
 assert.equal(p.sha256,'d7193f7c8e4e93f444fde0262bf90af30e16fa0ad0ad44cb553c87339b23cd1c');
 for(const w of inventory.wheels){assert.match(w.sha256,/^[a-f0-9]{64}$/u);assert.ok(w.version);assert.ok(w.filename.endsWith('.whl'));assert.ok(w.local.status);}
});
test('six origin mismatches remain provenance failures, not six product failures',()=>{
 const b=inventory.formalBlocker.value,d=inventory.oldDescriptor.value;
 assert.equal(b.blockedTests,6);assert.equal(b.error,'DESCRIPTOR_ORIGIN_MISMATCH');assert.notEqual(b.descriptorOriginRoot,b.currentRoot);assert.equal(d.originRoot,b.descriptorOriginRoot);assert.equal(inventory.oldDescriptor.pin.sha256,b.descriptorSha256);assert.equal(b.gateBypassApplied,false);
});
test('formal draft has zero starts, one-shot budgets, strict same-job times and fail-closed full',()=>{
 const d=formalDraft(ROOT,catalog);assert.equal(d.gAllowed,false);assert.equal(d.fullAllowed,false);assert.equal(d.productStarts,0);assert.deepEqual(d.budgets,{initMax:1,gMax:1,initUsed:0,gUsed:0,fullUsed:0});assert.deepEqual(d.strict.exitToCleanedMs,{gt:30000,lt:120000});assert.deepEqual(d.strict.cleanupToCleanedMs,{gt:30000,lt:120000});assert.equal(d.strict.sameJob,true);assert.equal(d.strict.dualJobSpecificAce,true);assert.equal(d.state,'DRAFT_BLOCKED_NOT_AUTHORIZATION');
});
test('physical inputs in safe mirror are not silently promoted to formal test passes',()=>{
 for(const w of inventory.wheels)assert.equal(w.safeMirror.status,'READY',w.filename);
 assert.equal(inventory.fixedReleaseZip.safeMirror.status,'READY');
 assert.equal(inventory.fixedReleaseZip.local.status,'MISSING');
 assert.equal(inventory.rows.filter(r=>r.primaryDisposition==='READY_INPUT_REQUIRES_EXPLICIT_STAGING').length,5);
 assert.equal(inventory.formalDraft.fullAllowed,false);
});
test('old descriptor once and audit bytes remain unchanged and new test is registered',async()=>{
 assert.equal(inventory.preservationUnchanged,true);assert.deepEqual(inventory.preservationBefore,inventory.preservationPins);
 const categories=await readFile(join(ROOT,'tools/regression/categories.mjs'),'utf8');
 assert.equal(categories.split("'tests/product/wb08-c04-preflight.test.mjs'").length-1,1);
 for(const row of inventory.tools.filter(t=>t.logical.startsWith('tools/wb08/c04-preflight/'))){assert.equal(row.current.sha256,sha(await readFile(join(ROOT,row.logical))));}
 const attrs=await readFile(join(ROOT,'tools/wb08/.gitattributes'),'utf8');
 for(const name of ['audit.mjs','catalog.json','render-checklist.mjs']){assert.match(attrs,new RegExp(`^c04-preflight/${name.replace('.','\\.')}\\s+text\\s+eol=crlf\\b`,'mu'));}
 const report=join(ROOT,'docs/verification/WB08-C04-G与full前置缺件核查-20261124.md');
 const markdown=await readFile(report,'utf8');for(const match of markdown.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/gu)){if(!match[1].startsWith('http'))assert.equal((await inspectFile(join(ROOT,'docs/verification',match[1]))).status,'READY',match[1]);}
});
test('read-only auditor imports only Node builtins and exposes no launch or file-writing APIs',()=>{
 const imports=[...source.matchAll(/from\s+['"]([^'"]+)['"]/gu)].map(x=>x[1]);assert.ok(imports.every(i=>i.startsWith('node:')),imports.join(','));
 assert.doesNotMatch(source,/node:child_process|\b(?:spawn|fork|execFile|writeFile|mkdir|unlink|rm|rename|copyFile|chmod|chown)\s*\(/u);
 assert.doesNotMatch(source,/open\([^\n]+['"](?:w|a|r\+)['"]/u);
 assert.match(source,/READ_ONLY_AUDIT_ACCEPTS_NO_FLAGS/u);
});
test('ZIP key payload verification is streaming and bounded metadata reads stay bounded',()=>{
 assert.match(source,/input\.pipe\(createInflateRaw\(\)\)/u);assert.match(source,/ZIP_OVERRUN/u);assert.match(source,/ZIP_CRC_OR_SIZE/u);assert.match(source,/maxOutputLength:16\*1024\*1024/u);
});
test('read-only path probe distinguishes missing, digest mismatch and protected origin',async()=>{
 const file=join(ROOT,'tools/wb08/c04-preflight/catalog.json');
 const raw=await readFile(file);assert.equal((await inspectFile(file,{sha256:sha(raw)})).status,'READY');assert.equal((await inspectFile(file,{sha256:'0'.repeat(64)})).status,'MISMATCH');
 assert.equal((await inspectFile(join(ROOT,'tools/wb08/c04-preflight/never-created-input'))).status,'MISSING');
 assert.equal((await inspectFile(join(ROOT,'desktop/native/SidecarHost.cs'))).status,'READY','repository desktop source is not the protected user Desktop');
 const blocked=await inspectFile('C:/Users/29628/Desktop/2026案件脱敏软件/AGENTS.md');assert.equal(blocked.status,'UNREADABLE');assert.equal(blocked.reason,'PROTECTED_SCOPE_NOT_READ');
 for(const p of ['../x','x/../y','x\\y','C:/x','/x'])assert.throws(()=>inside(ROOT,p));
});
