import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,rm,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {spawn} from 'node:child_process';
import electronPath from 'electron';
import {createOwnedTestRoot} from '../../tools/regression/owned-test-temp.mjs';

async function migrationUi(mode,verify){
 const owned=await createOwnedTestRoot(`migration-ui-${mode}-`),dir=owned.path;
 try{
 const {build}=await import('vite');
 await build({configFile:false,logLevel:'error',esbuild:{jsx:'automatic'},define:{'process.env.NODE_ENV':'"production"'},
  build:{outDir:dir,emptyOutDir:false,lib:{entry:resolve('tests/product/fixtures/migration-browser.tsx'),name:'MigrationTest',formats:['iife'],fileName:()=> 'panel.js',cssFileName:'panel'}}});
 await writeFile(resolve(dir,'index.html'),'<html><head><meta charset="utf-8"><link rel="stylesheet" href="panel.css"></head><body><div id="root"></div><script src="panel.js"></script></body></html>');
 const screenshot=resolve(dir,'migration-ui.png');await rm(screenshot,{force:true});
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
 const result=await new Promise((done,reject)=>{
  const child=spawn(electronPath,[resolve('tests/product/fixtures/migration-electron.cjs'),dir,mode],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  let output='';child.stdout.on('data',data=>output+=data);child.stderr.on('data',data=>output+=data);
  let timedOut=false;const timer=setTimeout(()=>{timedOut=true;child.kill();},45000);
  child.on('error',error=>{clearTimeout(timer);reject(error);});
  child.on('close',(code,signal)=>{clearTimeout(timer);done({code,signal,timedOut,output});});
 });
 console.log(result.output.trim());
 assert.equal(result.timedOut,false,'Migration UI timeout');assert.equal(result.signal,null);
 await verify(result,screenshot);
 }finally{await owned.remove({recursive:true});console.log(`migration-ui-temp-removed:${mode}`);}
}

async function successfulScreenshot(result,screenshot,attempts){
 assert.equal(result.code,0,result.output);assert.match(result.output,/migration-ui-passed/);
 const actualAttempts=(result.output.match(/migration-capture-attempt:/g)??[]).length;
 assert.ok(actualAttempts>=1&&actualAttempts<=3,'successful capture stays within the finite retry budget');
 if(attempts!==undefined)assert.equal(actualAttempts,attempts);
 const bytes=await readFile(screenshot);
 assert.deepEqual(bytes.subarray(0,8),Buffer.from([137,80,78,71,13,10,26,10]));
 const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);assert.ok(width>0&&height>0);
 assert.ok(bytes.length>1000,'real window screenshot has PNG content');
 console.log(`migration-ui-png:${width}x${height}:${bytes.length}:${createHash('sha256').update(bytes).digest('hex')}`);
}

test('WB05 migration UI gates legacy stages, requires explicit consent, retains unknown identity and retry token', {timeout:60000}, async()=>{
 await migrationUi('normal',(result,screenshot)=>successfulScreenshot(result,screenshot));
});

test('WB05 migration UI retries two transient Viz failures and captures the real window on attempt three', {timeout:60000}, async()=>{
 await migrationUi('transient',(result,screenshot)=>successfulScreenshot(result,screenshot,3));
});

test('WB05 migration UI keeps persistent Viz failure visible without a screenshot or success marker', {timeout:60000}, async()=>{
 await migrationUi('persistent',async(result,screenshot)=>{
  assert.equal(result.code,1,result.output);assert.match(result.output,/UnknownVizError/);
  assert.doesNotMatch(result.output,/migration-ui-passed/);
  await assert.rejects(readFile(screenshot),{code:'ENOENT'});
  assert.equal((result.output.match(/migration-capture-attempt:/g)??[]).length,3);
 });
});
