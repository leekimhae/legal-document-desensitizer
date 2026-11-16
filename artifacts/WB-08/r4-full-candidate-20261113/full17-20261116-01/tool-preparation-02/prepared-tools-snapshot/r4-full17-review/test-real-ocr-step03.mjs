import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {auditCurrentStep03} from './audit-current-step03.mjs';
const root='artifacts/WB-08/r4-full-candidate-20261113/full17-20261116-01/';
const adapter='artifacts/WB-08/r4-full-candidate-20261113/full13-20261115-01/tool-preparation/step03-host-audit/derived-r17-snapshot-capture.json';
const read=name=>fs.readFileSync(root+name),hash=b=>createHash('sha256').update(b).digest('hex');
test('real preserved OCR completion rejects extra top-level fields and inconsistent page count in memory',()=>{
 for(const change of [receipt=>receipt.unrecognizedField=true,receipt=>{receipt.result.pageCount=1;receipt.result.quality.pageCount=1;}]){
   const settled=JSON.parse(read('step02-settled-originals.json').toString('utf8').replace(/^\uFEFF/,''));
   const source=settled.sources.find(s=>s.path.endsWith('ocr-complete.json'));
   const receipt=JSON.parse(Buffer.from(source.base64,'base64'));change(receipt);
   const bytes=Buffer.from(JSON.stringify(receipt)+'\n');source.base64=bytes.toString('base64');source.bytes=bytes.length;source.sha256=hash(bytes);
   assert.throws(()=>auditCurrentStep03({captureBytes:fs.readFileSync(adapter),settledBytes:Buffer.from(JSON.stringify(settled)),proofBytes:read('step01-materials.json'),snapshotManifestBytes:read('protection-and-snapshot.json'),
    compatibility:{run:'full17-20261116-01',kind:'closed-snapshot'}}),/OCR_COMPLETION|OCR_SOURCE/);
 }
});
