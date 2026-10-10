import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile,readdir,writeFile,lstat,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createOwnedTestRoot} from '../../../tools/regression/owned-test-temp.mjs';
import {testEnvironment} from '../../../tools/regression/test-process.mjs';
import {safePath,runtimeLockedPaths,runtimePathBudget,contractFiles} from './run-package-refresh.mjs';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
export async function validatedTempParent(parent=tmpdir()){
 const supplied=resolve(parent);await safePath(supplied,{parent:dirname(supplied)});
 assert.equal((await lstat(supplied)).isDirectory(),true,'temp parent directory required');
 const canonical=await realpath(supplied);assert.equal(canonical.toLowerCase(),supplied.toLowerCase(),'temp parent drift');return canonical;
}
export async function runWithIsolatedTemp({command,args,cwd,parent=tmpdir(),env=process.env,receiptPath}){
 // Validate the actual OS-selected parent and the full two runtime locks before allocation.
 const canonicalParent=await validatedTempParent(parent),runtimes=await runtimeLockedPaths();
 const projected=runtimePathBudget({parent:canonicalParent,runtimes});
 const owned = await createOwnedTestRoot('w-', canonicalParent);
 const receipt={startedAt:new Date().toISOString(),endedAt:null,tempRoot:owned.path,
  managedCacheRoot:null,managedCacheRemoved:false,childExitCode:null,signal:null,removed:false,exitCode:1,failure:null,
  pathBudget:projected};
 if(receiptPath)await writeFile(receiptPath,JSON.stringify(receipt,null,2)+'\n');
 try{
  await safePath(owned.path,{parent:canonicalParent});
  receipt.pathBudget=runtimePathBudget({parent:canonicalParent,ownedRoot:owned.path,runtimes});
  const cache = await createOwnedTestRoot('library-cache-', owned.path);
  receipt.managedCacheRoot=cache.path;await safePath(cache.path,{parent:owned.path});
  if(receiptPath)await writeFile(receiptPath,JSON.stringify(receipt,null,2)+'\n');
  const result=await new Promise((done,fail)=>{
   const child=spawn(command,args,{cwd,windowsHide:true,stdio:'inherit',env:{...env,TEMP: owned.path, TMP: owned.path, TMPDIR: owned.path,
    TORCHINDUCTOR_CACHE_DIR:cache.path,NODE_COMPILE_CACHE:join(cache.path,'node')}});
   child.once('error',fail);child.once('close',(code,signal)=>done({code,signal}));
  });
  receipt.childExitCode=result.code;receipt.signal=result.signal;
  if (result.code === 0 && result.signal === null) {
   assert.deepEqual(await readdir(owned.path),[basename(cache.path)],'unmanaged residue remains in the isolated temp root');
   await cache.remove({ recursive: true });receipt.managedCacheRemoved=true;
   await owned.remove();receipt.removed=true;receipt.exitCode=0;
  }else receipt.exitCode=result.code||1;
 }catch(error){receipt.failure=`${error.code?error.code+': ':''}${error.message}`;}
 receipt.endedAt=new Date().toISOString();if(receiptPath)await writeFile(receiptPath,JSON.stringify(receipt,null,2)+'\n');return receipt;
}
if(resolve(process.argv[1]??'')===fileURLToPath(import.meta.url)){
 const [phase,...extra]=process.argv.slice(2);assert.equal(extra.length,0);assert.ok(['actual-package','ten-contracts'].includes(phase));
 const args=phase==='actual-package'?['tools/wb05/run-packaged-acceptance.mjs']:['--test','--test-reporter=tap','--test-concurrency=1',...contractFiles];
 const receiptPath=join(here,phase+'.isolated.json');await safePath(receiptPath,{missing:true});
 await assert.rejects(lstat(receiptPath),{code:'ENOENT'});
 const result=await runWithIsolatedTemp({command:process.execPath,args,cwd:repo,
  env:testEnvironment({...process.env,pnpm_config_verify_deps_before_run:'warn'}),receiptPath});
 console.log(JSON.stringify(result));process.exitCode=result.exitCode;
}
