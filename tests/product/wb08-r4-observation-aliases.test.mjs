import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {preflightTable} from '../../tools/wb08/r4-host/planning.mjs';

const repo=fileURLToPath(new URL('../../',import.meta.url));
const revision=path.join(repo,'artifacts/WB-08/r4-full-candidate-20261113/full16-20261116-01/tool-preparation/host-revision-03');
const safeFiles=new Set(['r4-full16/step02-observe.ps1','r16-control/read-active-worker.ps1','checked-entries/read-recognition.ps1','checked-entries/read-view.ps1','checked-entries/read-idle.ps1','checked-entries/capture-review.ps1','r4-full16-preview/read-preview-idle.ps1','r16-control/read-preview-ready.ps1']);
const read=name=>JSON.parse(fs.readFileSync(path.join(revision,name),'utf8'));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

test('revision03 adds exactly twelve explicit observation aliases per vetted file and exact receipt readbacks',()=>{
 const before=read('call-table-before.json'),after=read('call-table.json');
 assert.equal(before.calls.length,304);assert.equal(after.calls.length,496);
 assert.deepEqual(after.calls.slice(0,before.calls.length),before.calls);
 const additions=after.calls.slice(before.calls.length),observations=additions.filter(row=>row.mode==='ui'),fetches=additions.filter(row=>row.mode==='fetch');
 assert.equal(observations.length,96);assert.equal(fetches.length,96);
 assert.deepEqual(new Set(observations.map(row=>row.file)),safeFiles);
 for(const file of safeFiles){
  const original=before.calls.filter(row=>row.file===file&&row.mode==='ui');assert.equal(original.length,1,file);
  const rows=observations.filter(row=>row.file===file);assert.equal(rows.length,12,file);
  for(let index=1;index<=12;index++){
   const suffix='-observe-'+String(index).padStart(2,'0'),row=rows.find(candidate=>candidate.label===original[0].label+suffix);assert.ok(row,file+suffix);
   assert.equal(row.id,original[0].id+suffix);assert.deepEqual(row.extras,[]);
   assert.deepEqual(fetches.find(candidate=>candidate.id==='fetch-'+row.id),{id:'fetch-'+row.id,mode:'fetch',label:'bridge-'+row.label+'.json',extras:[]});
  }
 }
 assert.equal(new Set(after.calls.map(row=>row.id)).size,after.calls.length);
 assert.equal(new Set(after.calls.map(row=>row.mode+'/'+row.label)).size,after.calls.length);
 for(const row of before.calls.filter(candidate=>candidate.file&&!safeFiles.has(candidate.file)))assert.equal(after.calls.filter(candidate=>candidate.mode===row.mode&&candidate.file===row.file).length,before.calls.filter(candidate=>candidate.mode===row.mode&&candidate.file===row.file).length,row.file);
});

test('revision03 preserves all source inventory, source manifest and archive hashes while remaining host-only',()=>{
 const before=read('call-table-before.json'),after=read('call-table.json'),binding=read('binding.json'),report=read('revision-report.json');
 assert.deepEqual(after.inventory,before.inventory);assert.equal(after.inventory.length,350);assert.equal(after.sourceManifestSha256,before.sourceManifestSha256);
 assert.deepEqual(after.auditorDependencies,before.auditorDependencies);assert.deepEqual(after.readbacks,before.readbacks);
 assert.equal(binding.authorization,'HOST_ONLY');assert.equal(binding.callTableSha256,sha(fs.readFileSync(path.join(revision,'call-table.json'))));
 assert.equal(report.maxObservationsPerVettedEntry,12);assert.equal(report.businessReplays,0);assert.equal(report.vmActions,0);
 assert.equal(report.beforeTableSha256,sha(fs.readFileSync(path.join(revision,'call-table-before.json'))));
 const actual=preflightTable(path.join(repo,'.task-work/r16-preparation-hostfix02'));assert.equal(actual.tableSha256,binding.callTableSha256);assert.equal(actual.calls,496);assert.equal(actual.stagedCalls,246);assert.equal(actual.files,350);
});
