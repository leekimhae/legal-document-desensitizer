import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {ocrDocumentSchema,ocrResultSchema,ocrQualitySchema} from '../../../../../desktop/shared/ocr-contract.ts';
import {routeRecordSchema} from '../../../../../desktop/shared/routing-contract.ts';
import {fileURLToPath} from 'node:url';

const dir=fileURLToPath(new URL('.',import.meta.url));
const source='C:/Users/29628/Desktop/最新';
const sha=raw=>createHash('sha256').update(raw).digest('hex');
const expected=[
 ['ocr.json','ocr.json',4200,'7b3dd4b118daad43227f1bbe88b3ed5c8f82652ddfb25089406674927a5c3d30'],
 ['ocr-complete.json','ocr-complete.json',1272,'7eea5bb2249c8d400707734905006c733edc767b8e7fc1967207112993d82864'],
 ['route.json','route.json',2448,'91daa971ac094f44c6168b08ef6ccbd9efc074e70163c0db10036b387773c3bc'],
 ['微信图片_20261014124912_816_2.png','docx-structure-ui.png',254746,'d057e8780254fa2b5a3e7ddd71835b2c841b0db5ddeffc40d70fd0ef4e61ac0d'],
 ['微信图片_20261014125031_817_2.png','docx-merged-table-ui.png',250159,'46035d5629bdfda255374a3b42e8a8fe2693dd4ce3eb81d1e18c82b1093bcf85'],
 ['微信图片_20261014125216_818_2.png','doc-08-ui.png',121377,'d7d6bc34d9ec42d042f463746eae722abace013ce6b63097df1b6a37cac42422'],
];
mkdirSync(dir,{recursive:true});
const files=expected.map(([originalName,path,bytes,sha256])=>{
 const raw=readFileSync(join(source,originalName));
 assert.equal(raw.length,bytes,originalName);assert.equal(sha(raw),sha256,originalName);
 const destination=join(dir,path);
 if(existsSync(destination))assert.deepEqual(readFileSync(destination),raw,path);
 else writeFileSync(destination,raw,{flag:'wx'});
 const row={originalName,path,bytes,sha256};
 if(path.endsWith('.png')){
  assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  row.width=raw.readUInt32BE(16);row.height=raw.readUInt32BE(20);
 }
 return row;
});
const json=path=>JSON.parse(readFileSync(join(dir,path),'utf8'));
const route=json('route.json'),ocr=json('ocr.json'),complete=json('ocr-complete.json');
assert.equal(route.artifact.sha256,files[0].sha256);assert.equal(route.artifact.bytes,files[0].bytes);
assert.equal(complete.result.sha256,files[0].sha256);assert.equal(complete.result.bytes,files[0].bytes);

const root=resolve(dir,'../../../../..');
ocrDocumentSchema.parse(ocr);ocrResultSchema.parse(complete.result);ocrQualitySchema.parse(complete.result.quality);routeRecordSchema.parse(route);
const oracle=JSON.parse(readFileSync(join(root,'tests/fixtures/WB-04/synthetic-small-scan.json'),'utf8'));
const fixture=readFileSync(join(root,'artifacts/WB-08/preparation-20261011/fixtures/mixed/synthetic-small-scan.pdf'));
assert.equal(fixture.length,oracle.bytes);assert.equal(sha(fixture),oracle.sha256);assert.equal(route.sourceSha256,oracle.sha256);
const actualText=ocr.pages.map(p=>ocr.blocks.filter(b=>b.page===p.page).map(b=>b.text));assert.deepEqual(actualText,oracle.content);
const officeCases=JSON.parse(readFileSync(join(root,'tests/fixtures/T03.3/cases.json'),'utf8')).cases;
const merged=officeCases.find(c=>c.id==='docx-merged-table');
const mergedBytes=readFileSync(join(root,'artifacts/WB-08/preparation-20261011/fixtures/mixed/docx-merged-table.docx'));
assert.equal(sha(mergedBytes),merged.sha256);assert.equal(merged.error,'UNSUPPORTED_DOCX_STRUCTURE');

const receipt={
 schemaVersion:1,recordedOn:'2026-10-14',
 status:'raw_artifacts_verified_pending_referenced_files_and_cleanup',
 scope:'Received scan OCR route/result/receipt bytes and three separate format UI screenshots; static evidence verification only.',
 files,
 scan:{
  materialName:'synthetic-small-scan.pdf',
  workspaceId:route.workspaceId,materialId:route.materialId,routeJobId:route.routeJobId,
  ocrJobId:route.artifact.jobId,sourceSha256:route.sourceSha256,
  completedAt:route.completedAt,durationMs:route.durationMs,mode:route.mode,
  status:route.status,finalEngine:route.finalEngine,engineVersion:route.attempts[0].engineVersion,
  mineruAttemptDurationMs:route.attempts[0].durationMs,
  samplePages:route.sample.samplePages,pageCount:ocr.pageCount,
  blocks:ocr.blocks.length,charactersPerPage:route.quality.pages.map(p=>p.chars),totalCharacters:route.quality.totalChars,
  rawArtifactDigestVerified:true,threeJsonIdentitiesVerified:true,
  pageNumbersAndCoordinateStructureVerified:true,coordinateMappingArithmeticVerified:true,
  actualTextRead:true,groundTruthVerificationPerformed:true,
  sourceFixtureByteHashVerified:true,sourceFixtureBytes:fixture.length,
  fixedOraclePath:'tests/fixtures/WB-04/synthetic-small-scan.json',fixedOracleContent:oracle.content,
  exactSyntheticTextMatched:true,oracleScope:'Only this two-page synthetic paragraph fixture; not general OCR accuracy.',
  tokenProbabilityIsHumanAccuracy:false,
  referencedFiles:[
   {path:ocr.markdown.path,bytes:ocr.markdown.bytes,sha256:ocr.markdown.sha256,received:false,verified:false},
   ...ocr.pages.map(p=>({path:p.image.path,bytes:p.image.bytes,sha256:p.image.sha256,received:false,verified:false})),
  ],
  referencedFilesVerified:false,physicalImageCoordinateAlignmentVerified:false,
  cleanupEvidenceReceived:false,ownedProcessCleanupVerified:false,globalCleanupVerified:false,
  accepted:false,
 },
 formatUiObservations:[
  {materialName:'docx-structure.docx',image:'docx-structure-ui.png',status:'succeeded',mode:'auto',finalEngine:'MarkItDown',engineVersion:'0.1.7',completedAt:'2026-10-14T04:48:33.336Z',durationMs:36470,attemptDurationMs:34794,historyCount:1,errorCode:null},
  {materialName:'docx-merged-table.docx',image:'docx-merged-table-ui.png',status:'failed',mode:'auto',finalEngine:null,engineVersion:'0.1.7',completedAt:'2026-10-14T04:50:11.146Z',durationMs:36944,attemptDurationMs:34606,historyCount:1,errorCode:'INTERNAL_ERROR'},
  {materialName:'doc-08.txt',image:'doc-08-ui.png',status:'succeeded',mode:'auto',finalEngine:'MarkItDown',engineVersion:'0.1.7',completedAt:'2026-10-14T04:51:16.339Z',durationMs:37529,attemptDurationMs:35746,historyCount:1,errorCode:null},
 ].map(row=>({...row,provenance:'manual reading of user-supplied screenshot',rawRouteReceived:false,outputArtifactReceived:false,identityBindingVerified:false,accepted:false})),
 mergedFixtureScope:{
  expectedNegative:true,fixtureBytes:mergedBytes.length,fixtureSha256:merged.sha256,
  oraclePath:'tests/fixtures/T03.3/cases.json',expectedAdapterCode:merged.error,
  existingWorkerPublicCode:'INTERNAL_ERROR',mergedCellSupport:false,
  normalTablePositiveFixture:'docx-structure.docx',targetFailureRawRouteReceived:false,
  localReproductionEvidence:'merged-fixture-local-reproduction.json',
  guidanceCorrected:true,feedbackFollowup:'Improve understandable refusal after current UI run; preserve structure guard.',
 },
 context:{
  expectedWorkspaceId:'cfea0e20-aa31-4b06-967f-53afd1ff32bf',
  expectedSyntheticSourceSha256:'120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828',
  priorReportedTargetMachine:'T',priorReportedOs:'Windows 10 Pro 18362.239 x64',
  priorReportedVcRuntime:'14.51.36247.0',
  normalEntryExplicitlyConfirmedByTheseFiles:false,
  environmentProvenByTheseFiles:false,packageAndSourceIdentityVerifiedByTheseFiles:false,
  cleanEnvironmentVerified:false,offlineVerified:false,
 },
 gates:{fullFunctionalAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09HandoffReady:false},
};
const receiptRaw=Buffer.from(JSON.stringify(receipt,null,2)+'\n');
const receiptPath=join(dir,'receipt.json');
if(existsSync(receiptPath))assert.deepEqual(readFileSync(receiptPath),receiptRaw,'existing receipt must remain unchanged');
else writeFileSync(receiptPath,receiptRaw,{flag:'wx'});
process.stdout.write(JSON.stringify({copiedFiles:files.length,receipt:'receipt.json',status:receipt.status})+'\n');
