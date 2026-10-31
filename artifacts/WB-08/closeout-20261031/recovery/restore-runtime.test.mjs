import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {safeRelative, checkedDestination, assertExact, assertStable, validateClosed, performRestore, parseArgs, EXPECTED} from './restore-runtime.mjs';

test('explicit plan/restore only; no implicit retry or alternate root',()=>{
 assert.equal(parseArgs(['--plan']),'--plan');assert.equal(parseArgs(['--restore']),'--restore');
 for(const args of [[],['--copy'],['--restore','--retry'],['--plan','E:/other']])assert.throws(()=>parseArgs(args));
});
test('relative member paths reject Windows escapes, ADS, aliases and parent traversal',()=>{
 assert.equal(safeRelative('.runtime/python/a.pyd'),'.runtime/python/a.pyd');
 for(const p of ['../x','a/../x','a/./x','C:/x','\\\\host\\x','a\\x','a//x','a:stream','a.','a ','CON','a/NUL.txt','a/COM1.log','a/',''])assert.throws(()=>safeRelative(p),p);
});
test('destination is strict descendant of the fixed runtime root',()=>{
 assert.equal(checkedDestination('E:/scene/.runtime','python/x.py'),'E:\\scene\\.runtime\\python\\x.py');
 for(const p of ['../escape','E:/escape','python/../../x'])assert.throws(()=>checkedDestination('E:/scene/.runtime',p));
});
test('exact inventory rejects missing, additional, duplicate and case-colliding members',()=>{
 assertExact(['a','b'],['b','a'],'files');
 for(const rows of [['a'],['a','b','c'],['a','a'],['a','A']])assert.throws(()=>assertExact(rows,['a','b'],'files'));
});
test('stable identity rejects link count, inode, ctime and content-size changes',()=>{
 const s={bytes:1,dev:'1',ino:'2',mtimeNs:'3',ctimeNs:'4',nlink:1,kind:'file'};assertStable(s,{...s});
 for(const [key,value] of [['bytes',2],['dev','9'],['ino','9'],['mtimeNs','9'],['ctimeNs','9'],['nlink',2]])assert.throws(()=>assertStable(s,{...s,[key]:value}));
});
function fixture(){
 const members=[],inventories=[];
 for(const [name,count,bytes,dirs] of EXPECTED){
  const directories=Array.from({length:dirs},(_,i)=>'d'+i);inventories.push({name,dirs:directories});
  for(let i=0;i<count;i++){const logical='.runtime/'+name+'/'+(i<dirs?'d'+i+'/':'')+'f'+i;members.push({logical,bytes:i===0?bytes-count+1:1,rawSha256:'a'.repeat(64),currentSourcePath:'E:/CodexData/Home/worktrees/wb08-rg64-current-14/2026案件脱敏软件/'+logical,identity:{bytes:i===0?bytes-count+1:1,dev:'1',ino:String(members.length+1),mtimeNs:'1',ctimeNs:'2',nlink:1,kind:'file'}});}
 }
 return {epoch:{schemaVersion:1,donorRoot:'E:/CodexData/Home/worktrees/wb08-rg64-current-14/2026案件脱敏软件',donorHeadExpected:'7b59e84c4de3c500e41376752c944cc3a1739638',allSourceRawHashesMatchClosedBaseline:true,allSourceMetadataStableDuringRead:true,exactClosedRuntimeFilesAndDirectories:true,members,roots:EXPECTED.map(([name,files,bytes,directories])=>({name,files,bytes,directories}))},inventories};
}
test('closed five-root manifest enforces 30144 files, bytes, 99 artifact pins and empty directory set',()=>{
 const f=fixture(),p=validateClosed(f.epoch,f.inventories);assert.equal(p.files,30144);assert.equal(p.bytes,6120074386);assert.equal(p.pins99,99);
});
test('closed runtime permits hash-pinned zero-byte files without changing exact root byte totals',()=>{
 const f=fixture(),rows=f.epoch.members.filter(x=>x.logical.startsWith('.runtime/python/'));
 rows[0].bytes++;rows[0].identity.bytes++;rows[1].bytes=0;rows[1].identity.bytes=0;
 rows[1].rawSha256='e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
 assert.equal(validateClosed(f.epoch,f.inventories).bytes,6120074386);
 rows[1].rawSha256='a'.repeat(64);assert.throws(()=>validateClosed(f.epoch,f.inventories),/EMPTY_HASH/);
});
function actualClosedMetadata(){
 const base='E:/CodexData/Home/worktrees/wb08-rg64-current-02/2026案件脱敏软件';
 const epochRaw=fs.readFileSync(base+'/artifacts/WB-08/RG64-20261024/batch-observation-01/checks/task-3/preparation/runtime-inputs/donor-current-epoch.json');
 assert.equal(epochRaw.length,19723314);assert.equal(createHash('sha256').update(epochRaw).digest('hex'),'d8cfe73f225b5cf58fb80cea294d78d572afa000ab3f39d569fac33572c1b911');
 const epoch=JSON.parse(epochRaw),dirRaw=fs.readFileSync(epoch.baselinePins.originalDirectories.path);
 assert.equal(dirRaw.length,8034184);assert.equal(createHash('sha256').update(dirRaw).digest('hex'),'ed3f5fa8016ca9f1b14b5072e64b0c142a01d9a3bdbf83296fceabcc92705944');
 return {epoch,inventories:JSON.parse(dirRaw)};
}
test('actual SHA-pinned four-root directory schema consumes fifth-root sealed member parents',()=>{
 const f=actualClosedMetadata();assert.equal(f.inventories.length,4);assert.equal(f.inventories.some(x=>x.name==='mineru-artifacts'),false);
 const plan=validateClosed(f.epoch,f.inventories),artifact=plan.roots.find(x=>x.name==='mineru-artifacts');
 assert.deepEqual(artifact.dirs,['models','wheels']);assert.equal(artifact.files,99);
 assert.equal(artifact.directoryEvidence,'sealed-epoch-members-and-root-count');
 // Read-only enumeration of this narrowly scoped real root, no file contents/copy or mutation.
 const files=[],dirs=[];function visit(rel){for(const name of fs.readdirSync(path.join(artifact.source,rel))){const part=rel?rel+'/'+name:name,st=fs.lstatSync(path.join(artifact.source,part));assert.equal(st.isSymbolicLink(),false);if(st.isDirectory()){dirs.push(part);visit(part);}else files.push(part);}}visit('');
 assertExact(files,artifact.fileNames,'actual artifact files');assertExact(dirs,artifact.dirs,'actual artifact dirs');
 assert.throws(()=>assertExact([...dirs,'extra-empty'],artifact.dirs,'actual artifact dirs'));
});
test('missing ordinary-root inventory or missing fifth-root epoch count remains a hard failure',()=>{
 const f=fixture();f.inventories=f.inventories.filter(x=>x.name!=='mineru-artifacts');
 assert.doesNotThrow(()=>validateClosed(f.epoch,f.inventories));
 f.inventories=f.inventories.filter(x=>x.name!=='markitdown-0.1.7');assert.throws(()=>validateClosed(f.epoch,f.inventories));
 const g=fixture();g.inventories=g.inventories.filter(x=>x.name!=='mineru-artifacts');g.epoch.roots=[];assert.throws(()=>validateClosed(g.epoch,g.inventories));
});
for(const kind of ['hash','size','path','source','link','missing-dir','extra-dir','duplicate'])test('closed manifest rejects '+kind,()=>{
 const f=fixture(),row=f.epoch.members[0];
 if(kind==='hash')row.rawSha256='bad';if(kind==='size')row.bytes++;
 if(kind==='path')row.logical='.runtime/python/../outside';if(kind==='source')row.currentSourcePath='E:/other';if(kind==='link')row.identity.nlink=2;
 if(kind==='missing-dir')f.inventories[1].dirs.pop();if(kind==='extra-dir')f.inventories[0].dirs.push('unapproved-empty');if(kind==='duplicate')f.epoch.members.push({...row});
 assert.throws(()=>validateClosed(f.epoch,f.inventories));
});
test('restore refuses collision before any target or output write',async()=>{
 const calls=[],io={assertFresh(){throw Error('TARGET_EXISTS');},createOutput(){calls.push('write');}};
 await assert.rejects(performRestore({},io),/TARGET_EXISTS/);assert.deepEqual(calls,[]);
});
test('specific copy failure is sealed, original partial target retained and never retried',async()=>{
 const calls=[],failure=Object.assign(Error('DISK_FULL'),{code:'ENOSPC'});
 const io={assertFresh(){calls.push('fresh');},createOutput(){calls.push('output');},save(n,v){calls.push([n,v]);},async copy(){calls.push('copy');throw failure;},async verify(){calls.push('verify');}};
 await assert.rejects(performRestore({sourceCommit:'7b',roots:[]},io),/DISK_FULL/);
 assert.equal(calls.filter(x=>x==='copy').length,1);assert.ok(!calls.includes('verify'));
 const saved=calls.find(x=>Array.isArray(x)&&x[0]==='failure.json');assert.equal(saved[1].error.code,'ENOSPC');assert.equal(saved[1].preservedPartialTarget,true);assert.equal(saved[1].automaticRetry,false);
});
test('success receipt follows verification; verification failure cannot create success',async()=>{
 for(const failure of [false,true]){const names=[];const io={assertFresh(){},createOutput(){},save(n){names.push(n);},async copy(){},async verify(){if(failure)throw Error('TARGET_HASH_DRIFT');return {status:'VERIFIED'};}};
  if(failure){await assert.rejects(performRestore({},io),/TARGET_HASH_DRIFT/);assert.ok(!names.includes('validation.json'));assert.ok(names.includes('failure.json'));}
  else{await performRestore({},io);assert.ok(names.includes('validation.json'));assert.ok(!names.includes('failure.json'));}
 }
});
