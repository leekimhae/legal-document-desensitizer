import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
const guard='.runtime/workspace-window-binding-20261004-a1.mjs';
const run=(path=guard)=>spawnSync(process.execPath,[path,'--check'],{encoding:'utf8',timeout:20000});
test('acceptance extension keeps all 200 product inputs and both new source bindings',()=>{
  const r=run();assert.equal(r.error,undefined);assert.equal(r.status,0,r.stderr);
  const out=JSON.parse(r.stdout);assert.equal(out.baseSourceCount,200);assert.equal(out.acceptanceExtensionCount,2);
});
test('a drifted acceptance fixture is refused and its exact bytes are restored',async()=>{
  const path='desktop/electron/workspace-acceptance.ts', before=await readFile(path);
  try{await writeFile(path,Buffer.concat([before,Buffer.from('\n// acceptance drift probe\n')]));const r=run();assert.equal(r.status,1);assert.match(r.stderr,/changes drift/);}
  finally{await writeFile(path,before);assert.deepEqual(await readFile(path),before);}
});
test('an additional unbound source is refused rather than expanding the universe',async()=>{
  const path='tests/product/wb04a-unbound-probe-20261004-a1.test.mjs';
  await writeFile(path,'// unbound source probe\n',{flag:'wx'});
  try{const r=run();assert.equal(r.status,1);assert.match(r.stderr,/Unbound additional source/);}
  finally{await unlink(path);}
});
test('the original R3 guard remains strict about the two acceptance additions',()=>{
  const r=run('.runtime/wb04a-candidate-preflight-20261003-r3.mjs');assert.equal(r.status,1);
  assert.match(r.stderr,/new source outside 200-input candidate/);
});
