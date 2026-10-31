import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {SOURCE,fixedPaths,assertResolvedPaths} from './build-runner-03.mjs';

test('real local Vite7.2.6 resolveConfig normalizes a no-config input without building or creating a task',async()=>{
  const require=createRequire(SOURCE+'/package.json');
  assert.equal(JSON.parse(fs.readFileSync(require.resolve('vite/package.json'),'utf8')).version,'7.2.6');
  const {resolveConfig}=await import(pathToFileURL(require.resolve('vite')).href);
  const p=fixedPaths(),before={exists:fs.existsSync(p.task),mtime:fs.existsSync(p.task)?fs.statSync(p.task).mtimeMs:null};
  const previous=process.env.NODE_ENV;
  try{
    const input={configFile:false,envFile:false,root:SOURCE,plugins:[],cacheDir:p.cacheMain,build:{outDir:p.main,watch:null}};
    const resolved=await resolveConfig(input,'build','production','production');
    assert.equal(resolved.configFile,undefined);
    assert.equal(resolved.inlineConfig,input);
    assert.equal(resolved.inlineConfig.configFile,false);
    assert.deepEqual(resolved.configFileDependencies,[]);
    assert.equal(assertResolvedPaths('main',resolved,p),true);
    assert.equal(fs.existsSync(p.task),before.exists,'configuration resolution must not create an output task');
    if(before.exists)assert.equal(fs.statSync(p.task).mtimeMs,before.mtime,'configuration resolution must not mutate the prior task');
  }finally{if(previous===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previous;}
});
