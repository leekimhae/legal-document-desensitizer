import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';

let api={};
try {api=await import('./scene-copy.mjs');} catch(e) {if(e.code!=='ERR_MODULE_NOT_FOUND')throw e;}
const call=(name,...args)=>{assert.equal(typeof api[name],'function',`${name} is not implemented`);return api[name](...args);};
const digest=x=>createHash('sha256').update(x).digest('hex');
const base=new URL('../closeout-20261031/recovery/runtime-restored-01/',import.meta.url);
const sealed=JSON.parse(fs.readFileSync(new URL('raw-manifest.json',base)));
const directories=JSON.parse(fs.readFileSync(new URL('original-directories.json',base)));
const restoration=JSON.parse(fs.readFileSync(new URL('validation.json',base)));
const cloneManifest=()=>({...sealed,files:[...sealed.files]});
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-g04-copy-unit-'));
  const source=path.join(root,'source'),target=path.join(root,'target');fs.mkdirSync(source);fs.mkdirSync(target);
  t.after(()=>{const relative=path.relative(os.tmpdir(),root);assert(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)&&path.basename(root).startsWith('wb08-g04-copy-unit-'));fs.rmSync(root,{recursive:true,force:true});});
  return {root,source,target};
}
function bodyFixture(t,body=Buffer.from('synthetic runtime payload\n')){
  const f=fixture(t),source=path.join(f.source,'member.bin'),target=path.join(f.target,'member.bin');fs.writeFileSync(source,body);
  return {...f,sourceFile:source,targetFile:target,body,row:{logical:'.runtime/python/member.bin',bytes:body.length,rawSha256:digest(body)}};
}

test('CLI is explicit, fixed and cannot accept roots, retries or extra flags',()=>{
  assert.equal(call('parseArgs',['--check']),'check');assert.equal(call('parseArgs',['--copy']),'copy');
  for(const args of [[],['--plan'],['--copy','--retry'],['--copy','E:/other'],['--check','--copy']])assert.throws(()=>call('parseArgs',args));
});
test('CLI entry guard recognizes C/E aliases by realpath and keeps imports inert',()=>{
  const resolve=value=>{if(value==='missing')throw Error('ENOENT');return value==='C:/alias/scene-copy.mjs'?'E:/main/scene-copy.mjs':value;};
  assert.equal(call('isDirectExecution','C:/alias/scene-copy.mjs','E:/main/scene-copy.mjs',resolve),true);
  assert.equal(call('isDirectExecution',undefined,'E:/main/scene-copy.mjs',resolve),false);
  assert.equal(call('isDirectExecution','missing','E:/main/scene-copy.mjs',resolve),false);
  assert.equal(call('isDirectExecution','E:/other.mjs','E:/main/scene-copy.mjs',resolve),false);
});
test('fixed physical donor/target never address old markers or old runtime output',()=>{
  assert.equal(api.DONOR_ROOT,'E:/CodexData/Home/worktrees/wb08-rg64-current-14/2026案件脱敏软件');
  assert.equal(api.TARGET_ROOT,'E:/CodexData/Projects/WB08G04-20261031');
  assert.match(api.OUTPUT_ROOT,/formal-g04-20261031[\\/]runtime-copy-01$/u);
  assert.notEqual(api.OUTPUT_ROOT,new URL('../closeout-20261031/recovery/runtime-restored-01/',import.meta.url).pathname);
});
test('final target HEAD is the committed G04 membership source, never an unbound or old baseline fact',()=>{
  assert.equal(api.TARGET_HEAD,'22642772a40daa7119657db4a26029c430c7acb0');
  assert.notEqual(api.TARGET_HEAD,'dfe9f486feb7b93861dbcb953db14a9431309856');
  assert.notEqual(api.TARGET_HEAD,'7b59e84c4de3c500e41376752c944cc3a1739638');
});
test('safe relative paths reject traversal, roots, ADS, reserved names and trailing aliases',()=>{
  assert.equal(call('safeRelative','.runtime/python/python.exe'),'.runtime/python/python.exe');
  for(const p of ['', '../old', 'a/../b','a\\b','/root','C:/Windows','a:stream','a//b','a/.','NUL.txt','a/COM1','a/trailing.','a/space '])assert.throws(()=>call('safeRelative',p),p);
});
test('checked destinations cannot escape their fixed tree',()=>{
  assert.equal(call('checkedDestination','E:/fixed','.runtime/python/python.exe').toLowerCase(),'e:\\fixed\\.runtime\\python\\python.exe');
  for(const p of ['../fixed-other/a','a/../../x','C:/out','a:stream'])assert.throws(()=>call('checkedDestination','E:/fixed',p));
});
test('exact inventories reject duplicates, missing files and unlisted empty directories',()=>{
  assert.doesNotThrow(()=>call('assertExact',['b','a'],['a','b'],'fixture'));
  for(const actual of [['a'],['a','b','extra'],['a','A']])assert.throws(()=>call('assertExact',actual,['a','b'],'fixture'));
});
test('the real sealed closed metadata yields 30144 files, five exact roots and the 99-member two-dir exception',()=>{
  const v=call('describeRuntime',sealed,directories);
  assert.equal(v.files,30144);assert.equal(v.bytes,6120074386);assert.equal(v.roots.length,5);
  const fifth=v.roots.find(x=>x.name==='mineru-artifacts');assert.equal(fifth.rows.length,99);assert.deepEqual(fifth.dirs,['models','wheels']);
  assert.equal(fifth.directoryEvidence,'sealed-validation-count-and-member-parents');
});
test('live W14 provenance selects sourceIdentity and never substitutes the missing historical S target',()=>{
  const valid=cloneManifest();valid.files[0]={...valid.files[0],targetIdentity:null};assert.equal(call('describeRuntime',valid,directories).files,30144);
  const bad=cloneManifest();bad.files[0]={...bad.files[0],sourceIdentity:null};assert.throws(()=>call('describeRuntime',bad,directories),/SEALED_SOURCE_IDENTITY/u);
});
test('the old restoration receipt authenticates W14 donor and historical S target without relabeling either',()=>{
  const plan=call('describeRuntime',sealed,directories);assert.equal(call('validateRestorationProvenance',restoration,plan),true);
  for(const change of [v=>v.donorRoot='E:/wrong',v=>v.targetRoot=restoration.donorRoot,v=>v.roots.find(r=>r.name==='mineru-artifacts').directories=3]){const v=structuredClone(restoration);change(v);assert.throws(()=>call('validateRestorationProvenance',v,plan));}
});
test('runtime current source is live W14 Git; archived-S helper is absent from the active path',()=>{
  const text=fs.readFileSync(new URL('./scene-copy.mjs',import.meta.url),'utf8');assert.doesNotMatch(text,/from '\.\/archived-donor-provenance\.mjs'/u);
  assert.match(text,/gitState\(DONOR_ROOT,DONOR_HEAD\)/u);assert.match(text,/gitState\(TARGET_ROOT,TARGET_HEAD\)/u);assert.match(text,/assertSealedDonorIdentity\(row\.sourceIdentity,current\)/u);
  assert.match(text,/LIVE_GIT_RUNTIME_DONOR/u);assert.match(text,/donorGitBefore/u);assert.match(text,/donorGitAfter/u);
});
test('all 648 real zero-byte members retain the genuine empty SHA rather than being rejected',()=>{
  assert.equal(sealed.files.filter(x=>x.bytes===0).length,648);
  assert.equal(call('describeRuntime',sealed,directories).files,30144);
  const v=cloneManifest(),index=v.files.findIndex(x=>x.bytes===0);v.files[index]={...v.files[index],rawSha256:'0'.repeat(64)};
  assert.throws(()=>call('describeRuntime',v,directories),/EMPTY_HASH/u);
});
test('closed metadata tampering, a sixth root, duplicate paths and wrong byte totals reject',()=>{
  for(const change of [m=>m.files.pop(),m=>m.files[0]={...m.files[0],bytes:m.files[0].bytes+1},m=>m.files[0]={...m.files[0],logical:'.runtime/other/a'},m=>m.files[1]=m.files[0]]){
    const m=cloneManifest();change(m);assert.throws(()=>call('describeRuntime',m,directories));
  }
});
test('the original four-root directory inventory remains mandatory and cannot gain an extra empty directory',()=>{
  const bad=directories.map(x=>({...x,dirs:[...x.dirs]}));bad.find(x=>x.name==='python').dirs.push('unlisted-empty');
  assert.throws(()=>call('describeRuntime',sealed,bad),/DIRECTORIES/u);
  assert.throws(()=>call('describeRuntime',sealed,directories.filter(x=>x.name!=='markitdown-0.1.7')),/DIRECTORIES|ORIGINAL_ROOT_SET/u);
});
test('an unsealed fifth original inventory cannot replace the explicit models/wheels derivation',()=>{
  assert.throws(()=>call('describeRuntime',sealed,[...directories,{name:'mineru-artifacts',dirs:['models','wheels']}]),/ORIGINAL_ROOT_SET/u);
  assert.throws(()=>call('describeRuntime',sealed,[...directories,{name:'unrelated',dirs:[]}]),/ORIGINAL_ROOT_SET/u);
});
test('sealed provenance ignores historical ctime only; current per-operation identity remains strict',()=>{
  const a=sealed.files[0].sourceIdentity,b={...a,ctimeNs:String(BigInt(a.ctimeNs)+1n)};
  assert.doesNotThrow(()=>call('assertSealedDonorIdentity',a,b));assert.throws(()=>call('assertStable',a,b));
  for(const key of ['dev','ino','mtimeNs'])assert.throws(()=>call('assertSealedDonorIdentity',a,{...b,[key]:String(BigInt(a[key])+1n)}));
});
test('stream hashing checks bytes and identities without reading an entire file into one buffer',async t=>{
  const f=bodyFixture(t,Buffer.alloc(1024*1024+17,31)),v=await call('hashStable',f.sourceFile);
  assert.equal(v.rawSha256,f.row.rawSha256);assert.equal(v.identity.bytes,f.body.length);assert.equal(v.identity.nlink,1);
  assert.throws(()=>call('assertStable',v.identity,{...v.identity,bytes:0}));
});
test('zero-byte stream hashing produces the empty digest and preserves its handle lifetime',async t=>{
  const f=bodyFixture(t,Buffer.alloc(0)),v=await call('hashStable',f.sourceFile);assert.equal(v.rawSha256,digest(Buffer.alloc(0)));assert.equal(v.identity.bytes,0);
});
test('source hardlinks and reparse parents cannot be hashed or copied',async t=>{
  const f=bodyFixture(t),other=path.join(f.root,'shared');fs.linkSync(f.sourceFile,other);
  await assert.rejects(()=>call('hashStable',f.sourceFile),/HARDLINK/u);
  fs.unlinkSync(other);const linked=path.join(f.root,'linked');fs.symlinkSync(f.source,linked,'junction');
  await assert.rejects(()=>call('hashStable',path.join(linked,'member.bin')),/REPARSE|REALPATH/u);
});
test('a copied member is private, independent, byte exact and freshly stream rehashed on both sides',async t=>{
  const f=bodyFixture(t),before=await call('hashStable',f.sourceFile),row=await call('copyPinnedOne',f.sourceFile,f.targetFile,f.row,before.identity);
  assert.deepEqual(fs.readFileSync(f.targetFile),f.body);assert.equal(row.rawSha256,f.row.rawSha256);assert.equal(row.targetIdentity.nlink,1);
  assert.notEqual(row.sourceIdentity.dev+':'+row.sourceIdentity.ino,row.targetIdentity.dev+':'+row.targetIdentity.ino);
  assert.deepEqual(row.sourceIdentity,before.identity);
});
test('an existing destination is never overwritten and remains byte exact after failure',async t=>{
  const f=bodyFixture(t),before=await call('hashStable',f.sourceFile);fs.writeFileSync(f.targetFile,'prior evidence');
  await assert.rejects(()=>call('copyPinnedOne',f.sourceFile,f.targetFile,f.row,before.identity),/EEXIST/u);
  assert.equal(fs.readFileSync(f.targetFile,'utf8'),'prior evidence');assert.deepEqual(fs.readFileSync(f.sourceFile),f.body);
});
test('a changed source rejects before destination creation',async t=>{
  const f=bodyFixture(t),before=await call('hashStable',f.sourceFile);fs.writeFileSync(f.sourceFile,'changed length');
  await assert.rejects(()=>call('copyPinnedOne',f.sourceFile,f.targetFile,f.row,before.identity),/IDENTITY_CHANGED/u);assert.equal(fs.existsSync(f.targetFile),false);
});
test('a hash mismatch retains its new failed output rather than deleting it or retrying',async t=>{
  const f=bodyFixture(t),before=await call('hashStable',f.sourceFile);
  await assert.rejects(()=>call('copyPinnedOne',f.sourceFile,f.targetFile,{...f.row,rawSha256:'0'.repeat(64)},before.identity),/POST_COPY_HASH/u);
  assert.equal(fs.existsSync(f.targetFile),true);assert.deepEqual(fs.readFileSync(f.targetFile),f.body);
});
test('a target junction cannot redirect a new copy outside its plain parent',async t=>{
  const f=bodyFixture(t),before=await call('hashStable',f.sourceFile),link=path.join(f.root,'redirect');fs.symlinkSync(f.target,link,'junction');
  await assert.rejects(()=>call('copyPinnedOne',f.sourceFile,path.join(link,'member.bin'),f.row,before.identity),/REPARSE|REALPATH/u);
  assert.equal(fs.existsSync(f.targetFile),false);
});
test('current exact inventory detects extra empty dirs and rejects linked children',t=>{
  const f=fixture(t);fs.mkdirSync(path.join(f.source,'extra-empty'));assert.deepEqual(call('inventory',f.source),{files:[],dirs:['extra-empty']});
  assert.throws(()=>call('assertExact',call('inventory',f.source).dirs,[],'fixture dirs'));
  fs.symlinkSync(f.target,path.join(f.source,'linked'),'junction');assert.throws(()=>call('inventory',f.source),/REPARSE/u);
});
test('orchestration performs all source prehash checks before any mutative claim',async()=>{
  const seen=[],io={assertFresh(){seen.push('fresh');},async prehash(){seen.push('prehash');throw Error('SOURCE_HASH');},createOutput(){seen.push('create');}};
  await assert.rejects(()=>call('performCopy',{},io),/SOURCE_HASH/u);assert.deepEqual(seen,['fresh','prehash']);
});
test('orchestration preserves a mutative failure with a new failure record and never retries',async()=>{
  const seen=[],io={assertFresh(){seen.push('fresh');},async prehash(){seen.push('prehash');return {};},assertBeforeWrite(){seen.push('recheck');},createOutput(){seen.push('create');},claim(){seen.push('claim');},save(name){seen.push(name);},async copy(){seen.push('copy');throw Error('MID_COPY');}};
  await assert.rejects(()=>call('performCopy',{},io),/MID_COPY/u);assert.equal(seen.filter(x=>x==='copy').length,1);assert.equal(seen.at(-1),'failure.json');assert.equal(seen.includes('receipt.json'),false);
});
test('a failed stage records the last attempted member and verified count without reporting success',async()=>{
  let saved;
  const io={assertFresh(){},async prehash(){return {};},assertBeforeWrite(){},createOutput(){},claim(){},async copy(){throw Error('MID_COPY');},
    failureContext(){return {targetRoot:'fixture-target',lastAttemptedLogical:'.runtime/python/member.bin',verifiedCopiedFiles:1};},
    save(name,value){assert.equal(name,'failure.json');saved=value;}};
  await assert.rejects(()=>call('performCopy',{},io),/MID_COPY/u);
  assert.equal(saved.lastAttemptedLogical,'.runtime/python/member.bin');assert.equal(saved.verifiedCopiedFiles,1);assert.equal(saved.targetRoot,'fixture-target');assert.equal(saved.status,'FAILED_PARTIAL_NO_RETRY');
});
test('orchestration seals a verified manifest/receipt only after copy and verification',async()=>{
  const seen=[],io={assertFresh(){seen.push('fresh');},async prehash(){seen.push('prehash');return {};},assertBeforeWrite(){seen.push('recheck');},createOutput(){seen.push('create');},claim(){seen.push('claim');},save(name){seen.push(name);},async copy(){seen.push('copy');},async verify(){seen.push('verify');return {status:'VERIFIED'};}};
  assert.deepEqual(await call('performCopy',{},io),{status:'VERIFIED'});assert.deepEqual(seen,['fresh','prehash','recheck','create','claim','copy','verify','receipt.json']);
});
