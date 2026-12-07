import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { SidecarConversation } from '../../desktop/electron/ipc/sidecar-codec.ts';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import { mkdtemp,mkdir,open,readFile,stat,writeFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { qualityReport } from './fixtures/ocr-quality.mjs';
const hash='a'.repeat(64);
test('OCR Python normalization and real PDFium rotation/crop regressions',()=>{
 const py=existsSync('.runtime/paddleocr-cpu/python/python.exe')?'.runtime/paddleocr-cpu/python/python.exe':'.runtime/mineru-3.4.5-cpu/python/python.exe';
 const normalization=py.includes('paddleocr-cpu')?'test_paddle_ocr.py':'test_mineru_ocr.py';
 for(const file of [normalization,'test_mineru_geometry.py']){
  const result=spawnSync(py,['-I','-B','-m','unittest','discover','-s','python-core/tests','-p',file],{windowsHide:true,encoding:'utf8',timeout:30000});
  assert.equal(result.status,0,result.stderr);assert.match(result.stderr,/\bOK\b/);
 }
});
function fixture(){return {schemaVersion:1,engine:'mineru',productionReady:false,sourceSha256:hash,pageCount:1,
 markdown:{path:'document.md',sha256:hash,bytes:4},
 pages:[{page:1,width:200,height:200,pdfWidth:200,pdfHeight:200,rotation:0,cropBox:[10,10,210,210],pixelToPdf:[1,0,0,-1,10,210],image:{path:'pages/page-0001.png',sha256:hash,bytes:100}}],
 blocks:[{id:'p0001-b0001',kind:'paragraph',sourceType:'text',page:1,bbox:[20,40,100,120],pdfQuad:[30,170,110,170,110,90,30,90],text:'合成文本',html:null,crop:null}]};}
test('OCR provenance validates pixel and PDF coordinate correspondence',async()=>{
 assert.ok(existsSync('desktop/shared/ocr-contract.ts'),'OCR provenance contract must exist');
 const {ocrDocumentSchema}=await import('../../desktop/shared/ocr-contract.ts');
 assert.equal(ocrDocumentSchema.safeParse(fixture()).success,true);
 for(const mutate of [d=>d.blocks[0].page=2,d=>d.blocks[0].bbox[0]=-1,d=>d.blocks[0].pdfQuad[0]=31,d=>d.pages[0].image.path='../private.png',d=>d.blocks.push({...d.blocks[0]}),d=>d.pages[0].pixelToPdf[0]=NaN,d=>d.blocks[0].crop={path:'pages/page-0001.png',sha256:hash,bytes:100}]){
  const doc=fixture();mutate(doc);assert.equal(ocrDocumentSchema.safeParse(doc).success,false);
 }
});
test('Main verifies OCR image hashes and rejects unlisted artifacts before completion',async()=>{
 assert.ok(existsSync('desktop/electron/sidecar/mineru-ocr-service.ts'),'OCR service must validate artifacts');
 const {validateOcrArtifacts}=await import('../../desktop/electron/sidecar/mineru-ocr-service.ts');
 const root=await mkdtemp(join(tmpdir(),'t043-artifacts-')),broker=new NativePathBroker();
 try{
  await mkdir(join(root,'pages'));const png=Buffer.alloc(33);Buffer.from('89504e470d0a1a0a0000000d49484452','hex').copy(png);png.writeUInt32BE(200,16);png.writeUInt32BE(200,20);
  const digest=b=>createHash('sha256').update(b).digest('hex');
  const doc=fixture();doc.markdown={path:'document.md',sha256:digest(Buffer.from('text')),bytes:4};doc.pages[0].image={path:'pages/page-0001.png',sha256:digest(png),bytes:png.length};
  const raw=Buffer.from(JSON.stringify(doc));await writeFile(join(root,'ocr.json'),raw);await writeFile(join(root,'document.md'),'text');await writeFile(join(root,'pages/page-0001.png'),png);
  const info=await broker.inspect(root),result={engine:'mineru',state:'ocr-complete',output:'ocr.json',sha256:digest(raw),bytes:raw.length,sourceSha256:hash,pageCount:1,quality:qualityReport(1),productionReady:false};
  assert.equal((await validateOcrArtifacts(broker,root,info.identity,result)).blocks[0].text,'合成文本');
  await writeFile(join(root,'ocr-complete.json'),'{}');
  await assert.rejects(validateOcrArtifacts(broker,root,info.identity,result));
  assert.equal((await validateOcrArtifacts(broker,root,info.identity,result,{includeCompletionReceipt:true})).blocks[0].text,'合成文本');
  await writeFile(join(root,'unknown.json'),'{}');
  await assert.rejects(validateOcrArtifacts(broker,root,info.identity,result,{includeCompletionReceipt:true}));
  await rm(join(root,'unknown.json'));await rm(join(root,'ocr-complete.json'));
  await writeFile(join(root,'surprise.txt'),'secret');await assert.rejects(validateOcrArtifacts(broker,root,info.identity,result));
  await rm(join(root,'surprise.txt'));await writeFile(join(root,'pages/page-0001.png'),Buffer.alloc(33));await assert.rejects(validateOcrArtifacts(broker,root,info.identity,result));
 }finally{await broker.close();await rm(root,{recursive:true,force:true});}
});

test('Main counts manifest bytes in the aggregate artifact limit before reading assets',async()=>{
 const {validateOcrArtifacts}=await import('../../desktop/electron/sidecar/mineru-ocr-service.ts');
 const doc=fixture();doc.pages=[];doc.pageCount=128;
 for(let n=1;n<=doc.pageCount;n++)doc.pages.push({...fixture().pages[0],page:n,image:{path:`pages/page-${String(n).padStart(4,'0')}.png`,sha256:hash,bytes:32*1024**2-(n===1?1000:0)}});
 for(const markdownBytes of [1,2000]){
  doc.markdown.bytes=markdownBytes;const raw=Buffer.from(JSON.stringify(doc));assert.ok(raw.length>1000);
  let assetRead=false;
  const broker={inspect:async path=>{if(!path.endsWith('ocr.json')){assetRead=true;throw Error('Asset read before aggregate check');}return {directory:false,bytes:raw.length,identity:'manifest'};},hash:async()=>hash,read:async()=>raw};
  await assert.rejects(validateOcrArtifacts(broker,'C:/synthetic','directory',{engine:'mineru',state:'ocr-complete',output:'ocr.json',sha256:createHash('sha256').update(raw).digest('hex'),bytes:raw.length,sourceSha256:hash,pageCount:doc.pageCount,quality:qualityReport(doc.pageCount),productionReady:false}),{code:'DOCUMENT_LIMIT_EXCEEDED'});
  assert.equal(assetRead,false);
 }
});

test('PDF manifests over 1 MiB are read in chunks and over 64 MiB return the document limit',async()=>{
 const {validateOcrArtifacts}=await import('../../desktop/electron/sidecar/mineru-ocr-service.ts');
 const root=await mkdtemp(join(tmpdir(),'ocr-large-pdf-')),chunks=[];
 const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
 const broker={
  inspect:async path=>{const info=await stat(path);return {directory:info.isDirectory(),bytes:info.size,identity:path};},
  hash:async path=>digest(await readFile(path)),
  readChunk:async(path,offset,size,{identity,maxBytes})=>{
   assert.equal(identity,path);assert.equal(maxBytes,64*1024**2);chunks.push([offset,size]);
   const file=await open(path,'r'),bytes=Buffer.alloc(size);
   try{assert.equal((await file.read(bytes,0,size,offset)).bytesRead,size);return bytes;}finally{await file.close();}
  },
 };
 try{
  const doc=fixture(),png=Buffer.alloc(33);
  Buffer.from('89504e470d0a1a0a0000000d49484452','hex').copy(png);
  png.writeUInt32BE(200,16);png.writeUInt32BE(200,20);
  doc.blocks[0].text='证'.repeat(360000);
  doc.markdown.sha256=digest('text');
  doc.pages[0].image={...doc.pages[0].image,bytes:png.length,sha256:digest(png)};
  await mkdir(join(root,'pages'));await writeFile(join(root,doc.pages[0].image.path),png);
  await writeFile(join(root,'document.md'),'text');
  const raw=Buffer.from(JSON.stringify(doc));assert.ok(raw.length>1024**2);
  await writeFile(join(root,'ocr.json'),raw);
  const {identity}=await broker.inspect(root);
  const options={sourcePath:'test.pdf'},result={engine:'mineru',state:'ocr-complete',output:'ocr.json',sourceSha256:hash,pageCount:1,quality:qualityReport(1,360000),bytes:raw.length,sha256:digest(raw),productionReady:false};
  const validated=await validateOcrArtifacts(broker,root,identity,result,options);
  assert.equal(validated.blocks[0].text,doc.blocks[0].text);
  assert.deepEqual(chunks,[[0,1024**2],[1024**2,raw.length-1024**2]]);
  let reads=0;
  await assert.rejects(validateOcrArtifacts({...broker,readChunk:async()=>{reads++;return Buffer.alloc(1);}},root,identity,result,options),{code:'INVALID_RESPONSE'});
  assert.equal(reads,1,'a truncated first chunk must be rejected immediately');
  // File metadata suffices to reject the excessive manifest without allocating its bytes.
  const oversized={...result,bytes:64*1024**2+1};
  await assert.rejects(validateOcrArtifacts({inspect:async()=>({directory:false,bytes:oversized.bytes,identity})},root,identity,oversized,options),{code:'DOCUMENT_LIMIT_EXCEEDED'});
 }finally{await rm(root,{recursive:true,force:true});}
});
test('Main rejects a crop whose matching hash hides dimensions inconsistent with its pixel region',async()=>{
 const {validateOcrArtifacts}=await import('../../desktop/electron/sidecar/mineru-ocr-service.ts');
 const root=await mkdtemp(join(tmpdir(),'t043-crop-')),broker=new NativePathBroker();
 try{
  await mkdir(join(root,'pages'));await mkdir(join(root,'crops'));
  const png=(width,height)=>{const bytes=Buffer.alloc(33);Buffer.from('89504e470d0a1a0a0000000d49484452','hex').copy(bytes);bytes.writeUInt32BE(width,16);bytes.writeUInt32BE(height,20);return bytes;};
  const digest=b=>createHash('sha256').update(b).digest('hex'),page=png(200,200),crop=png(79,80),markdown=Buffer.from('text');
  const doc=fixture();doc.blocks[0]={...doc.blocks[0],kind:'image',sourceType:'image',crop:{path:'crops/p0001-b0001.png',sha256:digest(crop),bytes:crop.length}};
  doc.markdown={path:'document.md',sha256:digest(markdown),bytes:markdown.length};doc.pages[0].image={path:'pages/page-0001.png',sha256:digest(page),bytes:page.length};
  const raw=Buffer.from(JSON.stringify(doc));
  await writeFile(join(root,'ocr.json'),raw);await writeFile(join(root,'document.md'),markdown);await writeFile(join(root,'pages/page-0001.png'),page);await writeFile(join(root,'crops/p0001-b0001.png'),crop);
  const info=await broker.inspect(root),result={engine:'mineru',state:'ocr-complete',output:'ocr.json',sha256:digest(raw),bytes:raw.length,sourceSha256:hash,pageCount:1,quality:qualityReport(1),productionReady:false};
  await assert.rejects(validateOcrArtifacts(broker,root,info.identity,result),{code:'INVALID_RESPONSE'});
 }finally{await broker.close();await rm(root,{recursive:true,force:true});}
});
test('cancellation during post-exit cleanup prevents the Main completion receipt',async()=>{
 const {completeOcrConversation}=await import('../../desktop/electron/sidecar/mineru-ocr-service.ts');
 const root=await mkdtemp(join(tmpdir(),'t043-receipt-')),broker=new NativePathBroker(),controller=new AbortController();
 try{
  const info=await broker.inspect(root);let resolveConversation;
  const conversation=new Promise(resolve=>{resolveConversation=resolve;});
  const result={engine:'mineru',state:'ocr-complete',output:'ocr.json',sha256:hash,bytes:100,sourceSha256:hash,pageCount:1,quality:qualityReport(1),productionReady:false};
  const pending=completeOcrConversation(conversation,controller.signal,broker,root,info.identity,{workspaceId:randomUUID(),materialId:randomUUID(),jobId:randomUUID()},{path:'source.pdf',sha256:hash});
  controller.abort();resolveConversation({type:'result',result});
  await assert.rejects(pending,{code:'CANCELLED'});
  assert.equal(existsSync(join(root,'ocr-complete.json')),false);
 }finally{await broker.close();await rm(root,{recursive:true,force:true});}
});
test('long OCR renews only its active bounded lease and stops after cleanup or renewal failure',async t=>{
 const {maintainOcrLease}=await import('../../desktop/electron/sidecar/mineru-ocr-service.ts');
 let now=0;
 t.mock.method(performance,'now',()=>now);t.mock.timers.enable({apis:['setInterval']});
 const renewals=[];let failures=0;
 const tick=()=>{now+=450000;t.mock.timers.tick(450000);};
 const stop=maintainOcrLease(24*60*60*1000,ttl=>renewals.push(ttl),()=>failures++);
 tick();tick();assert.deepEqual(renewals,[900000,900000,900000]);
 stop();tick();assert.equal(renewals.length,3);
 let calls=0;
 maintainOcrLease(24*60*60*1000,()=>{if(++calls===2)throw Error('expired');},()=>failures++);
 tick();tick();assert.equal(failures,1);assert.equal(calls,2);
});
test('OCR protocol binds results to the requested source and rejects init results',()=>{
 const req={protocolVersion:1,type:'request',method:'mineru.ocr',requestId:randomUUID(),jobId:randomUUID(),caseId:randomUUID(),timeoutMs:840000,
  params:{inputPath:'C:\\private\\input.pdf',outputPath:'C:\\private\\ocr.json',inputIdentity:'00000001:0000000000000001',outputDirectoryIdentity:'00000001:0000000000000002',format:'pdf',sourceSha256:hash}};
 const conversation=new SidecarConversation(req);
 const terminal={protocolVersion:1,type:'result',requestId:req.requestId,jobId:req.jobId,caseId:req.caseId,sequence:1,result:{engine:'mineru',state:'ocr-complete',output:'ocr.json',sourceSha256:hash,sha256:hash,bytes:100,pageCount:1,quality:qualityReport(1),productionReady:false}};
 assert.equal(conversation.accept(terminal).result.output,'ocr.json');
 assert.throws(()=>new SidecarConversation(req).accept({...terminal,result:{...terminal.result,sourceSha256:'b'.repeat(64)}}),/PROTOCOL_ERROR/);
 assert.throws(()=>new SidecarConversation(req).accept({...terminal,result:{engine:'mineru',state:'ready',device:'cpu',modelRevision:'bff20d4ae2bf202df9f45284b4d43681555a97ed',productionReady:false}}),/PROTOCOL_ERROR/);
});
test('OCR table structure rejects executable HTML and keeps its original region',async()=>{
 assert.ok(existsSync('desktop/shared/ocr-contract.ts'));
 const {ocrDocumentSchema}=await import('../../desktop/shared/ocr-contract.ts');
 const doc=fixture(),b=doc.blocks[0];b.kind='table';b.sourceType='table';b.html='<table><tr><td>A</td></tr></table>';b.crop={path:'crops/p0001-b0001.png',sha256:hash,bytes:100};
 assert.equal(ocrDocumentSchema.safeParse(doc).success,true);
 for(const html of ['<img src="https://example.com">','<table onclick="alert(1)"></table>','<script>alert(1)</script>','<a href="file:///C:/secret">x</a>']){
  b.html=html;assert.equal(ocrDocumentSchema.safeParse(doc).success,false);
 }
});
