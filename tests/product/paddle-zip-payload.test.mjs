import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,realpathSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {join,relative} from 'node:path';
import {writeArchive,measureBuffer} from '../../tools/portable/zip-write.mjs';
import {indexedZip} from '../../tools/paddle/zip-payload.mjs';

function temporary(t){
 const base=realpathSync('.'),root=mkdtempSync(join(base,'.paddle-zip-test-'));
 t.after(()=>{assert.match(relative(base,root),/^\.paddle-zip-test-[A-Za-z0-9]+$/);rmSync(root,{recursive:true});});
 return root;
}
const entry=(name,data)=>({name,...measureBuffer(Buffer.from(data),'deflate')});
test('indexed ZIP reader verifies compressed Unicode and zero-byte runtime files',async t=>{
 const archive=join(temporary(t),'valid.zip');
 await writeArchive(archive,[entry('ASCII/中文.txt','仅供测试'),entry('ASCII/empty.py','')]);
 const z=indexedZip(archive);
 try{assert.equal(z.read('ASCII/中文.txt').data.toString(),'仅供测试');assert.equal(z.read('ASCII/empty.py').bytes,0);assert.throws(()=>z.read('missing'));}finally{z.close();}
});
test('indexed ZIP reader rejects traversal before any extraction',async t=>{
 const archive=join(temporary(t),'traversal.zip');await writeArchive(archive,[entry('../escape.txt','x')]);
 assert.throws(()=>indexedZip(archive));
});
test('indexed ZIP reader rejects a local header that disagrees with the central directory',async t=>{
 const archive=join(temporary(t),'tampered.zip');await writeArchive(archive,[entry('ASCII/a.txt','text')]);
 const bytes=readFileSync(archive);bytes[30]=66;writeFileSync(archive,bytes);
 const z=indexedZip(archive);try{assert.throws(()=>z.read('ASCII/a.txt'));}finally{z.close();}
});
