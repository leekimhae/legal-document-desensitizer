import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,stat,access} from 'node:fs/promises';
import {dirname,join,resolve,win32} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
const target=join(here,'run-package-refresh.mjs');
// RED uses the prior implementation, rather than failing on an absent import.
const entry=await access(target).then(()=>target,()=>join(repo,'artifacts/WB-06/package-prepare-7fea9ea2-30d2-492f-8e00-f6021819fb59/run-package-refresh.mjs'));
const driver=await import(pathToFileURL(entry).href);
const api=name=>{assert.equal(typeof driver[name],'function',`missing ${name}`);return driver[name];};
const zipPath='releases/portable/legal-redactor-portable-full-wb05-candidate.zip';
const archiveSha='ace66b6d4fead79c49c06ef9ce5a7a5c761ec9d9e7f1cee2ead58a1c040e02f9';
const archiveBytes=2386286284;
const roots=[{name:'markitdown',packagePath:'.runtime/markitdown-0.1.7',paths:['a.py','deep/x.py']},
 {name:'mineru',packagePath:'.runtime/mineru-3.4.5-cpu',paths:['models/a.json','Lib/site-packages/x.py']}];
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const pathOptions={reparseCheck:()=>'',realpathCheck:async path=>resolve(path)};
const emptyName='artifacts/WB-06/package-prepare-7fea9ea2-30d2-492f-8e00-f6021819fb59/previous-package/03-packaged-extract-b4ff6652-70aa-4b45-ab04-67ab8bf97c98.log';
const emptyPath=join(repo,emptyName),emptySha='e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
test('ordinary archived zero-byte raw retains exact bytes and digest',async()=>{
 const before=await readFile(emptyPath);assert.equal((await stat(emptyPath)).size,0);assert.equal(sha(before),emptySha);
 assert.equal(await driver.safePath(emptyPath,{file:true,...pathOptions}),emptyPath);
 assert.equal(await driver.verifyProtectedMap({[emptyName]:emptySha},pathOptions),true);
 assert.deepEqual(await readFile(emptyPath),before);
});
test('zero-byte raw with wrong hash is refused',async()=>{await assert.rejects(driver.verifyProtectedMap({[emptyName]:'0'.repeat(64)},pathOptions),/protected digest mismatch/);});
test('ZIP JSON PNG still require nonzero bytes',async()=>{for(const kind of ['ZIP','JSON','PNG'])await assert.rejects(driver.safePath(emptyPath,{file:true,nonEmpty:true,...pathOptions}),assert.AssertionError,kind);});
test('directory cannot replace ordinary raw',async()=>{await assert.rejects(driver.safePath(dirname(emptyPath),{file:true,...pathOptions}),/regular file required/);});
test('outside parent rejected before OS inspection',async()=>{let calls=0;await assert.rejects(driver.safePath(resolve(repo,'../outside.zip'),{file:true,reparseCheck:()=>{calls++;return '';}}),/outside required parent/);assert.equal(calls,0);});
test('reparse failure remains refusal',async()=>{await assert.rejects(driver.safePath(emptyPath,{file:true,reparseCheck:()=>{throw Error('reparse point refused');}}),/reparse point refused/);});
test('resolved-parent drift remains refusal',async()=>{await assert.rejects(driver.safePath(emptyPath,{file:true,reparseCheck:()=>'',realpathCheck:async()=>repo}),/resolved parent drift/);});
test('archive identity accepts only exact canonical ZIP bytes and digest',()=>{assert.equal(api('verifyArchiveIdentity')({path:zipPath,bytes:archiveBytes,sha256:archiveSha}),true);});
test('archive identity refuses stale b4 digest',()=>{assert.throws(()=>api('verifyArchiveIdentity')({path:zipPath,bytes:archiveBytes,sha256:'75731a69bfbb013b4873f9182f9de2eb36fc6fc285b09c939eaa9bab3ae22d5b'}),/archive digest mismatch/);});
test('archive identity refuses different size and path',()=>{const check=api('verifyArchiveIdentity');assert.throws(()=>check({path:zipPath,bytes:archiveBytes-1,sha256:archiveSha}),/archive bytes mismatch/);assert.throws(()=>check({path:'releases/portable/other.zip',bytes:archiveBytes,sha256:archiveSha}),/archive path mismatch/);});
test('path budget covers every locked file with package nested under short owned temp',()=>{
 const row=api('runtimePathBudget')({parent:'C:\\Users\\29628\\AppData\\Local\\Temp',runtimes:roots});
 assert.equal(row.fileCount,4);assert.equal(row.ownedPrefix,'w-');assert.equal(row.limitExclusive,260);
 assert.equal(row.maximum.path,win32.join(row.ownedRoot,'wb05-packaged-XXXXXX','package','法律文书脱敏助手-便携版','.runtime/mineru-3.4.5-cpu','Lib/site-packages/x.py'));
});
test('real two runtime locks are fully enumerated without ZIP or runtime IO',async()=>{
 const list=await api('runtimeLockedPaths')({pathOptions});assert.equal(list.length,2);const row=api('runtimePathBudget')({parent:'C:\\Users\\29628\\AppData\\Local\\Temp',runtimes:list});
 assert.equal(row.fileCount,list.reduce((n,r)=>n+r.paths.length,0));assert.equal(row.maximum.length,254);assert.ok(row.fileCount>25000);
});
test('long parent fails before creating temp or launching package',()=>{assert.throws(()=>api('runtimePathBudget')({parent:'C:\\'+ 'a'.repeat(220),runtimes:roots}),/path length must be <260/);});
test('260-character full file path is refused',()=>{
 const budget=api('runtimePathBudget'),first=budget({parent:'C:\\tmp',runtimes:[{name:'x',packagePath:'.runtime/x',paths:['x']}]});
 const paths=['x'.repeat(260-first.maximum.length+1)];assert.throws(()=>budget({parent:'C:\\tmp',runtimes:[{name:'x',packagePath:'.runtime/x',paths}]}),/path length must be <260/);
});
test('runtime absolute or traversal entry refused',()=>{const budget=api('runtimePathBudget');for(const bad of ['../outside','/outside','C:/outside','ok/../outside','ok\\bad'])assert.throws(()=>budget({parent:'C:\\tmp',runtimes:[{name:'x',packagePath:'.runtime/x',paths:[bad]}]}),/invalid locked path/);});
test('wrong prefix and owned-parent escape refused',()=>{const budget=api('runtimePathBudget');assert.throws(()=>budget({parent:'C:\\tmp',prefix:'wb05-final-temp-',runtimes:roots}),/owned prefix must be w-/);assert.throws(()=>budget({parent:'C:\\tmp',ownedRoot:'C:\\other\\w-123456',runtimes:roots}),/owned temp outside parent/);});
test('ten contracts remain exact serial phase after actual package',async()=>{
 const source=await readFile(target,'utf8').catch(()=>readFile(entry,'utf8'));assert.match(source,/reusedBuiltArchive/);assert.match(source,/wrapperSha256/);
 assert.ok(source.indexOf("launch('actual-package'")<source.indexOf("launch('ten-contracts'"));assert.match(source,/--test-concurrency=1/);
 assert.doesNotMatch(source,/await rename\(|buildPortable\(/);
});
test('owned wrapper keeps exact cache ownership and success-only cleanup',async()=>{
 const source=await readFile(join(here,'run-isolated-short.mjs'),'utf8').catch(()=> '');assert.match(source,/createOwnedTestRoot\('w-'/);
 assert.match(source,/createOwnedTestRoot\('library-cache-', owned.path\)/);assert.match(source,/result.code === 0 && result.signal === null/);
 assert.match(source,/await cache.remove\(\{ recursive: true \}\)/);assert.match(source,/await owned.remove\(\)/);
 assert.match(source,/unmanaged residue remains/);assert.match(source,/TEMP: owned.path, TMP: owned.path, TMPDIR: owned.path/);
});
test('reuse build gate is an evidence object tied to previous source inventory and successful build step',()=>{
 const candidate={sources:{'x':'a'.repeat(64)},sourceCount:1,inventorySha256:sha(JSON.stringify({'x':'a'.repeat(64)}))};
 const build={profile:'full',archive:resolve(repo,'releases/portable/legal-redactor-portable-full-wb06-staging-7fea9ea2-30d2-492f-8e00-f6021819fb59.zip'),archiveBytes,archiveSha256:archiveSha};
 const previous={runId:'7fea9ea2-30d2-492f-8e00-f6021819fb59',status:'incomplete',sourceCount:1,inventorySha256:candidate.inventorySha256,builtIdentity:build,steps:[{name:'build-package',exitCode:0,signal:null,error:null,log:'build-package.log',logSha256:'b'.repeat(64)}]};
 const verify=api('verifyReusedBuildEvidence');assert.equal(verify({candidate,previous,build,buildLogSha256:'b'.repeat(64),before:candidate.sources,after:candidate.sources}),true);
 assert.throws(()=>verify({candidate,previous,build,buildLogSha256:'c'.repeat(64),before:candidate.sources,after:candidate.sources}),/build log digest mismatch/);
 assert.throws(()=>verify({candidate,previous,build,buildLogSha256:'b'.repeat(64),before:{x:'d'.repeat(64)},after:candidate.sources}),/build source inventory mismatch/);
 const bad={...previous,steps:[{...previous.steps[0],exitCode:1}]};assert.throws(()=>verify({candidate,previous:bad,build,buildLogSha256:'b'.repeat(64),before:candidate.sources,after:candidate.sources}),/build step exit mismatch/);
});
