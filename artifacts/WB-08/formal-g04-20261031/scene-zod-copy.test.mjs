import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
let api={};try{api=await import('./scene-zod-copy.mjs');}catch(e){if(e.code!=='ERR_MODULE_NOT_FOUND')throw e;}
const call=(name,...args)=>{assert.equal(typeof api[name],'function',`${name} is not implemented`);return api[name](...args);};
const old=JSON.parse(fs.readFileSync(new URL('../closeout-20261031/recovery/executable-restore-01/continuation-01/zod-copy.json',import.meta.url)));
const donor='E:/CodexData/Projects/2026案件脱敏软件/node_modules/.pnpm/zod@4.5.4/node_modules/zod';
const target='E:/CodexData/Projects/WB08G04-20261031';
const lockRaw=fs.readFileSync(new URL('../../../pnpm-lock.yaml',import.meta.url));
const packageRaw=fs.readFileSync(path.win32.join(donor,'package.json'));
const rowClone=()=>old.map(r=>({...r,source:{...r.source,identity:{...r.source.identity}},target:{...r.target,identity:{...r.target.identity}}}));

test('Zod CLI uses only fixed check/copy modes and the agreed separate output root',()=>{
  assert.equal(call('parseArgs',['--check']),'check');assert.equal(call('parseArgs',['--copy']),'copy');
  for(const args of [[],['--copy','--root','E:/other'],['--copy','--retry'],['--check','--copy']])assert.throws(()=>call('parseArgs',args));
  assert.equal(api.TARGET_SOURCE_ROOT,target);assert.equal(api.DONOR_SOURCE_ROOT,donor);assert.match(api.OUTPUT_ROOT,/formal-g04-20261031\/zod-copy-01$/u);
});
test('the original 828-member closed proof yields exact 5797652 bytes and 29 nonempty directories',()=>{
  const v=call('describeZod',old);assert.equal(v.files,828);assert.equal(v.bytes,5797652);assert.equal(v.dirs.length,29);
  assert(v.rows.every(r=>r.logical==='node_modules/zod/'+r.relative));assert.equal(v.rows.find(r=>r.relative==='package.json').rawSha256,'5a1983857f982cc7d69336f32053ac7e38780de313d9e18ca3f7b9b7f2f94298');
});
test('MAIN package provenance selects historical .source identity, never old S .target identity',()=>{
  const v=call('describeZod',old);assert.deepEqual(v.rows[0].sealedDonorIdentity,old[0].source.identity);
  const valid=rowClone();valid[0].target.identity=null;assert.equal(call('describeZod',valid).files,828);
  const bad=rowClone();bad[0].source.identity=null;assert.throws(()=>call('describeZod',bad));
});
test('fixed lock, exact zod package block/integrity and package-json raw pin authenticate version4.5.4',()=>{
  assert.equal(call('validateZodPackagePins',lockRaw,packageRaw),true);
  assert.throws(()=>call('validateZodPackagePins',Buffer.concat([lockRaw,Buffer.from('\n')]),packageRaw));
  assert.throws(()=>call('validateZodPackagePins',lockRaw,Buffer.from('{"name":"zod","version":"4.5.5"}')));
});
test('lock parser cannot borrow a neighboring version integrity or a snapshots-section key',()=>{
  const integrity='sha512-sC95tT5iHHH9gtpj6A81kh+NEaRAUFN+qlUPDUbRfOMvNf5QCBqsb3WgvnpVtK5Y+4UfA6KqufotuTvMGiTlsA==';
  assert.equal(call('lockedZodIntegrity','packages:\n  zod@4.5.4:\n    resolution: {integrity: '+integrity+'}\n'),integrity);
  for(const text of ['packages:\n  zod@4.5.40:\n    resolution: {integrity: '+integrity+'}\n','packages:\n  other@1.0.0:\n    resolution: {integrity: '+integrity+'}\nsnapshots:\n  zod@4.5.4: {}\n'])assert.throws(()=>call('lockedZodIntegrity',text));
});
test('missing, duplicate or an extra member cannot alter the closed Zod copy set',()=>{
  assert.equal(call('describeZod',old).files,828);
  for(const alter of [r=>r.pop(),r=>r.push(r[0]),r=>r[1]=r[0]]){const rows=rowClone();alter(rows);assert.throws(()=>call('describeZod',rows));}
});
test('historical source cache and donor-target sizes/digests must agree for every member',()=>{
  for(const alter of [r=>r[0].source.rawSha256='0'.repeat(64),r=>r[0].target.bytes++,r=>r[0].target.rawSha256='0'.repeat(64),r=>r[0].source.identity.nlink=2]){const rows=rowClone();alter(rows);assert.throws(()=>call('describeZod',rows));}
});
test('donor paths cannot be relabeled to another package or source root',()=>{
  const rows=rowClone();rows[0].source.path='E:/outside/LICENSE';assert.throws(()=>call('describeZod',rows),/DONOR_PATH/u);
});
test('traversal, stream names, aliases and file-directory collisions are rejected',()=>{
  for(const relative of ['../out','C:/out','a:stream','a\\b','NUL','trailing.']){const rows=rowClone();rows[0].relative=relative;assert.throws(()=>call('describeZod',rows));}
});
function verified(){return old.map(row=>{const i={bytes:row.source.bytes,dev:row.source.identity.dev,ino:row.source.identity.ino,mtimeNs:'1',ctimeNs:'1',nlink:1,kind:'file'};return {relative:row.relative,bytes:row.source.bytes,rawSha256:row.source.rawSha256,
  source:{path:path.win32.join(donor,row.relative),bytes:row.source.bytes,rawSha256:row.source.rawSha256,identity:i},
  target:{path:path.win32.join(target,'node_modules/zod',row.relative),bytes:row.target.bytes,rawSha256:row.target.rawSha256,identity:{...i,ino:String(BigInt(i.ino)+100000n)}}};});}
test('receipt keeps the agreed 828 nested source/target pin rows and explicit donor/product commits',()=>{
  const rows=verified(),v=call('makeZodReceipt',rows,'a'.repeat(40));
  assert.equal(v.files.length,828);assert.equal(v.bytes,5797652);assert.equal(v.sourceRoot,donor);assert.equal(v.targetRoot,path.win32.join(target,'node_modules/zod'));
  assert.equal(v.sourceCommit,null);assert.equal(v.sourceKind,'LOCKED_LOCAL_PACKAGE_PAYLOAD');assert.equal(v.gitQualified,false);assert.equal(Object.hasOwn(v,'donorHead'),false);
  assert.equal(v.lockPin.rawSha256,'a0de3785e690f41690b3ce96111f7eecefc2ce2772510d9d083918dbab23b2c7');assert.equal(v.packageJsonPin.rawSha256,'5a1983857f982cc7d69336f32053ac7e38780de313d9e18ca3f7b9b7f2f94298');assert.deepEqual(v.package.name,'zod');assert.equal(v.package.version,'4.5.4');
  assert.equal(v.productSourceCommit,'a'.repeat(40));assert.equal(v.targetHead,v.productSourceCommit);assert.equal(v.targetSourceRoot,target);
  assert.equal(v.allRawMatched,true);assert.equal(v.targetPlainIndependent,true);
  for(const key of ['NativeCount','modelCount','GCount','UICount','fullCount'])assert.equal(v[key],0);
});
test('receipt refuses incomplete rows, wrong target scope, shared identities and unbound final commits',()=>{
  for(const alter of [r=>r.pop(),r=>r[0].target.path='E:/outside/x',r=>r[0].target.identity.ino=r[0].source.identity.ino]){const rows=verified();alter(rows);assert.throws(()=>call('makeZodReceipt',rows,'a'.repeat(40)));}
  assert.throws(()=>call('makeZodReceipt',verified(),'UNBOUND_FINAL_HEAD'));
});
test('runtime and Zod tools share the same fixed new source root without invoking either CLI',()=>{
  assert.equal(api.TARGET_SOURCE_ROOT,target);const code=fs.readFileSync(new URL('./scene-zod-copy.mjs',import.meta.url),'utf8');
  assert.match(code,/from '\.\/scene-copy\.mjs'/u);assert.doesNotMatch(code,/\b(?:fetch|eval)\s*\(|\b(?:unlinkSync|rmSync|renameSync)\s*\(/u);
});
test('MAIN payload has no live-Git source claim and no archived-S helper in its active path',()=>{
  const code=fs.readFileSync(new URL('./scene-zod-copy.mjs',import.meta.url),'utf8');assert.doesNotMatch(code,/archived-donor-provenance|gitState\(DONOR_ROOT|gitState\(MAIN|\bdonorHead:/u);
  assert.match(code,/gitState\(TARGET_ROOT,TARGET_HEAD\)/u);assert.match(code,/ZOD_HISTORICAL_DONOR_IDENTITY/u);assert.match(code,/LOCKED_LOCAL_PACKAGE_PAYLOAD/u);
});
