import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import {shaFrozenSource} from './fixtures/historical-parsing-source.mjs';
import { validateMineruHandoff } from '../../desktop/electron/sidecar/mineru-handoff.ts';
test('T03.4 real embedded PDF quality corpus', {timeout:30_000}, () => {
  const result = spawnSync(resolve('.runtime/paddleocr-cpu/python/python.exe'),['-I','-B','python-core/tests/test_pdf_quality.py'],
    {encoding:'utf8',timeout:25_000,windowsHide:true});
  assert.equal(result.status,0,`${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr,/\bOK\b/); assert.equal(result.stdout,'');
});

const identity = {workspaceId:randomUUID(),materialId:randomUUID(),jobId:randomUUID(),sourceSha256:'a'.repeat(64)};
const record = {...identity,schemaVersion:1,engine:'mineru',state:'pending-runtime',quality:{policyVersion:'pdf-text-v1',
  pageCount:1,totalChars:0,reasons:['NO_TEXT_LAYER'],pages:[{page:1,chars:0,badChars:0,imageCoveragePermille:900,reasons:['NO_TEXT_LAYER']}]}};
test('T03.4 handoff rejects cross-case/source/job bindings, content fields and inconsistent metrics', () => {
  assert.deepEqual(validateMineruHandoff(Buffer.from(JSON.stringify(record)),identity),record);
  for(const changed of [{...record,workspaceId:randomUUID()},{...record,jobId:randomUUID()},{...record,sourceSha256:'b'.repeat(64)},
    {...record,engine:'cloud'},{...record,state:'completed'},{...record,text:'PRIVATE'},
    {...record,quality:{...record.quality,totalChars:10}},{...record,quality:{...record.quality,pageCount:2}}]) {
    assert.throws(()=>validateMineruHandoff(Buffer.from(JSON.stringify(changed)),identity),{code:'INVALID_RESPONSE'});
  }
  assert.throws(()=>validateMineruHandoff(Buffer.from(JSON.stringify(record).replace('"schemaVersion":1','"schemaVersion":1,"schemaVersion":1')),identity));
});

test('T03.4 historical routing evidence binds its source and PDF corpus', async () => {
  const evidence=JSON.parse(await readFile('artifacts/T03.4/pdf-routing-acceptance.json','utf8'));
  assert.equal(evidence.task,'T03.4'); assert.equal(evidence.status,'passed'); assert.equal(evidence.temporaryRemoved,true);
  for(const key of ['mixedPageDetected','noMarkdown','sourceHashVerified','metadataOnly','restartPreserved']) assert.equal(evidence.pdfRouting[key],true);
  assert.equal(evidence.pdfRouting.state,'pending-runtime'); assert.equal(evidence.pdfRouting.pendingEngine,'mineru');
  const hash=(bytes)=>createHash('sha256').update(bytes).digest('hex');
  for(const [file,expected] of Object.entries(evidence.sourceSha256))
    assert.equal(shaFrozenSource(file),expected,file);
  const cases=JSON.parse(await readFile('tests/fixtures/T03.4/cases.json','utf8')).cases;
  assert.deepEqual(Object.keys(evidence.pdfCorpusSha256).sort(),['cases.json',...cases.map(c=>c.file)].sort());
  for(const [file,expected] of Object.entries(evidence.pdfCorpusSha256)) assert.equal(hash(await readFile(resolve('tests/fixtures/T03.4',file))),expected,file);
});
