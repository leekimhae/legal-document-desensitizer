import assert from 'node:assert/strict';
import test from 'node:test';
import {copyFile,mkdtemp,mkdir,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,relative,isAbsolute} from 'node:path';
import {importSelected} from '../../desktop/electron/import/import-store.ts';
import {WorkspaceStore} from '../../desktop/electron/workspace/workspace-store.ts';
import {ParsingBatchService} from '../../desktop/electron/sidecar/parsing-batch-service.ts';
import {DocumentRoutingService} from '../../desktop/electron/sidecar/document-routing-service.ts';
import {MineruOcrService} from '../../desktop/electron/sidecar/mineru-ocr-service.ts';
import {RouteRecordStore} from '../../desktop/electron/sidecar/route-record-store.ts';

// Run in PowerShell on the signed-in Windows desktop. AppContainers on a
// private automation desktop may be unable to initialize Windows DLLs.
// $env:CANDIDATE11_INSTALL_ROOT = (Resolve-Path '<extracted application folder>').Path
// node --experimental-strip-types --test tests/product/candidate11-paddle-batch-native.test.mjs
test('five real files pass the native Paddle batch, immutable readback and scan input binding',{timeout:900000},async t=>{
 const root=await mkdtemp(join(tmpdir(),'candidate11-native-paddle-'));
 const internal=join(root,'internal'),published=join(root,'published');
 await mkdir(internal);await mkdir(published);
 const store=new WorkspaceStore(internal,'0.1.0');
 const {workspaceId}=await store.createV2(published,'合成解析样本');
 const files=[
  ['中文文件名（合成）.docx','T03.3/docx-structure.docx',['合成案件','费用','100']],
  ['合成.txt','T03.3/txt-gb18030-unmarked.txt',['未声明中文编码']],
  ['模板.html','T03.3/html-gb18030-structure.html',['中文段落','费用']],
  ['网页.htm',null,['可见的网页正文']],
  ['扫描.pdf','WB-04/synthetic-small-scan.pdf',['星河公司']],
 ];
 for(const [name,fixture] of files){
  if(fixture)await copyFile(resolve('tests/fixtures',fixture),join(root,name));
  else await writeFile(join(root,name),'<html><body><p>可见的网页正文</p><script>hiddenPayload()</script></body></html>');
 }
 const imported=await importSelected(store,workspaceId,files.map(([name])=>join(root,name)));
 assert.equal(imported.documents.length,files.length,JSON.stringify(imported.lastBatch));
 // Set the root to verify an extracted release independently of the development runtime.
 const install=process.env.CANDIDATE11_INSTALL_ROOT;
 const ocr=scoped=>new MineruOcrService(scoped,install);
 const batch=new ParsingBatchService(store,install?{ocr,prepare:async signal=>{
  const router=new DocumentRoutingService(store,{mineru:ocr(store)});
  try{signal.throwIfAborted();await router.recover();}finally{await router.close();}
 }}:{});
 const first=batch.start({workspaceId,materialIds:imported.documents.map(doc=>doc.materialId),mode:'auto',timeoutMs:840000});
 await batch.drain();
 const result=batch.status(workspaceId,first.batchId);
 const summary=result.items.map(item=>({state:item.state,code:item.errorCode,ms:item.route?.durationMs}));
 t.diagnostic(JSON.stringify({root,state:result.state,summary}));
 await batch.close();
 assert.equal(result.state,'completed',JSON.stringify(summary));assert.ok(result.items.every(item=>item.state==='succeeded'),JSON.stringify(summary));
 const records=new RouteRecordStore(store),routes=await records.list(workspaceId);
 assert.equal(routes.length,files.length);
 for(const doc of imported.documents){
  const route=routes.find(r=>r.materialId===doc.materialId);
  assert.deepEqual(route.attempts.map(a=>a.engine),['mineru']);assert.equal(route.finalEngine,'mineru');
  const source=await records.parsedTextSource(workspaceId,doc.materialId);
  assert.equal(source.routeJobId,route.routeJobId);assert.equal(source.sourceSha256,doc.sha256);
  assert.equal(source.sourceKind,doc.extension==='.pdf'?'ocr':'verified-text');
  for(const expected of files.find(([name])=>name===doc.name)[2])assert.ok(source.material.text.includes(expected),doc.extension);
  assert.ok(!source.material.text.includes('hiddenPayload'));
 }
 assert.deepEqual(await readdir(join(internal,'.mineru-runtime')),[]);
 await store.open(workspaceId);
 // Preserve failed evidence. Successful runs own only their fresh temporary case.
 const child=relative(resolve(tmpdir()),resolve(root));assert.ok(!isAbsolute(child)&&child.startsWith('candidate11-native-paddle-')&&!child.includes('..'));
 await rm(root,{recursive:true,force:true});
});
