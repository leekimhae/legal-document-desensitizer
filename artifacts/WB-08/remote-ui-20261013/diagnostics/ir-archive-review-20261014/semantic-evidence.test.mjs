import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {routeRecordSchema} from '../../../../../desktop/shared/routing-contract.ts';
import {ocrDocumentSchema,ocrResultSchema} from '../../../../../desktop/shared/ocr-contract.ts';
const dir=fileURLToPath(new URL('.',import.meta.url)),root=resolve(dir,'../../../../..');
const read=relative=>readFileSync(resolve(dir,'members',relative));
const json=relative=>JSON.parse(read(relative).toString('utf8'));
const sha=raw=>createHash('sha256').update(raw).digest('hex');
const manifest=JSON.parse(readFileSync(resolve(dir,'manifest.json'),'utf8'));
const routes=manifest.members.filter(row=>row.relativePath.endsWith('/route.json')).map(row=>json(row.relativePath));
test('all nine received routes satisfy current contracts and four successful artifacts bind exact bytes',()=>{
 assert.equal(routes.length,9);
 for(const route of routes){routeRecordSchema.parse(route);assert.equal(route.workspaceId,'cfea0e20-aa31-4b06-967f-53afd1ff32bf');}
 const succeeded=routes.filter(r=>r.status==='succeeded');assert.equal(succeeded.length,4);
 for(const r of succeeded){const raw=read(`${r.artifact.jobId}/${r.artifact.output}`);assert.equal(raw.length,r.artifact.bytes);assert.equal(sha(raw),r.artifact.sha256);}
 assert.equal(routes.filter(r=>r.errorCode==='TRANSPORT_ERROR').length,2);
 assert.equal(routes.filter(r=>r.attempts.some(a=>a.errorCode==='MODEL_LOAD_FAILED')).length,2);
});
test('actual scan markdown and image bytes match sealed OCR references and the two-page fixed oracle',()=>{
 const job='25f4152b-d075-4f94-a1bb-5db1af5b5ef3',ocr=json(job+'/ocr.json'),completion=json(job+'/ocr-complete.json');
 ocrDocumentSchema.parse(ocr);ocrResultSchema.parse(completion.result);
 const prior=resolve(dir,'../scan-output-and-format-20261014');
 for(const file of ['ocr.json','ocr-complete.json'])assert.deepEqual(read(job+'/'+file),readFileSync(resolve(prior,file)));
 for(const descriptor of [ocr.markdown,...ocr.pages.map(p=>p.image)]){const raw=read(job+'/'+descriptor.path);assert.equal(raw.length,descriptor.bytes);assert.equal(sha(raw),descriptor.sha256);}
 const oracle=JSON.parse(readFileSync(resolve(root,'tests/fixtures/WB-04/synthetic-small-scan.json'),'utf8'));
 const md=read(job+'/document.md').toString('utf8');
 assert.equal((md.match(/<a id="p\d{4}-b\d{4}"><\/a>/g)||[]).length,12);
 for(const lines of oracle.content)for(const line of lines)assert.ok(md.includes(line));
 for(const p of ocr.pages){const raw=read(job+'/'+p.image.path);assert.equal(raw.readUInt32BE(16),p.width);assert.equal(raw.readUInt32BE(20),p.height);}
});
test('normal DOCX output includes the fixed ordinary table oracle and TXT output equals its prepared source',()=>{
 const cases=JSON.parse(readFileSync(resolve(root,'tests/fixtures/T03.3/cases.json'),'utf8')).cases;
 const normal=cases.find(c=>c.id==='docx-structure');
 const docRoute=routes.find(r=>r.sourceSha256===normal.sha256&&r.status==='succeeded');
 const doc=read(docRoute.artifact.jobId+'/document.md').toString('utf8');for(const phrase of normal.contains)assert.ok(doc.includes(phrase),phrase);
 const txt=readFileSync(resolve(root,'artifacts/WB-08/preparation-20261011/fixtures/decoys/doc-08.txt'));
 const txtRoute=routes.find(r=>r.sourceSha256===sha(txt)&&r.status==='succeeded');assert.deepEqual(read(txtRoute.artifact.jobId+'/document.md'),txt);
 const pdf=readFileSync(resolve(root,'artifacts/WB-08/preparation-20261011/fixtures/mixed/text-chinese.pdf'));
 const pdfRoute=routes.find(r=>r.sourceSha256===sha(pdf)&&r.status==='succeeded');
 const fixed=['合成民事案件材料','双方约定收到货物后三十日内支付合同款项。','本文件只用于测试，不涉及任何真实案件与当事人。'];
 const generator=readFileSync(resolve(root,'tools/office/build-pdf-fixtures.py'),'utf8');for(const line of fixed)assert.ok(generator.includes(line));
 const actual=read(pdfRoute.artifact.jobId+'/document.md').toString('utf8');assert.deepEqual(actual.split(/\n+/).filter(s=>s.trim()&&s.trim()!=='\f'),fixed);
});
test('merged table is a byte-bound refusal and missing review prerequisites cannot become a corruption claim',()=>{
 const bad=routes.find(r=>r.sourceSha256==='bdd761bb47d36472ab1b536d343f1f483ccb351b9a4f540e4353926848094d77');
 assert.equal(bad.routeJobId,'79bb0975-88a9-4526-b7ce-321a027af744');assert.equal(bad.errorCode,'INTERNAL_ERROR');assert.equal(bad.artifact,undefined);
 assert.equal(manifest.members.filter(row=>!row.directory&&row.relativePath.startsWith(bad.attempts[0].jobId+'/')).length,0);
 const observed=JSON.parse(readFileSync(resolve(dir,'../../observed-run.json'),'utf8'));
 assert.equal(observed.reviewEntryObservation.userConfirmedScanRunExecuted,false);
 assert.equal(observed.reviewEntryObservation.userConfirmedResolveRunExecuted,false);
 assert.equal(observed.reviewEntryObservation.reviewReceiptCorruptionConfirmed,false);
 assert.equal(observed.reviewEntryObservation.scanAbsenceProvenByIrZip,false);
 for(const value of Object.values(observed.gates))assert.equal(value,false);
});
