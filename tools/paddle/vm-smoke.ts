// A bounded production-service import/parse check. Never invokes the R4 driver.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,open,copyFile} from 'node:fs/promises';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {WorkspaceStore} from '../../desktop/electron/workspace/workspace-store.ts';
import {importSelected,importedInputs} from '../../desktop/electron/import/import-store.ts';
import {ParsingBatchService} from '../../desktop/electron/sidecar/parsing-batch-service.ts';
import {routeRecordSchema} from '../../desktop/shared/routing-contract.ts';
import {ocrDocumentSchema} from '../../desktop/shared/ocr-contract.ts';
// @ts-ignore -- reviewed local pure policy, also tested directly by Node.
import {selectedSamples,assertPhaseAdmission,checkOcrText,checkOrdinaryText} from './vm-smoke-policy.mjs';

const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const install=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const testRoot='C:\\Users\\Public\\Documents\\PaddleProductTest-20261115';
const samples='C:\\WB08独立验收-R4-20261113\\WB08终测-20261112\\materials\\positive';
const args=process.argv.slice(2);
assert.equal(args.length,2,'phase and package SHA required');
const [phase,packageSha256]=args;
assert.equal(process.env.COMPUTERNAME,'DESKTOP-NTBK127');
assert.ok(/^[\x20-\x7e]+$/.test(install),'ASCII installation root required');
const prior=phase==='six'?JSON.parse(await readFile(join(testRoot,'single','report.json'),'utf8')):null;
assertPhaseAdmission(phase,prior,packageSha256);
const deployment=JSON.parse((await readFile(join(testRoot,'deployment.json'),'utf8')).replace(/^\uFEFF/,''));
assert.equal(deployment.packageSha256,packageSha256);
assert.equal(deployment.install,install);
const proof=JSON.parse((await readFile(join(testRoot,'network-offline.json'),'utf8')).replace(/^\uFEFF/,''));
assert.equal(proof.machine,'DESKTOP-NTBK127');
assert.equal(proof.connectedAdapters,0,'VM cable must be disconnected');
assert.equal(proof.httpReachable,false,'offline probe must fail');
const out=join(testRoot,phase);
await mkdir(out,{recursive:false});
const claim=await open(join(out,'started.json'),'wx');
await claim.writeFile(JSON.stringify({phase,packageSha256,utc:new Date().toISOString()}));await claim.close();
const report:Record<string,unknown>={task:'WB08-PADDLE-REPLACE-20261115',phase,packageSha256,status:'RUNNING',scope:'production import/parse only; not R4',install,networkProof:proof,items:[]};
const persist=()=>writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
await persist();
let batch:ParsingBatchService|undefined;
try{
 const selected=selectedSamples(phase) as Array<[string,string]>;
 for(const [name,digest]of selected){assert.equal(sha(await readFile(join(samples,name))),digest);}
 const internal=join(out,'workspaces'),publishParent=join(out,'new-output');
 await mkdir(internal);await mkdir(publishParent);
 const store=new WorkspaceStore(internal,'0.1.0');store.activateProductStoragePolicy();
 const workspace=await store.create(publishParent,`Paddle-${phase}-20261115`);
 report.workspace=workspace;
 const imported=await importSelected(store,workspace.workspaceId,selected.map(([name])=>join(samples,name)));
 assert.equal(imported.documents.length,selected.length);assert.equal(imported.lastBatch?.rejected.length,0);
 report.imported=imported;await persist();
 batch=new ParsingBatchService(store);
 const started=performance.now(),snapshot=batch.start({workspaceId:workspace.workspaceId,materialIds:imported.documents.map(d=>d.materialId),mode:'auto',timeoutMs:840000});
 report.batchId=snapshot.batchId;await persist();
 await batch.drain();
 const final=batch.status(workspace.workspaceId,snapshot.batchId);
 report.batchDurationMs=performance.now()-started;report.batch=final;
 await persist();
 assert.equal(final.state,'completed');assert.equal(final.errorCode,undefined);
 const sources=await importedInputs(store,workspace.workspaceId);
 const caseRoot=join(internal,workspace.workspaceId),intermediate=join(caseRoot,'02_解析中间产物');
 const items=[];
 for(const document of imported.documents){
  const item=final.items.find(i=>i.materialId===document.materialId)!;
  assert.equal(item.state,'succeeded');assert.ok(item.route);
  const routeBytes=await readFile(join(intermediate,item.route.routeJobId,'route.json'));
  const route=routeRecordSchema.parse(JSON.parse(routeBytes.toString('utf8')));
  assert.equal(route.sourceSha256,document.sha256);assert.equal(route.status,'succeeded');
  assert.ok(route.artifact);const jobId=route.artifact.jobId;
  const directory=join(out,document.name);await mkdir(directory);
  await writeFile(join(directory,'route.json'),routeBytes);
  const markdown=await readFile(join(intermediate,jobId,'document.md'),'utf8');
  await writeFile(join(directory,'document.md'),markdown);
  const entry:Record<string,unknown>={name:document.name,materialId:document.materialId,sha256:document.sha256,routeJobId:route.routeJobId,jobId,routeMs:route.durationMs,attempts:route.attempts,quality:route.quality??null,text:markdown};
  if(document.name.startsWith('06-')){
   assert.equal(route.finalEngine,'mineru');assert.equal(route.attempts.at(-1)?.engineVersion,'paddleocr-3.7.0');
   assert.ok(route.sample?.reasons.includes('IMAGE_DOMINANT'));assert.ok(route.sample?.reasons.includes('NO_TEXT_LAYER'));
   const bytes=await readFile(join(intermediate,jobId,'ocr.json')),ocr=ocrDocumentSchema.parse(JSON.parse(bytes.toString('utf8')));
   await writeFile(join(directory,'ocr.json'),bytes);
   await copyFile(join(intermediate,jobId,'ocr-complete.json'),join(directory,'ocr-complete.json'));
   const pageTexts=ocr.pages.map(p=>ocr.blocks.filter(b=>b.page===p.page).map(b=>b.text).join('\n'));
   const checked=checkOcrText(pageTexts);entry.textCheck=checked;entry.pages=ocr.pages;entry.blocks=ocr.blocks;
   await writeFile(join(directory,'ocr.txt'),pageTexts.map((t,i)=>`Page ${i+1}\n${t}`).join('\n\n'));
   for(const page of ocr.pages){await copyFile(join(intermediate,jobId,page.image.path),join(directory,`page-${page.page}.png`));}
   assert.equal(checked.pass,true,'OCR text must match both scanned originals');
  }else{
   assert.equal(route.finalEngine,'markitdown');
   const checked=checkOrdinaryText(document.name,markdown);entry.textCheck=checked;
   assert.equal(checked.pass,true,'Ordinary document reference text must remain complete');
  }
  const original=sources.find(s=>s.materialId===document.materialId)!;
  assert.equal(sha(await readFile(original.path)),document.sha256);
  items.push(entry);report.items=items;await persist();
 }
 for(const[name,digest]of selected)assert.equal(sha(await readFile(join(samples,name))),digest);
 report.status='PASS';
}catch(error){report.status='FAIL';report.error={message:(error as Error).message,stack:(error as Error).stack};process.exitCode=1;}
finally{
 try{await batch?.close();}catch(error){report.status='FAIL';report.cleanupError=(error as Error).message;process.exitCode=1;}
 report.completed=new Date().toISOString();await persist();
}
