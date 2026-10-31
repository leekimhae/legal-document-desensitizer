import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {win32 as p} from 'node:path';
import {createHash} from 'node:crypto';
let api={};try{api=await import('./archived-donor-provenance.mjs');}catch(e){if(e.code!=='ERR_MODULE_NOT_FOUND')throw e;}
const call=(name,...args)=>{assert.equal(typeof api[name],'function',`${name} is not implemented`);return api[name](...args);};
const raw=fs.readFileSync(new URL('../formal-g03-20261031/admission-facts.json',import.meta.url)),facts=JSON.parse(raw);
const root='E:/CodexData/Home/worktrees/wb08-batch-observation-01/2026案件脱敏软件',historical='7b59e84c4de3c500e41376752c944cc3a1739638';
const sha=b=>createHash('sha256').update(b).digest('hex'),norm=x=>p.resolve(x).toLowerCase();
test('the immutable historical facts pin is the original 857459B C61 proof',()=>{
  assert.equal(api.HISTORY_FACTS_PIN?.bytes,857459);assert.equal(api.HISTORY_FACTS_PIN?.rawSha256,sha(raw));assert.equal(sha(raw),'c61f60bd692a064c30a4a82b838474f99fceb39d39e84c8016a000c2b3e4ab83');
});
test('actual frozen metadata retains 126 text sources, 5 raw binaries and 33 historical out members',()=>{
  const v=call('validateHistoricalFacts',facts);assert.equal(v.sourceClosure.length,131);assert.equal(v.buildMembers.length,33);
  assert.equal(v.sourceClosure.filter(x=>x.domain==='sources').length,126);assert.equal(v.sourceClosure.filter(x=>x.domain==='binaries').length,5);
});
test('historical wrong root/commit/domain counts or relabeled binary normalization reject',()=>{
  assert.equal(call('validateHistoricalFacts',facts).sourceClosure.length,131);
  for(const alter of [f=>f.source.head='0'.repeat(40),f=>f.source.root='E:/other',f=>f.contention.sourceClosure.pop(),f=>f.contention.sourceClosure.find(x=>x.domain==='binaries').normalizedSha256='a'.repeat(64),f=>f.build.files.pop()]){
    const f=structuredClone(facts);alter(f);assert.throws(()=>call('validateHistoricalFacts',f));}
});
test('any .git lstat entry including a broken link refuses archived mode without using existsSync',()=>{
  let reads=0;const absent={lstatSync(file){reads++;assert.equal(norm(file),norm(p.join(root,'.git')));throw Object.assign(Error('missing'),{code:'ENOENT'});}};
  assert.equal(call('assertArchivedGitAbsent',absent),true);assert.equal(reads,1);
  for(const result of [{isFile:()=>true},{isDirectory:()=>true},{isSymbolicLink:()=>true}])assert.throws(()=>call('assertArchivedGitAbsent',{existsSync:()=>false,lstatSync:()=>result}),/GIT_METADATA_PRESENT/u);
  assert.throws(()=>call('assertArchivedGitAbsent',{lstatSync(){throw Object.assign(Error('denied'),{code:'EACCES'});}}),/denied/u);
});
function memberFixture(domain='sources',relative='desktop/fixture.ts',body=Buffer.from('one\r\ntwo\r\n')){
  const file=p.join(root,relative),state={bytes:body,dev:1n,ino:2n,mtimeNs:3n,ctimeNs:4n,nlink:1n,link:false,parentLink:false,escape:false,reads:0};
  const stat=(isFile=true)=>({size:BigInt(state.bytes.length),dev:state.dev,ino:state.ino,mtimeNs:state.mtimeNs,ctimeNs:state.ctimeNs,nlink:state.nlink,isFile:()=>isFile,isDirectory:()=>!isFile,isSymbolicLink:()=>isFile?state.link:state.parentLink});
  const io={lstatSync(value){return stat(norm(value)===norm(file));},realpathSync:{native:value=>state.escape?'E:/outside':value},readFileSync(){state.reads++;return state.bytes;}};
  const row={relative,path:file,domain,bytes:body.length,rawSha256:sha(body),normalizedSha256:domain==='sources'?sha(Buffer.from(body.toString('utf8').replaceAll('\r\n','\n'))):null};
  return {io,row,state,file};
}
test('archived source reads verify both raw and LF text digests with a new current identity',()=>{
  const f=memberFixture(),v=call('readArchivedMember',f.io,f.row,true);assert.equal(v.rawSha256,f.row.rawSha256);assert.equal(v.normalizedSha256,f.row.normalizedSha256);assert.equal(v.identity.ctimeNs,'4');assert.equal(v.identity.nlink,1);
});
test('binary proof never decodes or LF-normalizes binary bytes',()=>{
  const f=memberFixture('binaries','out/native/fixture.exe',Buffer.from([255,254,13,10,0]));const v=call('readArchivedMember',f.io,f.row,false);assert.equal(v.rawSha256,f.row.rawSha256);assert.equal(Object.hasOwn(v,'normalizedSha256'),false);
});
test('current-generation config source keeps the original raw-hash normalization exception',()=>{
  const f=memberFixture('sources','contracts/acceptance/current-generation.json',Buffer.from('{\r\n}\r\n'));f.row.normalizedSha256=f.row.rawSha256;
  assert.equal(call('readArchivedMember',f.io,f.row,true).normalizedSha256,f.row.rawSha256);
});
test('historical stat is provenance only while each current read rejects mutation or links',()=>{
  const f=memberFixture();f.row.statIdentity={ino:'historical-other',ctimeNs:'old'};assert.equal(call('readArchivedMember',f.io,f.row,true).identity.ino,'2');
  for(const mutate of [g=>g.state.link=true,g=>g.state.nlink=2n,g=>g.state.parentLink=true,g=>g.state.escape=true,g=>g.state.bytes=Buffer.from('changed')]){const g=memberFixture();mutate(g);assert.throws(()=>call('readArchivedMember',g.io,g.row,true));}
  const g=memberFixture();g.io.readFileSync=()=>{g.state.ctimeNs++;return g.state.bytes;};assert.throws(()=>call('readArchivedMember',g.io,g.row,true),/CHANGED/u);
});
function proof(){
  const rows=facts.contention.sourceClosure.map(r=>({relative:r.relative,domain:r.domain,path:r.path,bytes:r.bytes,rawSha256:r.rawSha256,...(r.domain==='sources'?{normalizedSha256:r.normalizedSha256}:{}),identity:{...r.statIdentity,kind:'file'}}));
  const built=facts.build.files.map(r=>({relative:r.relative,path:r.path,bytes:r.bytes,rawSha256:r.rawSha256,identity:{...r.statIdentity,kind:'file'}}));
  return {kind:'ARCHIVED_RAW_PINNED_SCENE',root,historicalCommit:historical,historyFactsPin:{...api.HISTORY_FACTS_PIN},liveGitVerified:false,currentGitMetadata:'ABSENT',current131And33Pins:{sourceClosure:rows,buildMembers:built,sourceClosureCounts:{sources:126,binaries:5}},currentSnapshotSha256:'a'.repeat(64)};
}
test('complete archive identity comparisons reject restored Git, raw drift or per-stage ctime changes',()=>{
  const a=proof();assert.doesNotThrow(()=>call('assertSameArchivedDonorProvenance',a,structuredClone(a)));
  for(const change of [x=>x.liveGitVerified=true,x=>x.currentGitMetadata='PRESENT',x=>x.historicalCommit='0'.repeat(40),x=>x.current131And33Pins.sourceClosure[0].identity.ctimeNs='other',x=>x.current131And33Pins.buildMembers[0].rawSha256='0'.repeat(64)]){const b=structuredClone(a);change(b);assert.throws(()=>call('assertSameArchivedDonorProvenance',a,b));}
});
test('the helper is inert and has no Git, owning-module, subprocess, mutation or network capability',()=>{
  assert.equal(typeof api.readArchivedDonorProvenance,'function');assert.equal(typeof api.verifyArchivedDonorProvenance,'function');assert.equal(typeof api.getArchivedDonorProvenanceHelperPin,'function');
  const text=fs.readFileSync(new URL('./archived-donor-provenance.mjs',import.meta.url),'utf8');assert.doesNotMatch(text,/node:child_process|\b(?:execFile|spawn|fetch|writeFile|mkdir|unlink|rmSync|rename)\s*\(|\bimport\s*\(/u);
});
