import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {inflateRawSync} from 'node:zlib';

const R=path.dirname(fileURLToPath(import.meta.url)),M=path.resolve(R,'../../..');
const W='E:/CodexData/Home/worktrees/wb08-rg64-current-02/2026案件脱敏软件';
const D=path.join(R,'static-candidate-03'),B=path.join(M,'.task-work/ISOLATION-ROOT-20261031-03/build-record-01');
const SOURCE_COMMIT='dfe9f486feb7b93861dbcb953db14a9431309856';
const CONFIG_SHA='194ccb6daa239a473b205f1a20304dc73abcebcb75a29a9f7fd91ea3e704b49c';
const FIXES={
  'desktop/electron/sidecar/supervisor.ts':'f9593ae1d9b488842beeb2ae2f4d88dedecae2d9261957b5d8ad9339830695dc',
  'tests/product/sidecar-prepare-drain.test.mjs':'714236ade7a72b8f4d95faefbaf9746bdcac51bfab9e68ed5b7200ea38735309'
};
const norm=x=>path.win32.resolve(x).toLowerCase(),sha=b=>createHash('sha256').update(b).digest('hex');
function raw(file){const st=fs.lstatSync(file);assert(st.isFile()&&!st.isSymbolicLink(),file);return fs.readFileSync(file);}
const json=file=>JSON.parse(raw(file)),manifest=json(path.join(D,'manifest.json'));
function pin(file,row){const b=raw(file);assert.equal(b.length,row.bytes,file);assert.equal(sha(b),row.rawSha256,file);return b;}
function safeRelative(name){
  assert.equal(typeof name,'string');assert(name&&!path.win32.isAbsolute(name)&&!name.includes('\\'),name);
  for(const part of name.split('/'))assert(part&&part!=='.'&&part!=='..'&&!/[<>:"|?*\x00-\x1f]/u.test(part)&&!/[. ]$/u.test(part)&&!/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/iu.test(part),name);
  return name.normalize('NFC').toLowerCase();
}
const safeSet=names=>{const keys=names.map(safeRelative);assert.equal(new Set(keys).size,keys.length,'duplicate or Windows-alias member');return keys.sort();};
function tree(root){const out=[];function visit(dir,rel=''){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const f=path.join(dir,e.name),r=rel?rel+'/'+e.name:e.name;assert(!fs.lstatSync(f).isSymbolicLink(),f);if(e.isDirectory())visit(f,r);else{assert(e.isFile(),f);out.push(r);}}}visit(root);return out.sort();}
const crcTable=Uint32Array.from({length:256},(_,i)=>{let n=i;for(let b=0;b<8;b++)n=(n&1)?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
function crc32(bytes){let n=0xffffffff;for(const b of bytes)n=crcTable[(n^b)&255]^(n>>>8);return (n^0xffffffff)>>>0;}
let zipCache;
function zipMembers(){
  if(zipCache)return zipCache;
  const zip=json(path.join(R,'static-zip-roundtrip.json')),bytes=pin(zip.path,zip);
  assert.equal(bytes.length,1523163);assert.equal(sha(bytes),'412bec4342f824ff07a4b0b335c4d3ebc93e2ecf930b1ffb49975faf2b64ed67');
  let eocd=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--){if(bytes.readUInt32LE(i)===0x06054b50&&i+22+bytes.readUInt16LE(i+20)===bytes.length){eocd=i;break;}}
  assert(eocd>=0,'ZIP end record');assert.equal(bytes.readUInt16LE(eocd+4),0);assert.equal(bytes.readUInt16LE(eocd+6),0);
  const count=bytes.readUInt16LE(eocd+10),cdSize=bytes.readUInt32LE(eocd+12),cdOffset=bytes.readUInt32LE(eocd+16);
  assert.equal(bytes.readUInt16LE(eocd+8),count);assert.equal(count,53);assert.equal(cdOffset+cdSize,eocd);
  const rows=[],ranges=[];let at=cdOffset,total=0;
  for(let i=0;i<count;i++){
    assert(at+46<=eocd);assert.equal(bytes.readUInt32LE(at),0x02014b50);
    const flags=bytes.readUInt16LE(at+8),method=bytes.readUInt16LE(at+10),crc=bytes.readUInt32LE(at+16),packed=bytes.readUInt32LE(at+20),size=bytes.readUInt32LE(at+24);
    const nl=bytes.readUInt16LE(at+28),el=bytes.readUInt16LE(at+30),cl=bytes.readUInt16LE(at+32),disk=bytes.readUInt16LE(at+34),mode=(bytes.readUInt32LE(at+38)>>>16)&0xf000,offset=bytes.readUInt32LE(at+42);
    assert.equal(flags&~0x0800,0,'no encryption/descriptors');assert([0,8].includes(method));assert([0,0x8000].includes(mode),'no symlink or directory entry');assert.equal(disk,0);
    assert(packed!==0xffffffff&&size!==0xffffffff&&offset!==0xffffffff,'no ZIP64');assert(size<=64*1024*1024&&at+46+nl+el+cl<=eocd);
    const nameBytes=bytes.subarray(at+46,at+46+nl),name=new TextDecoder('utf-8',{fatal:true}).decode(nameBytes);safeRelative(name);
    assert(offset+30<=cdOffset);assert.equal(bytes.readUInt32LE(offset),0x04034b50);assert.equal(bytes.readUInt16LE(offset+6),flags);assert.equal(bytes.readUInt16LE(offset+8),method);
    assert.equal(bytes.readUInt32LE(offset+14),crc);assert.equal(bytes.readUInt32LE(offset+18),packed);assert.equal(bytes.readUInt32LE(offset+22),size);
    const localName=bytes.readUInt16LE(offset+26),localExtra=bytes.readUInt16LE(offset+28),start=offset+30+localName+localExtra,end=start+packed;
    assert(bytes.subarray(offset+30,offset+30+localName).equals(nameBytes),'local/central name');assert(end<=cdOffset);
    const compressed=bytes.subarray(start,end),payload=method===0?compressed:inflateRawSync(compressed,{maxOutputLength:64*1024*1024});
    assert.equal(payload.length,size,name);assert.equal(crc32(payload),crc,name);total+=size;assert(total<64*1024*1024);
    rows.push({name,raw:payload});ranges.push([offset,end]);at+=46+nl+el+cl;
  }
  assert.equal(at,eocd);safeSet(rows.map(x=>x.name));ranges.sort((a,b)=>a[0]-b[0]);for(let i=1;i<ranges.length;i++)assert(ranges[i-1][1]<=ranges[i][0],'overlapping ZIP entries');
  zipCache=rows;return rows;
}

test('static manifest freezes 52 members and explicitly grants zero runtime/G/UI/full authority',()=>{
  assert.equal(sha(raw(path.join(D,'manifest.json'))),'5946317c58c38712076df4a70e1872f11b855de20a881ccdbd1ef1a353b75733');
  assert.equal(manifest.status,'STATIC_VERIFICATION_ARTIFACT_ONLY');assert.equal(norm(manifest.sourceRoot),norm(W));assert.equal(manifest.sourceCommit,SOURCE_COMMIT);assert.equal(manifest.mainMinimalFixCommit,'dd53bda1');
  assert.equal(manifest.files,52);assert.equal(manifest.rows.length,52);assert.equal(manifest.bytes,7698413);assert.equal(manifest.builtMembers,33);assert.equal(manifest.sourceFiles,1363);assert.equal(manifest.toolFiles,32);assert.equal(manifest.moduleMembers,314);
  for(const k of ['standaloneRuntimePackage','runtimeIncluded','productExecuted','GPassed','WB08','WB09'])assert.equal(manifest[k],false,k);
  for(const k of ['newGCount','newUICount','newFullCount'])assert.equal(manifest[k],0,k);
  safeSet(manifest.rows.map(x=>x.relative));assert(!manifest.rows.some(x=>/(^|\/)(?:\.runtime|node_modules)(\/|$)/iu.test(x.relative)));
  assert(!manifest.rows.some(x=>/static-artifact\.test|final-verification/iu.test(x.relative)),'no test or final-verification self reference');
  const rca=path.join(M,'docs/verification/WB08-ISOLATION_REQUIRED根因与修复-20261031.md'),text=raw(rca).toString('utf8'),status=text.split('\n').find(x=>x.startsWith('状态：'));
  assert(status&&/原G03?仍失败/u.test(status)&&/真实G\/UI批次0/u.test(status)&&/完整回归0/u.test(status));
  assert(/不含完整运行时/u.test(text)&&/不是独立可运行发布包/u.test(text));
  const links=[...text.matchAll(/\[[^\]]+\]\(([^)]+)\)/gu)].map(x=>x[1]),zipLink=links.find(x=>x.endsWith('.zip'));assert(zipLink&&!path.win32.isAbsolute(zipLink));assert.equal(norm(path.resolve(path.dirname(rca),zipLink)),norm(json(path.join(R,'static-zip-roundtrip.json')).path));assert(fs.existsSync(path.resolve(path.dirname(rca),zipLink)));
  const readme=raw(path.join(M,'README.md')).toString('utf8');assert([...readme.matchAll(/\[[^\]]+\]\(([^)]+)\)/gu)].some(x=>norm(path.resolve(M,x[1]))===norm(rca)));
  const head=raw(path.join(M,'docs/产品设计与分阶段任务书.md')).toString('utf8').split('\n').find(x=>x.includes('**WB08-ISOLATION-ROOT-01**'));assert(head&&/原G仍失败/u.test(head)&&/门禁false/u.test(head)&&/不冻结/u.test(head));assert(!/(?:GPassed|G\s*passed)\s*[:=]\s*true|(?:正式G|原G|G03).{0,6}已通过|(?:已|完成)冻结/iu.test(head));
});
test('all 52 source files and sealed copies retain exact original bytes and SHA',()=>{
  let bytes=0;for(const row of manifest.rows){safeRelative(row.relative);const source=pin(row.source,row),copy=pin(path.join(D,row.relative),row);assert(source.equals(copy),row.relative);bytes+=source.length;}
  assert.equal(bytes,manifest.bytes);assert.deepEqual(tree(D),[...manifest.rows.map(x=>x.relative),'manifest.json'].sort());
});
test('ZIP has exactly 53 unique safe regular-file names and valid independent CRC/size records',()=>{
  const rows=zipMembers();assert.equal(rows.length,53);assert.deepEqual(safeSet(rows.map(x=>x.name)),safeSet([...manifest.rows.map(x=>x.relative),'manifest.json']));
});
test('all 53 ZIP payloads independently roundtrip to sealed raw bytes without extraction',()=>{
  for(const row of zipMembers())assert(row.raw.equals(raw(path.join(D,row.name))),row.name);
});
test('successful static receipt binds 33 candidate outputs, its nine records and no product execution',()=>{
  const r=json(path.join(B,'receipt.json'));assert.equal(r.status,'CANDIDATE_BUILD_ONLY_NO_G_OR_UI_QUALIFICATION');assert.equal(r.sourceCommit,SOURCE_COMMIT);assert.equal(norm(r.sourceRoot),norm(W));assert.equal(r.originalConfigRawSha256,CONFIG_SHA);
  assert.equal(r.members.length,33);assert.deepEqual(r.members,json(path.join(B,'members.json')));assert.equal(r.records.length,9);
  assert.equal(r.actualBatchCount,0);assert.equal(r.GCount,0);assert.equal(r.fullCount,0);for(const k of ['nativeProductExecuted','appExecuted','oldReceiptModified'])assert.equal(r[k],false,k);
  assert.equal(r.nativeCompilerOnly,true);for(const row of r.records)pin(row.path,row);
  const out=manifest.rows.filter(x=>x.relative.startsWith('out/'));assert.equal(out.length,33);assert.deepEqual(safeSet(out.map(x=>x.relative.slice(4))),safeSet(r.members.map(x=>x.relative)));
  for(const row of r.members){pin(path.join(r.outputRoot,row.relative),row);pin(path.join(D,'out',row.relative),row);}
});
test('all 1363 source pins are unchanged before/after and still bind the current W2 sources',()=>{
  const before=raw(path.join(B,'source-before.json')),after=raw(path.join(B,'source-after.json'));assert(before.equals(after));const rows=JSON.parse(before);assert.equal(rows.length,1363);safeSet(rows.map(x=>x.relative));
  for(const row of rows)pin(path.join(W,row.relative),row);
  for(const [relative,hash]of Object.entries(FIXES))assert.equal(rows.find(x=>x.relative===relative)?.rawSha256,hash,relative);
});
test('all 32 tool pins are unchanged before/after and remain byte-bound to actual tools',()=>{
  const before=raw(path.join(B,'tools-before.json')),after=raw(path.join(B,'tools-after.json'));assert(before.equals(after));const rows=JSON.parse(before);assert.equal(rows.length,32);assert.equal(new Set(rows.map(x=>norm(x.path))).size,32);
  for(const row of rows)pin(row.path,row);const r=json(path.join(B,'receipt.json'));pin(r.adapter.path,r.adapter);pin(r.node.path,r.node);
});
test('actual module graph and 314 module pins include the reviewed supervisor in the emitted main graph',()=>{
  const graph=json(path.join(B,'module-graph.json')),members=json(path.join(B,'module-members.json'));assert.deepEqual(Object.keys(graph).sort(),['main','preload','renderer']);assert.equal(members.length,314);assert.equal(new Set(members.map(x=>norm(x.path))).size,314);
  const supervisor=norm(path.join(W,'desktop/electron/sidecar/supervisor.ts'));
  for(const k of ['parsed','emitted'])assert(graph.main[k].some(x=>norm(x)===supervisor));
  const fixed=members.find(x=>norm(x.path)===supervisor);assert.equal(fixed?.rawSha256,FIXES['desktop/electron/sidecar/supervisor.ts']);for(const row of members)pin(row.path,row);
});
test('Main/W2 repair bytes and original 194ccb config remain identical to the sealed sources and config binding',()=>{
  for(const [relative,hash]of Object.entries(FIXES)){const main=raw(path.join(M,relative)),w2=raw(path.join(W,relative)),sealed=raw(path.join(D,'source',relative));assert.equal(sha(main),hash);assert(main.equals(w2)&&main.equals(sealed),relative);}
  const relative='desktop/electron.vite.config.ts';assert.equal(sha(raw(path.join(W,relative))),CONFIG_SHA);assert.equal(sha(raw(path.join(D,'source',relative))),CONFIG_SHA);
  const binding=json(path.join(B,'config-binding.json'));assert.equal(binding.originalConfigRawSha256,CONFIG_SHA);assert.equal(norm(binding.configFile),norm(path.join(W,relative)));assert.deepEqual(Object.keys(binding.targets).sort(),['main','preload','renderer']);
  for(const [name,row]of Object.entries(binding.targets)){assert.equal(norm(row.outDir),norm(path.join(M,'.task-work/ISOLATION-ROOT-20261031-03/candidate/out',name)));assert.equal(norm(row.cacheDir),norm(path.join(M,'.task-work/ISOLATION-ROOT-20261031-03/cache',name)));}
});
test('build failures 01/02 remain immutable raw originals plus private copies, including partial compiler output',()=>{
  const pins={'01':'fb1b21aed857718b9612e1b2021cacec72f63d609b76f7cb58fa4bce6b710920','02':'c777aea1eead85cfd46093cbbb160fd9bdfE12943cabd7401383a663b718920e'.toLowerCase()};
  for(const [id,hash]of Object.entries(pins)){const dir=path.join(R,'build-failure-'+id),file=path.join(dir,'copy-manifest.json');assert.equal(sha(raw(file)),hash);const m=json(file);assert.equal(m.exitCode,1);assert.equal(m.sourceCommit,SOURCE_COMMIT);assert.equal(m.sourcePreserved,true);assert.equal(m.GCount,0);assert.equal(m.fullCount,0);assert.equal(m.rows.length,id==='01'?4:7);
    const expected=['copy-manifest.json'];for(const row of m.rows){const relative=row.member??row.name;safeRelative(relative);expected.push(relative);const original=pin(row.source,row),copy=pin(path.join(dir,relative),row);assert(original.equals(copy),relative);}assert.deepEqual(tree(dir),expected.sort());
    if(id==='01'){assert.equal(m.compilerReached,false);assert.equal(m.actualBatchCount,0);}else{assert.equal(m.nativeProductExecuted,false);assert.equal(m.appExecuted,false);assert.deepEqual(m.nativeCompiled,['SecretPrompt.exe']);}
  }
});
