import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {spawn} from 'node:child_process';
import electronPath from 'electron';
test('WB05 migration UI gates legacy stages, requires explicit consent, retains unknown identity and retry token', {timeout:60000}, async()=>{
 const {build}=await import('vite'),dir=resolve('artifacts/WB-05/migration-ui');await mkdir(dir,{recursive:true});
 await build({configFile:false,logLevel:'error',esbuild:{jsx:'automatic'},define:{'process.env.NODE_ENV':'"production"'},
  build:{outDir:dir,emptyOutDir:false,lib:{entry:resolve('tests/product/fixtures/migration-browser.tsx'),name:'MigrationTest',formats:['iife'],fileName:()=> 'panel.js',cssFileName:'panel'}}});
 await writeFile(resolve(dir,'index.html'),'<html><head><meta charset="utf-8"><link rel="stylesheet" href="panel.css"></head><body><div id="root"></div><script src="panel.js"></script></body></html>');
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
 const output=await new Promise((done,reject)=>{
  const child=spawn(electronPath,[resolve('tests/product/fixtures/migration-electron.cjs'),dir],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  let output='';child.stdout.on('data',data=>output+=data);child.stderr.on('data',data=>output+=data);
  const timer=setTimeout(()=>{child.kill();reject(Error('Migration UI timeout'));},45000);
  child.on('error',reject);child.on('close',code=>{clearTimeout(timer);code===0?done(output):reject(Error(output));});
 });assert.match(output,/migration-ui-passed/);
});
