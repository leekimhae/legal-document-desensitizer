import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const dir=fileURLToPath(new URL('.',import.meta.url));
const json=path=>JSON.parse(readFileSync(join(dir,path),'utf8'));
const sha=raw=>createHash('sha256').update(raw).digest('hex');
const receipt=json('receipt.json'),route=json('route.json'),ocr=json('ocr.json'),complete=json('ocr-complete.json');

test('six received files remain byte-exact originals, including unedited screenshot PNGs',()=>{
 const fixed=[
  ['ocr.json',4200,'7b3dd4b118daad43227f1bbe88b3ed5c8f82652ddfb25089406674927a5c3d30'],
  ['ocr-complete.json',1272,'7eea5bb2249c8d400707734905006c733edc767b8e7fc1967207112993d82864'],
  ['route.json',2448,'91daa971ac094f44c6168b08ef6ccbd9efc074e70163c0db10036b387773c3bc'],
  ['docx-structure-ui.png',254746,'d057e8780254fa2b5a3e7ddd71835b2c841b0db5ddeffc40d70fd0ef4e61ac0d'],
  ['docx-merged-table-ui.png',250159,'46035d5629bdfda255374a3b42e8a8fe2693dd4ce3eb81d1e18c82b1093bcf85'],
  ['doc-08-ui.png',121377,'d7d6bc34d9ec42d042f463746eae722abace013ce6b63097df1b6a37cac42422'],
 ];
 assert.equal(receipt.files.length,fixed.length);
 fixed.forEach(([path,bytes,hash],i)=>{
  const raw=readFileSync(join(dir,path)),row=receipt.files[i];
  assert.equal(raw.length,bytes,path);assert.equal(sha(raw),hash,path);
  assert.equal(row.path,path);assert.equal(row.bytes,bytes);assert.equal(row.sha256,hash);
  if(path.endsWith('.png')){
   assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
   assert.equal(row.width,raw.readUInt32BE(16));assert.equal(row.height,raw.readUInt32BE(20));
  }
 });
});
test('scan route, completion receipt and OCR digest bind the same source, workspace, material and engine job',()=>{
 const expected={workspaceId:'cfea0e20-aa31-4b06-967f-53afd1ff32bf',materialId:'3654a950-2266-4b1f-9d81-44c52a649d1b',routeJobId:'dccf7b40-2813-4efa-9101-55e6ea2ff733',ocrJobId:'25f4152b-d075-4f94-a1bb-5db1af5b5ef3',sourceSha256:'120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828'};
 assert.equal(route.workspaceId,expected.workspaceId);assert.equal(complete.workspaceId,expected.workspaceId);
 assert.equal(route.materialId,expected.materialId);assert.equal(complete.materialId,expected.materialId);
 assert.equal(route.routeJobId,expected.routeJobId);assert.equal(route.artifact.jobId,expected.ocrJobId);
 assert.equal(route.attempts[0].jobId,expected.ocrJobId);assert.equal(complete.jobId,expected.ocrJobId);
 assert.notEqual(expected.ocrJobId,expected.routeJobId);
 [route,route.sample,ocr,complete.result].forEach(value=>assert.equal(value.sourceSha256,expected.sourceSha256));
 const raw=readFileSync(join(dir,'ocr.json'));
 [route.artifact,complete.result].forEach(value=>{assert.equal(value.output,'ocr.json');assert.equal(value.bytes,raw.length);assert.equal(value.sha256,sha(raw));});
 for(const [key,value] of Object.entries(expected))assert.equal(receipt.scan[key],value,key);
 assert.equal(route.status,'succeeded');assert.equal(route.finalEngine,'mineru');assert.equal(complete.result.state,'ocr-complete');assert.equal(ocr.engine,'mineru');
 [route,ocr,complete.result].forEach(value=>assert.equal(value.productionReady,false));
});
test('scan completion and page quality match the prior UI card while retaining confidence/accuracy distinction',()=>{
 assert.equal(route.completedAt,'2026-10-14T03:27:11.608Z');assert.equal(route.durationMs,427682);
 assert.equal(route.mode,'auto');assert.equal(route.attempts.length,1);assert.equal(route.attempts[0].engineVersion,'3.4.5');assert.equal(route.attempts[0].durationMs,394949);
 assert.deepEqual(route.sample.samplePages,[1,2]);assert.deepEqual(route.sample.reasons,['IMAGE_DOMINANT','NO_TEXT_LAYER']);
 assert.equal(route.quality.totalChars,94);assert.deepEqual(route.quality.pages.map(p=>p.chars),[49,45]);
 const {sampleComparison,...quality}=route.quality;assert.deepEqual(quality,complete.result.quality);
 assert.deepEqual(sampleComparison.map(p=>p.verdict),['recovered','recovered']);
 assert.equal(route.quality.totalBadChars,0);assert.equal(route.quality.blankRatePermille,0);assert.equal(route.quality.garbledRatePermille,0);
 assert.deepEqual(route.quality.lowConfidencePages,[]);assert.equal(route.quality.confidence.scoredBlocks,12);assert.equal(route.quality.confidence.totalBlocks,12);
 assert.equal(receipt.scan.tokenProbabilityIsHumanAccuracy,false);assert.equal(receipt.scan.groundTruthVerificationPerformed,true);
});
test('two-page OCR has 12 uniquely numbered text blocks and finite in-bounds coordinates with consistent affine mapping',()=>{
 assert.equal(ocr.pageCount,2);assert.equal(complete.result.pageCount,2);assert.equal(route.sample.pageCount,2);
 assert.deepEqual(ocr.pages.map(p=>p.page),[1,2]);assert.equal(ocr.blocks.length,12);
 assert.equal(new Set(ocr.blocks.map(b=>b.id)).size,12);
 const counts=[0,0];
 for(const p of ocr.pages){
  assert.ok(Number.isInteger(p.width)&&p.width>0);assert.ok(Number.isInteger(p.height)&&p.height>0);
  assert.equal(p.cropBox.length,4);assert.equal(p.pixelToPdf.length,6);assert.equal(p.rotation,0);
  assert.ok([...p.cropBox,...p.pixelToPdf,p.pdfWidth,p.pdfHeight].every(Number.isFinite));
 }
 for(const b of ocr.blocks){
  const p=ocr.pages.find(p=>p.page===b.page);assert.ok(p);assert.equal(b.kind,'paragraph');assert.equal(typeof b.text,'string');assert.ok(b.text.length>0);
  counts[b.page-1]+=b.text.length;
  assert.equal(b.bbox.length,4);assert.equal(b.pdfQuad.length,8);assert.ok([...b.bbox,...b.pdfQuad].every(Number.isFinite));
  const [x0,y0,x1,y1]=b.bbox;assert.ok(x0>=0&&y0>=0&&x1>x0&&y1>y0&&x1<=p.width&&y1<=p.height);
  const [a,bb,c,d,e,f]=p.pixelToPdf,points=[[x0,y0],[x1,y0],[x1,y1],[x0,y1]];
  points.forEach(([x,y],i)=>{
   assert.ok(Math.abs((a*x+c*y+e)-b.pdfQuad[i*2])<1e-7,b.id);
   assert.ok(Math.abs((bb*x+d*y+f)-b.pdfQuad[i*2+1])<1e-7,b.id);
   assert.ok(b.pdfQuad[i*2]>=p.cropBox[0]&&b.pdfQuad[i*2]<=p.cropBox[2]);
   assert.ok(b.pdfQuad[i*2+1]>=p.cropBox[1]&&b.pdfQuad[i*2+1]<=p.cropBox[3]);
  });
 }
 assert.deepEqual(counts,[49,45]);
});
test('separate format UI cards preserve two successes and merged-table INTERNAL_ERROR with no invented raw output binding',()=>{
 const rows=receipt.formatUiObservations;assert.equal(rows.length,3);
 assert.deepEqual(rows.map(r=>r.materialName),['docx-structure.docx','docx-merged-table.docx','doc-08.txt']);
 assert.deepEqual(rows.map(r=>r.status),['succeeded','failed','succeeded']);
 assert.deepEqual(rows.map(r=>r.completedAt),['2026-10-14T04:48:33.336Z','2026-10-14T04:50:11.146Z','2026-10-14T04:51:16.339Z']);
 assert.deepEqual(rows.map(r=>r.durationMs),[36470,36944,37529]);assert.deepEqual(rows.map(r=>r.attemptDurationMs),[34794,34606,35746]);
 assert.deepEqual(rows.map(r=>r.finalEngine),['MarkItDown',null,'MarkItDown']);assert.deepEqual(rows.map(r=>r.errorCode),[null,'INTERNAL_ERROR',null]);
 for(const r of rows){assert.equal(r.mode,'auto');assert.equal(r.engineVersion,'0.1.7');assert.equal(r.historyCount,1);for(const key of ['rawRouteReceived','outputArtifactReceived','identityBindingVerified','accepted'])assert.equal(r[key],false,key);}
});
test('referenced markdown/page images, environment, process cleanup and all full gates stay unverified',()=>{
 assert.equal(receipt.status,'raw_artifacts_verified_pending_referenced_files_and_cleanup');
 assert.equal(receipt.scan.rawArtifactDigestVerified,true);assert.equal(receipt.scan.threeJsonIdentitiesVerified,true);
 assert.equal(receipt.scan.referencedFiles.length,3);assert.deepEqual(receipt.scan.referencedFiles.map(r=>r.path),['document.md','pages/page-0001.png','pages/page-0002.png']);
 assert.equal(receipt.scan.referencedFiles[0].sha256,ocr.markdown.sha256);
 receipt.scan.referencedFiles.forEach(r=>{assert.equal(r.received,false);assert.equal(r.verified,false);});
 for(const key of ['referencedFilesVerified','physicalImageCoordinateAlignmentVerified','cleanupEvidenceReceived','ownedProcessCleanupVerified','globalCleanupVerified','accepted'])assert.equal(receipt.scan[key],false,key);
 for(const key of ['normalEntryExplicitlyConfirmedByTheseFiles','environmentProvenByTheseFiles','packageAndSourceIdentityVerifiedByTheseFiles','cleanEnvironmentVerified','offlineVerified'])assert.equal(receipt.context[key],false,key);
 for(const [key,value] of Object.entries(receipt.gates))assert.equal(value,false,key);
});
