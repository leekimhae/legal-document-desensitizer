import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,resolve,basename} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..');
const load=async path=>import(pathToFileURL(resolve(root,path)).href);
const {strictJson}=await load('desktop/electron/ipc/strict-json.ts');
const {routeRecordSchema}=await load('desktop/shared/routing-contract.ts');
const {ocrDocumentSchema,ocrResultSchema}=await load('desktop/shared/ocr-contract.ts');
const {sensitiveResolutionReceiptSchema}=await load('desktop/shared/sensitive-contract.ts');
const {verifyContainer}=await load('desktop/electron/case/commit-container.ts');
const {parseActivation}=await load('desktop/shared/activation-contract.ts');
const sha=b=>createHash('sha256').update(b).digest('hex'),read=p=>readFileSync(resolve(dir,p));
const json=p=>strictJson(new TextDecoder('utf-8',{fatal:true}).decode(read(p)));
const manifest=json('archive-manifest.json');
for(const archive of manifest.assets){assert.equal(sha(read(archive.path)),archive.sha256);for(const member of archive.members)if(!member.directory){assert.equal(read(member.path).length,member.bytes);assert.equal(sha(read(member.path)),member.sha256);}}
const objectDirs=readdirSync(resolve(dir,'resolved/objects'));assert.equal(objectDirs.length,1);
const objectPath=`resolved/objects/${objectDirs[0]}/container.json`,objectBytes=read(objectPath),verdict=verifyContainer(objectBytes);assert.equal(verdict.ok,true);
const container=verdict.container,payload=sensitiveResolutionReceiptSchema.parse(container.payload);
assert.deepEqual(payload,sensitiveResolutionReceiptSchema.parse(container.resultPayload));
const successors=readdirSync(resolve(dir,'resolved/successors'));assert.equal(successors.length,1);
const activationBytes=read('resolved/successors/'+successors[0]),activation=parseActivation(activationBytes);
assert.equal(activation.workspaceId,'6c0b6283-3d31-4ec1-addc-cdc81b1176fc');assert.equal(activation.resourceKey,'resolve');assert.equal(activation.sequence,1);assert.equal(activation.object.kind,'container');
assert.equal(activation.object.generationId,objectDirs[0]);assert.equal(activation.object.sha256,sha(objectBytes));assert.equal(activation.object.bytes,objectBytes.length);assert.equal(activation.object.containerAction,container.action);assert.equal(activation.operationId,container.operationId);assert.equal(activation.requestDigest,container.requestDigest);
assert.equal(successors[0],`next-${activation.predecessorDigest}.json`);assert.equal(container.preStateDigest,null);
const receivedFiles=manifest.assets.find(a=>a.path==='parsed-source.zip').members.filter(m=>!m.directory),routeMembers=receivedFiles.filter(m=>m.path.endsWith('/route.json'));
const routes=routeMembers.map(m=>({path:m.path,record:routeRecordSchema.parse(json(m.path))}));assert.equal(routes.length,4);
const bindings=[],pageFacts=[];
for(const document of payload.documents){
 const candidates=routes.filter(r=>r.record.materialId===document.documentId);assert.equal(candidates.length,1);
 const {path:routePath,record:route}=candidates[0];assert.equal(route.workspaceId,activation.workspaceId);assert.equal(route.status,'succeeded');
 assert.equal(basename(dirname(routePath)),route.routeJobId);assert.equal(route.productionReady,false);
 const artifact=route.artifact,artifactPath=`parsed/${artifact.jobId}/${artifact.output}`,artifactBytes=read(artifactPath);
 assert.equal(artifactBytes.length,artifact.bytes);assert.equal(sha(artifactBytes),artifact.sha256);
 let text,blockCount=0;
 if(route.finalEngine==='mineru'){
  const completion=json(`parsed/${artifact.jobId}/ocr-complete.json`),result=ocrResultSchema.parse(completion.result),ocr=ocrDocumentSchema.parse(json(artifactPath));
  assert.equal(completion.workspaceId,activation.workspaceId);assert.equal(completion.materialId,document.documentId);assert.equal(completion.jobId,artifact.jobId);assert.equal(result.sha256,artifact.sha256);assert.equal(result.bytes,artifact.bytes);assert.equal(result.sourceSha256,route.sourceSha256);assert.equal(ocr.sourceSha256,route.sourceSha256);assert.equal(result.pageCount,ocr.pageCount);
  assert.equal(ocr.pageCount,2);assert.equal(ocr.blocks.length,12);blockCount=ocr.blocks.length;
  for(const page of ocr.pages){
   const bytes=read(`parsed/${artifact.jobId}/${page.image.path}`);assert.equal(bytes.length,page.image.bytes);assert.equal(sha(bytes),page.image.sha256);assert.equal(bytes.subarray(0,16).toString('hex'),'89504e470d0a1a0a0000000d49484452');assert.equal(bytes.readUInt32BE(16),page.width);assert.equal(bytes.readUInt32BE(20),page.height);assert.equal(bytes[24],8);assert.ok([2,6].includes(bytes[25]));
   pageFacts.push({documentId:document.documentId,page:page.page,width:page.width,height:page.height,bytes:bytes.length,sha256:page.image.sha256,blocks:ocr.blocks.filter(b=>b.page===page.page).length});
  }
  const markdown=read(`parsed/${artifact.jobId}/${ocr.markdown.path}`);assert.equal(markdown.length,ocr.markdown.bytes);assert.equal(sha(markdown),ocr.markdown.sha256);
  text=ocr.pages.flatMap(p=>ocr.blocks.filter(b=>b.page===p.page).map(b=>b.text)).join('\n');
 }else{assert.equal(route.finalEngine,'markitdown');text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(artifactBytes);}
 assert.equal(Array.from(text).length,document.textLength);assert.equal(sha(text),document.textSha256);
 bindings.push({documentId:document.documentId,routePath,routeJobId:route.routeJobId,artifactJobId:artifact.jobId,engine:route.finalEngine,sourceSha256:route.sourceSha256,artifactSha256:artifact.sha256,textLength:Array.from(text).length,textSha256:sha(text),blockCount});
}
assert.equal(bindings.length,4);assert.deepEqual(bindings.map(b=>b.textLength),[105,153,134,58]);assert.deepEqual(bindings.map(b=>b.engine),['mineru','markitdown','markitdown','markitdown']);
const review={schemaVersion:1,scope:'received-zip-integrity-real-contracts-and-cross-artifact-text-ocr-bindings',workspaceId:activation.workspaceId,
 resolution:{generationId:objectDirs[0],containerAction:container.action,containerBytes:objectBytes.length,containerFileSha256:sha(objectBytes),containerSelfSha256:container.containerSha256,stableDigest:container.stableDigest,activationSha256:sha(activationBytes),epochId:activation.epochId,sequence:activation.sequence,predecessorDigest:activation.predecessorDigest,objectReferenceVerified:true,payloadSchemaVerified:true,documentOrder:payload.documents.map(d=>d.documentId),stats:payload.stats},
 bindings,pages:pageFacts,totalTextLength:bindings.reduce((s,b)=>s+b.textLength,0),allReceivedTextHashesMatchResolve:true,receivedPageHashesMatchOcr:true,
 storageFormatAnchorReceived:false,genesisVerified:false,targetCurrentHeadVerified:false,targetHasNoLaterRecordsVerified:false,targetImportedOriginalBytesVerified:false,targetRuntimeReplayed:false,
 expectedFirstNonOcrDocument:bindings.find(b=>b.engine!=='mineru').documentId,codeRequiresOcrForEveryResolutionDocument:true,
 targetObservedInternalRefusalBranchVerified:false,productFixApplied:false,targetRetestPassed:false,
 functionalAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false};
writeFileSync(resolve(dir,'semantic-review.json'),JSON.stringify(review,null,2)+'\n');
console.log(JSON.stringify({workspaceId:review.workspaceId,bindings:bindings.map(({documentId,engine,textLength,textSha256})=>({documentId,engine,textLength,textSha256})),pages:pageFacts.length,genesisVerified:false,targetCurrentHeadVerified:false}));
