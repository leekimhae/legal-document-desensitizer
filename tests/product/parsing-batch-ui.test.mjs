import assert from 'node:assert/strict';import test from 'node:test';import {mkdir,writeFile} from 'node:fs/promises';import {resolve} from 'node:path';import {spawn} from 'node:child_process';import electron from 'electron';
test('batch UI runs pending files once, survives navigation, retries failures and waits for cancel cleanup',{timeout:60000},async()=>{
 const directory=resolve('artifacts/WB-08/batch-ux-capacity-20261018/batch-ui');await mkdir(directory,{recursive:true});const {build}=await import('vite');
 await build({configFile:false,logLevel:'error',esbuild:{jsx:'automatic'},define:{'process.env.NODE_ENV':'"production"'},build:{outDir:directory,emptyOutDir:false,
 lib:{entry:resolve('tests/product/fixtures/parsing-batch-browser.tsx'),name:'BatchUi',formats:['iife'],fileName:()=> 'panel.js',cssFileName:'panel'}}});
 await writeFile(resolve(directory,'index.html'),'<html lang="zh-CN"><head><meta charset="utf-8"><link rel="stylesheet" href="panel.css"></head><body><div id="root"></div><script src="panel.js"></script></body></html>');
 const result=await new Promise((done,reject)=>{const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(electron,[resolve('tests/product/fixtures/parsing-batch-electron.cjs'),directory],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
 let output='';child.stdout.on('data',x=>output+=x);child.stderr.on('data',x=>output+=x);
 const timer=setTimeout(()=>{child.kill();reject(Error('batch UI timeout'));},45000);
 child.once('error',e=>{clearTimeout(timer);reject(e);});child.once('close',code=>{clearTimeout(timer);done({code,output});});});
 await writeFile(resolve(directory,'process.log'),result.output);assert.equal(result.code,0,result.output);assert.match(result.output,/batch-ui-passed/);
});
