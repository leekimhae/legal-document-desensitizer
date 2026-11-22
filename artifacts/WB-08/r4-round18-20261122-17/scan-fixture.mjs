import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {indexedZip} from '../../../tools/paddle/zip-payload.mjs';
import {digestFile} from '../../../tools/portable/zip-write.mjs';
import {checkOcrText} from '../../../tools/paddle/vm-smoke-policy.mjs';
import {json,pin} from '../r4-round18-20261122-16/assemble.mjs';
import {run} from './plan.mjs';

const admission=fileURLToPath(new URL('../final-closeout-20261112/',import.meta.url));
const portableManifest='便携清单.json';
export const policyPath='references/paddle/ocr-policy.json';

export function assertOcrAdmission(policy,sourceSha256){
 assert.equal(policy.scope,'synthetic-ocr-only');
 assert.equal(policy.productionReady,false);
 assert.ok(policy.allowedSourceSha256.includes(sourceSha256),'R18_SCAN_NOT_ALLOWLISTED');
}

export function scanFixture(candidate,repo){
 const archive=path.resolve(repo,candidate.archive);
 assert.equal(digestFile(archive),candidate.sha256);
 const zip=indexedZip(archive);
 let policy;
 try{
  const manifest=zip.read('CaseRedactor-Paddle/'+portableManifest);
  assert.equal(manifest.sha256,candidate.payloadManifestSha256);
  policy=zip.read('CaseRedactor-Paddle/'+policyPath);
  const entries=JSON.parse(manifest.data).entries.filter(row=>row.path===policyPath);
  assert.equal(entries.length,1,'R18_OCR_POLICY_NOT_UNIQUE');
  assert.deepEqual(pin(policy.data),{bytes:entries[0].bytes,sha256:entries[0].sha256});
 }finally{zip.close();}
 const materialManifest=fs.readFileSync(path.join(admission,'materials-manifest.json'));
 const index=JSON.parse(materialManifest);
 const scanRows=index.entries.filter(row=>row.role==='positive'&&row.format==='pdf_scan');
 assert.equal(scanRows.length,1,'R18_BUSINESS_SCAN_NOT_UNIQUE');
 const scan=scanRows[0];
 assert.deepEqual([scan.pages,scan.imagePages,scan.textPages,scan.oldScanReused],[2,2,0,false]);
 assert.notEqual(scan.sha256,index.excludedOldScanSha256);
 const scanBytes=fs.readFileSync(path.join(admission,scan.path));
 assert.deepEqual(pin(scanBytes),{bytes:scan.bytes,sha256:scan.sha256});
 assertOcrAdmission(JSON.parse(policy.data),scan.sha256);

 const reviewer=fs.readFileSync(path.join(admission,index.reviewerTruth));
 assert.equal(pin(reviewer).sha256,index.reviewerTruthSha256);
 const expected=JSON.parse(reviewer);
 assert.equal(expected.syntheticOnly,true);
 assert.deepEqual([expected.scan.pdfSha256,expected.scan.oldScanReused],[scan.sha256,false]);
 assert.deepEqual(expected.scan.pages.map(page=>page.page),[1,2]);
 const files=new Map([['inputs/'+scan.path,scanBytes],['inputs/truth/ocr-policy.json',policy.data]]);
 const pages=expected.scan.pages.map(row=>{
  const png=fs.readFileSync(path.join(admission,row.rasterPath));
  assert.equal(pin(png).sha256,row.rasterSha256);
  assert.equal(row.sensitiveRegions.length,1);
  const [region]=row.sensitiveRegions;
  assert.deepEqual([region.text,region.category],[expected.scan.company,'organization']);
  const image='truth/page-'+row.page+'.png';
  files.set('inputs/'+image,png);
  return {page:row.page,image,sha256:row.rasterSha256,size:[row.width,row.height],sensitive:region.text,
   category:region.category,box:region.bbox,lines:[...row.lines,expected.scan.runLabel]};
 });
 assert.equal(checkOcrText(pages.map(page=>page.lines.join('\n'))).pass,true,'R18_OCR_TEXT_TRUTH_DRIFT');
 const truth={run,sourceLabel:expected.scan.runLabel,pages,pdfSha256:scan.sha256,dpi:200,pagesWithText:0,ocrExecutions:0};
 files.set('inputs/truth/scan.json',json(truth));
 return {files,scanBytes,truth,receipt:{path:scan.path,...pin(scanBytes),pages:scan.pages,imagePages:scan.imagePages,
  textPages:scan.textPages,materialManifestSha256:pin(materialManifest).sha256,reviewerTruthSha256:pin(reviewer).sha256,
  policyPath,policySha256:policy.sha256,expectedOrganization:expected.scan.company,expectedOrganizationMentions:pages.length}};
}
