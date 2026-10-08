import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { recoverCaseEngineTestJobs } from '../../../tests/product/fixtures/case-engine-recovery.mjs';
const repo=process.cwd(), evidence=resolve('artifacts/WB-05/repair-9d123c01-a8b0-4783-8ff4-5cb9795e7084');
for(const [from,to] of [['artifacts/WB-05/final-acceptance.json','formal-after-controlled-stop.json'],['artifacts/T09.1/full-regression-acceptance.json','full-after-controlled-stop.json'],['artifacts/WB-05/isolated-final-launch.json','isolated-launch-after-controlled-stop.json']])copyFileSync(from,join(evidence,to));
const root='C:\\Users\\29628\\AppData\\Local\\Temp\\wb05-final-temp-Sgzte8';
const fixture=join(root,'wb02-controller-IsECzT'), recovery=join(fixture,'recovery');
for(const path of [root,fixture,recovery]){
 const st=lstatSync(path);assert.ok(st.isDirectory()&&!st.isSymbolicLink());assert.equal(realpathSync(path).toLowerCase(),resolve(path).toLowerCase());
}
assert.equal(dirname(fixture),root);assert.deepEqual(readdirSync(root),['wb02-controller-IsECzT']);
const journals=readdirSync(recovery).filter(name=>name.endsWith('.sidecar.json'));
const backups=journals.map(name=>{const bytes=readFileSync(join(recovery,name));writeFileSync(join(evidence,'owned-'+name),bytes);return{name,sha256:createHash('sha256').update(bytes).digest('hex')};});
writeFileSync(join(evidence,'owned-recovery-before.json'),JSON.stringify({root,fixture,recovery,journals:backups,at:new Date().toISOString()},null,2)+'\n');
const recovered=recoverCaseEngineTestJobs(repo,recovery);
assert.equal(recovered,journals.length);
assert.equal(readdirSync(recovery).filter(name=>name.endsWith('.sidecar.json')).length,0);
writeFileSync(join(evidence,'owned-recovery-after.json'),JSON.stringify({root,fixture,recovery,recovered,journalsRemaining:0,fixturePreserved:existsSync(fixture),at:new Date().toISOString()},null,2)+'\n');
