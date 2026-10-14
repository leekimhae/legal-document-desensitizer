import assert from 'node:assert/strict';
import {readFileSync,copyFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),sha=b=>createHash('sha256').update(b).digest('hex');
const sources=[['微信图片_20261014192142_818_2.png','scan.png'],['微信图片_20261014192311_819_2.png','text-pdf.png'],
 ['微信图片_20261014192432_820_2.png','txt.png'],['微信图片_20261014192556_821_2.png','docx-category-entry.png']];
const assets=sources.map(([name,path])=>{
 const sourcePath=resolve('C:/Users/29628/Desktop',name),raw=readFileSync(sourcePath),output=resolve(dir,path);
 assert.ok(!existsSync(output));assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 assert.equal(raw.subarray(12,16).toString('ascii'),'IHDR');copyFileSync(sourcePath,output);assert.deepEqual(readFileSync(output),raw);
 return {sourcePath,path,bytes:raw.length,sha256:sha(raw),width:raw.readUInt32BE(16),height:raw.readUInt32BE(20)};
});
const receipt={schemaVersion:1,scope:'four-received-parser-ui-completion-observations',sourceAndCopiesByteEqual:true,assets,
 materialResults:[
 {materialName:'synthetic-small-scan.pdf',image:'scan.png',uiStatus:'completed',mode:'auto',finalEngine:'mineru',engineVersion:'3.4.5',completedAt:'2026-10-14T10:31:12.553Z',durationMs:440854,attemptMs:403522,samplePages:[1,2],sampleReasons:['IMAGE_DOMINANT','NO_TEXT_LAYER'],ocrPageCharacters:[49,45],ocrCharacters:94,scoredBlocks:[12,12],blankRatePercent:0,abnormalRatePercent:0,meanTokenProbabilityPercent:99.8,minTokenProbabilityPercent:91.4,tokenProbabilityIsHumanAccuracy:false,routeHistoryCount:1},
 {materialName:'text-chinese.pdf',image:'text-pdf.png',uiStatus:'completed',mode:'auto',finalEngine:'markitdown',engineVersion:'0.1.7',completedAt:'2026-10-14T11:22:56.440Z',durationMs:66902,attemptMs:32472,samplePages:[1],sampleReasons:['UI_SAMPLE_TEXT_QUALITY_PASSED'],routeHistoryCount:1},
 {materialName:'doc-08.txt',image:'txt.png',uiStatus:'completed',mode:'auto',finalEngine:'markitdown',engineVersion:'0.1.7',completedAt:'2026-10-14T11:23:49.415Z',durationMs:34110,attemptMs:32424,samplePages:[],routeHistoryCount:1},
 {materialName:'docx-structure.docx',image:'docx-category-entry.png',uiStatus:'completed',mode:'auto',finalEngine:'markitdown',engineVersion:'0.1.7',completedAt:'2026-10-14T11:25:10.170Z',durationMs:34002,attemptMs:32318,samplePages:[],routeHistoryCount:1}],
 intermediatePendingCards:[{image:'text-pdf.png',materialName:'doc-08.txt'},{image:'txt.png',materialName:'docx-structure.docx'}],
 categoryPanel:{image:'docx-category-entry.png',loadButtonVisible:true,loadButtonText:'读取类别与本案识别状态',categoryListExpanded:false,savedPolicyVerified:false,scanReceiptVerified:false},
 workspaceLabel:null,workspaceId:null,currentPositiveWorkspaceBindingVerified:false,normalEntryIdentityVerifiedForTheseImages:false,
 patchedRuntimeIdentityBoundToThisSession:false,newRouteSourceJobAndBodyVerified:false,actualTargetControl:false,performanceAcceptance:false,
 functionalAcceptance:false,cleanEnvironmentVerified:false,offlineAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false,globalCleanupVerified:false};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify({assets,materialResults:receipt.materialResults,categoryPanel:receipt.categoryPanel,workspaceBindingVerified:false,functionalAcceptance:false}));
