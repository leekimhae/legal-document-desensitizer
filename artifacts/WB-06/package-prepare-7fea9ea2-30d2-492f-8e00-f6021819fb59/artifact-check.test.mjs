import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,readdir,stat} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {safePath,repositoryPath,mapHashes,verifyProtectedMap,preflight} from './run-package-refresh.mjs';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
const emptyName='artifacts/WB-06/candidate-81b5a959-f114-40f3-9ac5-188314433a02/failed-case-before-store-recovery/internal/9499e49d-0d0b-4b7f-8d87-9ac2610ec1dc/04_审计与恢复/state-v2/.idempotency.append.v2.jsonl';
const emptyPath=join(repo,emptyName),emptySha='e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const prior=join(repo,'artifacts/WB-06/package-prepare-a7d684bb-f6ce-4bfb-8a42-556905b58924');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const checks=[];
const reparseCheck=(command,args,env)=>{assert.equal(command,'powershell.exe');assert.ok(args.at(-1).includes('ReparsePoint'));
  checks.push(env.WB06_PACKAGE_CHECK_PATH);return '';};
// Child sandbox can read these original bytes but denies realpath on retained ACL
// evidence directories. Mock only OS inspection; containment, actual lstat, regular
// file/size and real SHA256 remain the driver's own checks on the historical file.
const options={reparseCheck,realpathCheck:async path=>resolve(path)};
test('real historical empty raw is accepted with its exact digest and remains unchanged',async()=>{
  assert.equal((await stat(emptyPath)).size,0);const before=await readFile(emptyPath);assert.equal(sha(before),emptySha);
  assert.equal(await safePath(emptyPath,{file:true,...options}),emptyPath);
  assert.deepEqual(await mapHashes([emptyName],options),{[emptyName]:emptySha});
  assert.equal(await verifyProtectedMap({[emptyName]:emptySha},options),true);assert.deepEqual(await readFile(emptyPath),before);
  assert.ok(checks.includes(emptyPath),'ancestor reparse check still runs for empty file');
});
test('wrong digest of that same zero-byte historical raw is refused',async()=>{
  await assert.rejects(verifyProtectedMap({[emptyName]:'0'.repeat(64)},options),/protected digest mismatch/);
});
test('a directory cannot substitute for a regular protected file',async()=>{
  await assert.rejects(safePath(dirname(emptyPath),{file:true,...options}),assert.AssertionError);
});
test('outside-root paths are refused before any reparse inspection',async()=>{
  const count=checks.length;await assert.rejects(safePath(resolve(repo,'..','outside.zip'),{file:true,...options}),/outside required parent/);
  assert.equal(checks.length,count);assert.throws(()=>repositoryPath('../outside.zip'),/outside required parent/);
});
test('actual ZIP, JSON receipt/input and PNG boundaries explicitly refuse zero bytes',async()=>{
  for(const kind of ['ZIP','JSON receipt/input','PNG']){
    await assert.rejects(safePath(emptyPath,{file:true,nonEmpty:true,...options}),assert.AssertionError,kind);
  }
  const realInput=join(prior,'candidate.json');assert.ok((await stat(realInput)).size>0);
  assert.equal(await safePath(realInput,{file:true,nonEmpty:true,...options}),realInput);
});
test('reparse failure remains a refusal for a real protected empty file',async()=>{
  await assert.rejects(safePath(emptyPath,{file:true,reparseCheck:()=>{throw Error('reparse point refused');}}),/reparse point refused/);
});
test('a different resolved parent remains a refusal',async()=>{
  await assert.rejects(safePath(emptyPath,{file:true,reparseCheck,realpathCheck:async()=>repo}),/resolved parent drift/);
});
test('read-only preflight checks the real external candidate and writes no execution status',async()=>{
  const before=(await readdir(here)).sort(),oldStatus=await readFile(join(prior,'status.json'));
  const result=await preflight({candidatePath:join(prior,'candidate.json'),pathOptions:options});
  assert.equal(result.mode,'read-only-preflight');assert.equal(result.verified,true);assert.equal(result.protectedMap[emptyName],emptySha);
  assert.deepEqual((await readdir(here)).sort(),before);assert.deepEqual(await readFile(join(prior,'status.json')),oldStatus);
  assert.equal(result.nativeQueried,false);assert.equal(result.packageInvoked,false);assert.equal(result.statusWritten,false);
});
test('CLI --preflight with missing fresh candidate fails without creating status or moving packages',async()=>{
  const before=(await readdir(here)).sort();
  const row=spawnSync(process.execPath,[join(here,'run-package-refresh.mjs'),'--preflight'],{cwd:repo,encoding:'utf8',windowsHide:true});
  assert.equal(row.error,undefined);assert.equal(row.status,1);assert.equal(row.signal,null);assert.match(row.stderr,/ENOENT/);
  assert.deepEqual((await readdir(here)).sort(),before);assert.equal(before.includes('status.json'),false);
});
