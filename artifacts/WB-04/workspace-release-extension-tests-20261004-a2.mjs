import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
const run=()=>spawnSync(process.execPath,['.runtime/workspace-release-binding-20261004-a2.mjs','--check'],{encoding:'utf8',timeout:20000});
test('the generated output is added while the 200 product and 2 acceptance inputs stay frozen',()=>{
 const r=run();assert.equal(r.status,0,r.stderr);assert.equal(JSON.parse(r.stdout).sourceCount,203);
});
test('a changed generated delivery digest is refused and exact bytes are restored',async()=>{
 const p='contracts/release/portable-delivery-v1.json',before=await readFile(p);
 try{const changed=JSON.parse(before);changed.profiles[0].archiveSha256='0'.repeat(64);await writeFile(p,JSON.stringify(changed));const r=run();assert.equal(r.status,1);assert.match(r.stderr,/Pinned source\/generated output drift/);}
 finally{await writeFile(p,before);assert.deepEqual(await readFile(p),before);}
});
test('an extra unbound source is refused',async()=>{
 const p='tests/product/wb04a-unbound-probe-20261004-a2.test.mjs';await writeFile(p,'// probe\n',{flag:'wx'});
 try{const r=run();assert.equal(r.status,1);assert.match(r.stderr,/Unbound additional source/);}
 finally{await unlink(p);}
});
