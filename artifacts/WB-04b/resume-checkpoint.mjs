import assert from 'node:assert/strict';
export async function validateRetained(record,logHash){
 assert.equal(record.status,'paused');assert.equal(record.formalPass,false);
 const expected=['packaged-sensitive-formal','sensitive-window-formal','discard-window-formal','adoption-matrix-formal'];
 assert.deepEqual(record.retainedPassedGates.map(r=>r.name),expected);
 for(const r of record.retainedPassedGates){
  assert.equal(r.status,'passed');assert.equal(r.exitCode,0);assert.equal(r.signal,null);
  assert.equal(r.log,`artifacts/WB-04b/post-lock-${r.name}.log`);
  assert.match(r.logSha256,/^[a-f0-9]{64}$/u);assert.equal(await logHash(r.log),r.logSha256,'Retained log bytes changed');
 }
 return structuredClone(record.retainedPassedGates);
}
