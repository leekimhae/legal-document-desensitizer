import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';

const source=path.resolve('tools/wb08/r4-round17/check-host-preservation.mjs');
const roots=['artifacts/WB-08/r4-full-candidate-20261113','artifacts/WB-08/step03-chain-20261116','artifacts/WB-08/step03-button-visibility-20261116'];
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
async function tool(){assert(fs.existsSync(source),'round17 host comparison source required');return import(pathToFileURL(source));}
function fixture(){
 const repo=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-r17-host-'));
 for(const root of roots)fs.mkdirSync(path.join(repo,root),{recursive:true});
 fs.mkdirSync(path.join(repo,roots[0],'full16-old'));fs.writeFileSync(path.join(repo,roots[0],'full16-old','fact.json'),'old fact');
 fs.writeFileSync(path.join(repo,roots[1],'old.txt'),'old text');
 const directories=[],files=[];
 function walk(relative){const absolute=path.join(repo,relative),s=fs.lstatSync(absolute,{bigint:true});directories.push({path:relative,ino:String(s.ino),dev:String(s.dev),birthtimeNs:String(s.birthtimeNs)});for(const name of fs.readdirSync(absolute).sort()){const p=relative+'/'+name,stat=fs.lstatSync(path.join(repo,p),{bigint:true});if(stat.isDirectory())walk(p);else files.push({path:p,bytes:Number(stat.size),mtimeNs:String(stat.mtimeNs),ino:String(stat.ino),dev:String(stat.dev),sha256:sha(fs.readFileSync(path.join(repo,p)))});}}
 for(const root of roots)walk(root);
 const baseline={status:'FROZEN_NOT_EXECUTED',run:'full17-20261116-01',utc:new Date().toISOString(),excluded:'current full17 directories only',roots,directories,links:[],files,noMoveRenameArchive:true};
 const baselineBytes=Buffer.from(JSON.stringify(baseline));
 const options={repo,baselineBytes,expectedSha256:sha(baselineBytes),expectedCounts:{roots:3,directories:directories.length,files:files.length,links:0}};
 const close=()=>{const actual=fs.realpathSync(repo);assert.equal(path.dirname(actual).toLowerCase(),fs.realpathSync(os.tmpdir()).toLowerCase());assert.match(path.basename(actual),/^wb08-r17-host-/u);fs.rmSync(actual,{recursive:true,force:true});};
 return{repo,baseline,options,close};
}

test('an exact old tree passes while only real direct full17 directories are excluded',async()=>{
 const api=await tool(),f=fixture();try{const current=path.join(f.repo,roots[0],'full17-20261116-01');fs.mkdirSync(current);fs.writeFileSync(path.join(current,'new-current.json'),'current evidence');const result=api.compareHostBaseline(f.options);assert.equal(result.status,'PASS');assert.equal(result.checkedFiles,2);assert.equal(result.checkedDirectories,4);assert.deepEqual(result.differences,[]);assert.deepEqual(result.excludedDirectories,[roots[0]+'/full17-20261116-01']);}finally{f.close();}
});

test('changed old bytes and added or missing paths cannot pass an exact set comparison',async()=>{
 const api=await tool(),f=fixture();try{fs.writeFileSync(path.join(f.repo,roots[0],'full16-old','fact.json'),'changed fact');fs.unlinkSync(path.join(f.repo,roots[1],'old.txt'));fs.writeFileSync(path.join(f.repo,roots[2],'full17-file.txt'),'this is a file, never excluded');fs.mkdirSync(path.join(f.repo,roots[2],'extra-directory'));const result=api.compareHostBaseline(f.options);assert.equal(result.status,'FAIL');for(const kind of ['FILE_CHANGED','FILE_MISSING','FILE_ADDED','DIRECTORY_ADDED'])assert(result.differences.some(row=>row.kind===kind),kind);}finally{f.close();}
});

test('same-name directory replacement is detected even when its file bytes are preserved',async()=>{
 const api=await tool(),f=fixture();try{const old=path.join(f.repo,roots[0],'full16-old'),saved=path.join(f.repo,roots[0],'full17-retained-fixture');fs.renameSync(old,saved);fs.mkdirSync(old);fs.copyFileSync(path.join(saved,'fact.json'),path.join(old,'fact.json'));const result=api.compareHostBaseline(f.options);assert.equal(result.status,'FAIL');assert(result.differences.some(row=>row.kind==='DIRECTORY_IDENTITY_CHANGED'&&row.path===roots[0]+'/full16-old'));}finally{f.close();}
});

test('a full17-prefixed reparse entry is reported and never followed or excluded',async t=>{
 const api=await tool(),f=fixture();try{
  // The desktop sandbox refuses junction creation (EPERM). Model only that native
  // lstat boundary; every other directory enumeration and byte read is real.
  const link=path.join(f.repo,roots[0],'full17-link');fs.mkdirSync(link);fs.writeFileSync(path.join(link,'must-not-read.txt'),'fixture-only');
  const realLstat=fs.lstatSync;t.mock.method(fs,'lstatSync',(file,...args)=>{const stat=realLstat(file,...args);return path.resolve(file)===link?{...stat,isSymbolicLink:()=>true,isDirectory:()=>true,isFile:()=>false}:stat;});
  const result=api.compareHostBaseline(f.options);assert.equal(result.status,'FAIL');assert(result.differences.some(row=>row.kind==='LINK_ADDED'));assert.equal(result.excludedDirectories.length,0);assert.equal(result.checkedFiles,2);
 }finally{t.mock.restoreAll();f.close();}
});

test('baseline digest, counts and unsafe paths are refused before traversal',async()=>{
 const api=await tool(),f=fixture();try{assert.throws(()=>api.compareHostBaseline({...f.options,expectedSha256:'0'.repeat(64)}),/BASELINE_SHA/);assert.throws(()=>api.compareHostBaseline({...f.options,expectedCounts:{...f.options.expectedCounts,files:3}}),/BASELINE_COUNTS/);const unsafe={...f.baseline,files:[{...f.baseline.files[0],path:'../outside'}]},baselineBytes=Buffer.from(JSON.stringify(unsafe));assert.throws(()=>api.compareHostBaseline({...f.options,baselineBytes,expectedSha256:sha(baselineBytes),expectedCounts:{...f.options.expectedCounts,files:1}}),/BASELINE_PATH/);}finally{f.close();}
});

test('result creation is restricted to this full17 artifact and never replaces an existing result',async()=>{
 const api=await tool(),f=fixture();try{const result=api.compareHostBaseline(f.options),parent=path.join(f.repo,roots[0],'full17-20261116-01','host-preservation');fs.mkdirSync(parent,{recursive:true});const output=path.join(parent,'final-host-comparison.json');api.writeHostComparison(result,output,{repo:f.repo});const original=fs.readFileSync(output);assert.throws(()=>api.writeHostComparison(result,output,{repo:f.repo}),/EEXIST/);assert.deepEqual(fs.readFileSync(output),original);assert.throws(()=>api.writeHostComparison(result,path.join(f.repo,roots[1],'overwrite.json'),{repo:f.repo}),/OUTPUT_SCOPE/);}finally{f.close();}
});
