import assert from 'node:assert/strict';
import test from 'node:test';
import {spawn,spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import electron from 'electron';
import {build} from 'vite';

test('02 real component shows names, Chinese categories and candidate evidence; 05 guide matches controls', {timeout:60000}, async()=>{
 const docs=[{documentId:randomUUID(),name:'合成起诉材料.txt',text:'星澜科技有限公司（以下简称“星澜”）。证人：王𠮷喆。身份证：11O1O1 1985O3O5OO39。'},
  {documentId:randomUUID(),name:'合成跨材料引用.txt',text:'星澜主张付款。'}];
 const script="import sys,json;sys.path.insert(0,'python-core');from desensitizer_core.sensitive import scan,folding,organization_aliases;ds=json.load(sys.stdin);p={'enabled':['name','organization','address','id_card']};aliases=organization_aliases.declared_aliases(folding.project(d['text']).text for d in ds);rs=[scan(d['text'],p,aliases=aliases) for d in ds];import hashlib;print(json.dumps(dict({k:rs[0][k] for k in ('ruleSetVersion','policyVersion','foldingVersion','enabled','disabled')},documents=[dict(documentId=d['documentId'],textSha256=hashlib.sha256(d['text'].encode()).hexdigest(),**{k:r[k] for k in ('textLength','findings','stats')})for d,r in zip(ds,rs)])))";
 const python=spawnSync(resolve('.runtime/paddleocr-cpu/python/python.exe'),['-X','utf8','-B','-c',script],{encoding:'utf8',input:JSON.stringify(docs)});
 assert.equal(python.status,0,python.stderr);
 const dir=resolve('artifacts/candidate-11-wave3/02-and-guide-ui');await mkdir(dir,{recursive:true});
 await build({configFile:false,logLevel:'error',esbuild:{jsx:'automatic'},define:{'process.env.NODE_ENV':'"production"',
  __RECEIPT__:python.stdout.trim(),__DOCUMENTS__:JSON.stringify(docs)},build:{outDir:dir,emptyOutDir:false,
  lib:{entry:resolve('tests/product/fixtures/wave3-recognition-browser.tsx'),name:'Wave3',formats:['iife'],fileName:()=> 'panel.js',cssFileName:'panel'}}});
 await writeFile(resolve(dir,'index.html'),'<html><head><meta charset="utf-8"><link rel="stylesheet" href="panel.css"></head><body><div id="root"></div><script src="panel.js"></script></body></html>');
 const output=await new Promise((done,reject)=>{
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
  const child=spawn(electron,[resolve('tests/product/fixtures/wave3-recognition-electron.cjs'),dir],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  let output='';child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);
  const timer=setTimeout(()=>{child.kill();reject(Error('Wave3 UI timeout'))},45000);
  child.on('error',reject);child.on('close',code=>{clearTimeout(timer);if(code===0)done(output);else reject(Error(output))});
 });
 assert.match(output,/wave3-ui-passed/);
});
