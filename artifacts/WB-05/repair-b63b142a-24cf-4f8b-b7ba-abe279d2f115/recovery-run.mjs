import {readFile,writeFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,join,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const repo=resolve('.'),evidence=join(repo,'artifacts/WB-05/repair-b63b142a-24cf-4f8b-b7ba-abe279d2f115');
const records=JSON.parse(await readFile(join(evidence,'recovery-before/journals.json'),'utf8'));
const roots=[...new Set(records.map(row=>row.recoveryRoot))].sort((a,b)=>Number(b.replaceAll('\\','/').includes('/.runtime/'))-Number(a.replaceAll('\\','/').includes('/.runtime/'))||a.localeCompare(b));
const {recoverCaseEngineTestJobs}=await import(pathToFileURL(join(repo,'tests/product/fixtures/case-engine-recovery.mjs')));
const result={scope:'only-backed-up-failed-formal-test-jobs',startedAt:new Date().toISOString(),roots:[],status:'running'};
const save=()=>writeFile(join(evidence,'recovery-after.json'),JSON.stringify(result,null,2)+'\n');
await save();
try{
 for(const root of roots){
  const owned=records.filter(row=>row.recoveryRoot===root);
  assert.deepEqual((await readdir(root)).filter(name=>name.endsWith('.sidecar.json')).sort(),owned.map(row=>basename(row.source)).sort());
  for(const row of owned)assert.equal(createHash('sha256').update(await readFile(row.source)).digest('hex'),row.sha256);
  const started=Date.now();console.log(JSON.stringify({phase:'recover-start',root,jobs:owned.length,at:new Date().toISOString()}));
  const reclaimed=recoverCaseEngineTestJobs(repo,root);
  const after=(await readdir(root)).filter(name=>name.endsWith('.sidecar.json')).length;
  result.roots.push({root,before:owned.length,reclaimed,after,elapsedMs:Date.now()-started});await save();
  console.log(JSON.stringify({phase:'recover-complete',...result.roots.at(-1),at:new Date().toISOString()}));
 }
 result.status='passed';
}catch(error){result.status='failed';result.error=String(error.stack??error);process.exitCode=1;}
result.endedAt=new Date().toISOString();await save();
console.log(JSON.stringify({status:result.status,reclaimed:result.roots.reduce((sum,row)=>sum+row.reclaimed,0),error:result.error}));
