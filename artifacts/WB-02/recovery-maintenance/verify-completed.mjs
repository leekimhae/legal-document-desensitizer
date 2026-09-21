import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,readdirSync,mkdirSync,copyFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
const area=resolve('.runtime/wb02-bulk-recovery');
const read=n=>JSON.parse(readFileSync(join(area,n+'.json'),'utf8'));
const before=read('acl-before'),after=read('acl-after'),batch=read('batch-result');
assert.equal(batch.exitCode,0);assert.equal(batch.stderrBytes,0);assert.equal(batch.error,null);
assert.equal(before.sids.length,233);assert.deepEqual(before.sids,after.sids);
assert.deepEqual(Object.keys(before.samples),Object.keys(after.samples));assert.equal(Object.keys(before.samples).length,3);
const owned=new Set(before.sids);const samples=[];
for(const [path,value] of Object.entries(before.samples)){
 // All recorded entries are Allow entries: their canonical reordering cannot
 // change access decisions. Compare complete rule multisets, retaining counts.
 assert.ok(value.rules.every(r=>r.split('|')[2]==='Allow'));
 assert.equal(after.samples[path].sddl.split('(')[0],value.sddl.split('(')[0], 'DACL control flags changed');
 const expected=value.rules.filter(r=>!owned.has(r.split('|')[0])).sort();
 const actual=after.samples[path].rules.slice().sort();assert.deepEqual(actual,expected);
 samples.push({pathAsCaptured:path,before:value.rules.length,after:actual.length,unrelatedRulesPreserved:true});
}
assert.equal(readdirSync(resolve('.runtime/case-engine-recovery')).filter(n=>n.endsWith('.sidecar.json')).length,0);
const out=resolve('artifacts/WB-02/recovery-maintenance');mkdirSync(out,{recursive:true});
for(const name of ['build.mjs','test.mjs','run-real.mjs','AclSnapshot.cs','acl-before.json','acl-after.json','batch-result.json','real-ids.json'])copyFileSync(join(area,name),join(out,name));
const digest=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const report={status:'passed',capturedAt:new Date().toISOString(),scope:'one-off test residue cleanup, not product acceptance',fixture:{passed:true,root:'.runtime/wb02-bulk-recovery/fixture-7904f2b0-fcf1-4def-a1b5-cd650ba2a4c1',checks:8},jobs:233,remaining:0,...batch,samples,limitations:['Permission preservation checked on isolated fixture and three actual targets; not a full-filesystem ACL comparison.','C# console used the system code page, so captured Chinese sample labels are damaged; before/after keys match exactly and SID/access-rule fields are ASCII.','Initial postcheck failed on sample-key decoding, then on array order. Saved snapshots were independently compared as exact Allow-rule multisets; cleanup was not rerun.'],evidenceHashes:Object.fromEntries(['build.mjs','test.mjs','run-real.mjs','AclSnapshot.cs','acl-before.json','acl-after.json','real-ids.json'].map(n=>[n,digest(join(out,n))]))};
writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({status:report.status,jobs:233,remaining:0,durationMs:batch.durationMs,samples:3}));
