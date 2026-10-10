import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sha} from './attachment-contract.mjs';
const repo=resolve(dirname(fileURLToPath(import.meta.url)),'../../..'),rel='artifacts/WB-07/upstream-resolution-20261010';
const index=spawnSync('git',['ls-files','--stage','-z','--',rel],{cwd:repo,encoding:'utf8',windowsHide:true});
assert.equal(index.status,0,index.stderr);
const rows=index.stdout.split('\0').filter(Boolean).map(row=>{const match=row.match(/^100644 ([a-f0-9]{40}) 0\t(.+)$/);assert.ok(match,row);return {objectId:match[1],path:match[2]};});
assert.ok(rows.length>300,'task evidence not staged');
const objects=spawnSync('git',['cat-file','--batch'],{cwd:repo,input:rows.map(row=>row.objectId).join('\n')+'\n',windowsHide:true,maxBuffer:20*1024*1024});
assert.equal(objects.status,0,objects.stderr?.toString());assert.equal(objects.error,undefined);
let cursor=0,total=0;
for(const row of rows) {
  const lineEnd=objects.stdout.indexOf(10,cursor),header=objects.stdout.subarray(cursor,lineEnd).toString();
  const match=header.match(/^([a-f0-9]{40}) blob (\d+)$/);assert.ok(match,header);assert.equal(match[1],row.objectId);
  cursor=lineEnd+1;const length=Number(match[2]),bytes=objects.stdout.subarray(cursor,cursor+length);cursor+=length+1;
  const working=await readFile(join(repo,row.path));assert.equal(working.length,length,row.path);assert.equal(sha(working),sha(bytes),row.path+' raw Git blob differs');total+=length;
}
assert.equal(cursor,objects.stdout.length);
console.log(JSON.stringify({mode:'read-only-index-blob-versus-working-original',files:rows.length,bytes:total,allOriginalBytesPreserved:true}));
