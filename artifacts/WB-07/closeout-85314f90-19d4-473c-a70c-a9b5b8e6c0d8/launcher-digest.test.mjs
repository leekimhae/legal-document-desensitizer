import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join,resolve,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
const target=process.env.WB07_LAUNCHER_TEST_SOURCE?resolve(repo,process.env.WB07_LAUNCHER_TEST_SOURCE):join(here,'portable-start-proposed.mjs');
const text=await readFile(target,'utf8');
assert.equal(text.split('process.exitCode = main();').length,2,'test removes only the CLI invocation');
const temp=await mkdtemp(join(tmpdir(),'wb07-digest-test-'));
const modulePath=join(temp,'launcher-module.mjs');
await writeFile(modulePath,text.replace('process.exitCode = main();','export { sha256 };'));
const {sha256}=await import(pathToFileURL(modulePath).href);
try{
  test('launcher hashes empty, short and chunk boundary files exactly',async()=>{
    for(const n of [0,3,65535,65536,65537,131091]){const path=join(temp,`bytes-${n}.bin`),bytes=Buffer.alloc(n);for(let i=0;i<n;i++)bytes[i]=(i*29)%256;await writeFile(path,bytes);
      assert.equal(sha256(path),createHash('sha256').update(bytes).digest('hex'));}
  });
  test('launcher refuses missing files instead of manufacturing a digest',()=>{assert.throws(()=>sha256(join(temp,'absent')),{code:'ENOENT'});});
  test('launcher hashes the actual 2.31 GB pinned model without a whole-file buffer',()=>{
    assert.equal(sha256(join(repo,'.runtime/mineru-3.4.5-cpu/models/model.safetensors')),'abf8681ca63b8dec7b67de257af47b821f179442f72998d0696ae2ed9232a5f0');
  });
}finally{test.after(async()=>rm(temp,{recursive:true,force:false}));}
