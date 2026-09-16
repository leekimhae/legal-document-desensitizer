import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import test from 'node:test';

test('MinerU Python gates, private framing and fixed error regressions',()=>{
  for(const file of ['test_mineru_adapter.py','test_mineru_worker.py']){
    const result=spawnSync(resolve('.runtime/mineru-3.4.5-cpu/python/python.exe'),['-I','-B',resolve('python-core/tests',file)],
      {windowsHide:true,encoding:'utf8',timeout:30000});
    assert.equal(result.status,0,`${file}\n${result.stdout}\n${result.stderr}`);assert.match(result.stderr,/\bOK\b/);
  }
});
test('T04.2 real confined model initialization, cancellation and cleanup evidence is current',()=>{
  const evidence=JSON.parse(readFileSync('artifacts/T04.2/mineru-service.json','utf8'));
  assert.equal(evidence.status,'passed');assert.equal(evidence.productionReady,false);assert.equal(evidence.syntheticOnly,true);
  assert.equal(evidence.temporaryRemoved,true);
  assert.deepEqual(evidence.limits,{processMemoryGiB:12,jobMemoryGiB:14,processes:2,cpuPercent:50});
  for(const mode of ['ready','cancel','timeout']){
    const job=evidence.jobs[mode];assert.equal(job.passed,true);assert.equal(job.journalAbsent,true);assert.equal(job.recoveryIdempotent,true);
    assert.deepEqual(job.cleanup,{workerExited:true,profileMappingAbsent:true,runtimeReadableAfterCleanup:true});
    assert.ok(job.events.some(e=>e.event==='exited'&&e.treeReaped));
    assert.ok(job.events.some(e=>e.event==='cleaned'&&e.runtimeAclRemoved&&e.profileDeleted));
  }
  assert.deepEqual(evidence.jobs.ready.progress.map(e=>e.stage),['starting','checking','loading-model','ready']);
  assert.ok(evidence.jobs.ready.events.some(e=>e.type==='result'&&e.result.engine==='mineru'&&e.result.productionReady===false));
  const sha=data=>createHash('sha256').update(data).digest('hex');
  assert.equal(evidence.lockSha256,sha(readFileSync('references/mineru/runtime-lock.json')));
  for(const [file,expected] of Object.entries(evidence.sourceSha256))assert.equal(sha(readFileSync(file,'utf8').replace(/\r\n/g,'\n')),expected,file);
});
test('MinerU native fixture proves process-tree, network and filesystem boundaries',()=>{
  const evidence=JSON.parse(readFileSync('artifacts/T04.2/native-tree.json','utf8'));
  assert.equal(evidence.status,'passed');assert.equal(evidence.syntheticOnly,true);
  assert.deepEqual(evidence.rows.map(r=>r.mode),['terminate','parent-eof','host-kill','bad-header','bad-type']);
  for(const row of evidence.rows){
    assert.equal(row.passed,true);assert.equal(row.parentAndChildDead,true);assert.equal(row.profileAbsent,true);assert.equal(row.journalAbsent,true);
    assert.deepEqual(row.jobLimits,{processMemoryGiB:12,jobMemoryGiB:14,processes:2,cpuPercent:50});
    assert.equal(row.pids.length,2);assert.notEqual(row.pids[0],row.pids[1]);
    assert.deepEqual(row.boundary,{metadataDenied:true,listingDenied:true,ungrantedReadDenied:true,runtimeWriteDenied:true,networkDenied:true});
    assert.equal(row.recoveredJobs,['parent-eof','host-kill'].includes(row.mode)?1:0);
  }
  for(const [file,expected] of Object.entries(evidence.sourceSha256))assert.equal(createHash('sha256').update(readFileSync(file,'utf8').replace(/\r\n/g,'\n')).digest('hex'),expected,file);
});
