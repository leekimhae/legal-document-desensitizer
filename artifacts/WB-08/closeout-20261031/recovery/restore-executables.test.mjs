import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
let api={};try{api=await import('./restore-executables.mjs');}catch(error){if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const pin=(relative,text)=>({relative,bytes:Buffer.byteLength(text),rawSha256:sha(text)});
function fixture(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-exe-pure-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
function required(name){assert.equal(typeof api[name],'function',name+' implementation required');return api[name];}

test('plan is the default and restore requires its exact explicit flag',()=>{
 const parse=required('parseMode');assert.equal(parse([]),'plan');assert.equal(parse(['--plan']),'plan');assert.equal(parse(['--restore']),'restore');
 for(const args of [['--restore','--plan'],['--force'],['--restore=true'],['--config','x']])assert.throws(()=>parse(args),/EXPLICIT_PLAN_OR_RESTORE/);
});
test('pin paths reject traversal, ADS, absolute paths and Windows aliases',()=>{
 const normalize=required('normalizePins');
 for(const relative of ['../x','/x','C:/x','a\\b','a//b','a/./b','a:stream','NUL.txt','a./b','a /b'])assert.throws(()=>normalize([pin(relative,'x')]),/UNSAFE_RELATIVE/);
 assert.equal(normalize([pin('out/main/index.js','x')])[0].relative,'out/main/index.js');
});
test('pins reject case collisions, empty sets, wrong hashes and byte sizes',()=>{
 const normalize=required('normalizePins');assert.throws(()=>normalize([]),/EMPTY_PINS/);assert.throws(()=>normalize([pin('A','x'),pin('a','x')]),/DUPLICATE_PIN/);
 assert.throws(()=>normalize([{...pin('a','x'),bytes:-1}]),/PIN_SIZE/);assert.throws(()=>normalize([{...pin('a','x'),rawSha256:'f'}]),/PIN_SHA/);
});
test('exact source tree rejects missing, extra and byte-drift files',t=>{
 const check=required('assertPinnedTree'),dir=fixture(t),rows=[pin('a.txt','good')];fs.writeFileSync(path.join(dir,'a.txt'),'good');assert.equal(check(dir,rows).files,1);
 fs.writeFileSync(path.join(dir,'extra'),'x');assert.throws(()=>check(dir,rows),/UNEXPECTED_FILE/);fs.unlinkSync(path.join(dir,'extra'));
 fs.writeFileSync(path.join(dir,'a.txt'),'evil');assert.throws(()=>check(dir,rows),/HASH_DRIFT/);fs.unlinkSync(path.join(dir,'a.txt'));assert.throws(()=>check(dir,rows),/MISSING_FILE/);
});
test('residual Electron tree accepts only identical approved members',t=>{
 const check=required('assertPinnedTree'),dir=fixture(t),rows=[pin('dist/a','a'),pin('path.txt','dist/electron.exe')];fs.mkdirSync(path.join(dir,'dist'));fs.writeFileSync(path.join(dir,'dist/a'),'a');
 assert.equal(check(dir,rows,{subset:true}).missing.length,1);fs.writeFileSync(path.join(dir,'dist/a'),'b');assert.throws(()=>check(dir,rows,{subset:true}),/HASH_DRIFT/);
});
test('source and target hardlinks are rejected',t=>{
 const verify=required('verifyPinFile'),dir=fixture(t),file=path.join(dir,'a');fs.writeFileSync(file,'a');fs.linkSync(file,path.join(dir,'b'));assert.throws(()=>verify(file,pin('a','a')),/HARDLINK_REFUSED/);
});
test('junction ancestors are refused before reading or copying a source asset',t=>{
 const copy=required('copyPinnedExclusive'),dir=fixture(t),plain=path.join(dir,'plain'),alias=path.join(dir,'alias'),dst=path.join(dir,'dst');fs.mkdirSync(plain);fs.mkdirSync(dst);fs.writeFileSync(path.join(plain,'a'),'a');fs.symlinkSync(plain,alias,'junction');assert.throws(()=>copy(alias,dst,pin('a','a')),/REPARSE_OR_NON_DIRECTORY/);assert.equal(fs.existsSync(path.join(dst,'a')),false);
});
test('exclusive copy verifies source and creates independent exact target',t=>{
 const copy=required('copyPinnedExclusive'),dir=fixture(t),src=path.join(dir,'src'),dst=path.join(dir,'dst');fs.mkdirSync(src);fs.mkdirSync(dst);fs.mkdirSync(path.join(src,'nested'));fs.writeFileSync(path.join(src,'nested/a'),'x');
 copy(src,dst,pin('nested/a','x'));assert.equal(fs.readFileSync(path.join(dst,'nested/a'),'utf8'),'x');assert.notEqual(fs.statSync(path.join(src,'nested/a')).ino,fs.statSync(path.join(dst,'nested/a')).ino);
 assert.throws(()=>copy(src,dst,pin('nested/a','x')),/TARGET_EXISTS/);
});
test('copy refuses a mismatching source before target creation',t=>{
 const copy=required('copyPinnedExclusive'),dir=fixture(t),src=path.join(dir,'src'),dst=path.join(dir,'dst');fs.mkdirSync(src);fs.mkdirSync(dst);fs.writeFileSync(path.join(src,'a'),'wrong');assert.throws(()=>copy(src,dst,pin('a','right')),/HASH_DRIFT/);assert.equal(fs.existsSync(path.join(dst,'a')),false);
});
test('copy cannot escape its target root',t=>{
 const copy=required('copyPinnedExclusive'),dir=fixture(t);assert.throws(()=>copy(dir,dir,pin('../escape','x')),/UNSAFE_RELATIVE/);assert.equal(fs.existsSync(path.join(dir,'../escape')),false);
});
test('exact Python restoration preserves before bytes and uses pinned HEAD only',t=>{
 const restore=required('restoreExactFile'),dir=fixture(t),file=path.join(dir,'source.py'),record=path.join(dir,'record/before.py');fs.writeFileSync(file,'old\r\n');const result=restore({file,record,headBytes:Buffer.from('old\n'),beforeSha:sha('old\r\n'),headSha:sha('old\n')});
 assert.equal(result.changed,true);assert.equal(fs.readFileSync(record,'utf8'),'old\r\n');assert.equal(fs.readFileSync(file,'utf8'),'old\n');
});
test('unexpected Python raw bytes fail without any write',t=>{
 const restore=required('restoreExactFile'),dir=fixture(t),file=path.join(dir,'source.py'),record=path.join(dir,'record/before.py');fs.writeFileSync(file,'other');assert.throws(()=>restore({file,record,headBytes:Buffer.from('head'),beforeSha:sha('before'),headSha:sha('head')}),/PYTHON_RAW_NOT_APPROVED/);assert.equal(fs.existsSync(record),false);assert.equal(fs.readFileSync(file,'utf8'),'other');
});
test('incorrect archived HEAD bytes are rejected without modifying Python',t=>{
 const restore=required('restoreExactFile'),dir=fixture(t),file=path.join(dir,'source.py');fs.writeFileSync(file,'before');assert.throws(()=>restore({file,record:path.join(dir,'record'),headBytes:Buffer.from('bad'),beforeSha:sha('before'),headSha:sha('head')}),/HEAD_RAW_PIN/);assert.equal(fs.readFileSync(file,'utf8'),'before');
});
test('before record collision cannot overwrite original evidence',t=>{
 const restore=required('restoreExactFile'),dir=fixture(t),file=path.join(dir,'source.py'),record=path.join(dir,'record');fs.writeFileSync(file,'before');fs.writeFileSync(record,'keep');assert.throws(()=>restore({file,record,headBytes:Buffer.from('head'),beforeSha:sha('before'),headSha:sha('head')}),/TARGET_EXISTS/);assert.equal(fs.readFileSync(record,'utf8'),'keep');assert.equal(fs.readFileSync(file,'utf8'),'before');
});
test('compiler environment strips injection and isolates TEMP without changing budgets',()=>{
 const build=required('compilerEnvironment'),env=build({PATH:'fixed',SystemRoot:'C:\\Windows',NODE_OPTIONS:'--require evil',NODE_PATH:'evil',GIT_CONFIG:'evil',OTHER:'ok'},'E:\\owned\\temp');assert.equal(env.TEMP,'E:\\owned\\temp');assert.equal(env.TMP,env.TEMP);assert.equal(env.OTHER,'ok');assert.equal(env.NODE_OPTIONS,undefined);assert.equal(env.NODE_PATH,undefined);assert.equal(env.GIT_CONFIG,undefined);assert.equal(env.PATH,'fixed');
});
test('only the four original compiler entry points can be selected',()=>{
 const commands=required('nativeBuildCommands')('E:\\source','E:\\node.exe');assert.equal(commands.length,4);assert.deepEqual(commands.map(x=>path.win32.basename(x.args[0])),['build-path-broker.mjs','build-sidecar-host.mjs','build-mineru-host.mjs','build-secret-prompt.mjs']);assert.ok(commands.every(x=>x.executable==='E:\\node.exe'&&x.args.length===1&&!/acceptance|run-sidecar|mineru_worker/.test(x.args[0])));
});
test('only the exact system compiler permits managed hardlinks without copying',t=>{
 const verify=required('verifyCompilerFile'),root=fixture(t),file=path.join(root,'Microsoft.NET/Framework64/v4.0.30319/csc.exe');fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,'system compiler');fs.linkSync(file,path.join(root,'managed-system-link'));
 const result=verify(file,root);assert.equal(result.rawSha256,sha('system compiler'));assert.equal(result.identity.nlink,2);assert.equal(result.systemManagedHardlink,true);assert.throws(()=>verify(path.join(root,'managed-system-link'),root),/EXACT_SYSTEM_COMPILER/);
});
