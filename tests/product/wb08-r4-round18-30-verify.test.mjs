import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {join,win32} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {criteria,verifySettledScan,verifyWitness} from '../../artifacts/WB-08/r4-round18-20261123-30/checks.mjs';
import {priorWitnessIds} from '../../artifacts/WB-08/r4-round18-20261123-30/plan.mjs';
import {validateOfflineResult} from '../../artifacts/WB-08/r4-round18-20261123-30/local-tools/network.mjs';

const root=fileURLToPath(new URL('../../artifacts/WB-08/r4-round18-20261123-30/',import.meta.url));
const bytes=name=>readFileSync(join(root,name));
const read=name=>JSON.parse(bytes(name));
const sha=name=>createHash('sha256').update(bytes(name)).digest('hex');
const main=name=>read('state/main/'+name);
const net=name=>read('state/network/'+name);
const manifest=read('manifest.json');
const archive=read('execution-verification.json');
const {run,task,networkTask,businessSteps}=manifest;
const {manifestSha256,sequence,completed}=archive;
const report=id=>main('response-'+sequence[id]+'.json').report;

test('R4-30 used the approved manifest and one offline and main dispatch',()=>{
  assert.equal(manifestSha256,'a5f63b43b88eb1b94b7772b9a8e36db6ab8d2fd62db073805e0512f07e7654d3');
  assert.equal(sha('manifest.json'),manifestSha256);
  assert.deepEqual(read('authorization.json'),{run,manifestSha256,approvedFullR4:true,fullR4Allowed:true,
    ocrAllowed:true,maxOcr:1,maxDispatches:1,vmwareCable:{disconnected:true,source:'USER_CONFIRMED_THIS_TURN'}});
  assert.deepEqual(net('dispatch.claim.json'),{run,task:networkTask,manifestSha256});
  assert.deepEqual(main('dispatch.claim'),{run,task,manifestSha256});
  assert.deepEqual([archive.network.dispatches,archive.main.dispatches],[1,1]);
  for(const name of ['bridge-offline-ready.json','bridge-main-ready.json']){
    const bridge=read('state/'+name);
    assert.equal(bridge.state,'READY');
    assert.ok(Date.parse(bridge.expiresAt)>Date.parse(bridge.observedAt));
  }
  assert.equal(validateOfflineResult(net('network-result.json')).status,'R18_OFFLINE_CONTEXT_PASS');
});

test('checkpoint completion is an ordered prefix tied to actual driver responses',()=>{
  assert.deepEqual(completed,businessSteps.slice(0,completed.length).map(step=>step.id));
  let previous=0;
  for(const id of completed){
    const seq=sequence[id];
    assert.ok(seq>previous);
    const name='response-'+seq+'.json';
    assert.deepEqual(main('completed-'+id+'.json'),{run,id,seq,sha256:sha('state/main/'+name)});
    const response=main(name);
    assert.deepEqual([response.run,response.id,response.seq],[run,id,seq]);
    previous=seq;
  }
  assert.equal(archive.main.checkpointCount,completed.length);
  assert.equal(archive.main.firstIncomplete,businessSteps[completed.length]?.id??null);
  const counts=Object.values(archive.checkpointCounts);
  assert.equal(counts.reduce((sum,group)=>sum+group.completed,0),completed.length);
  assert.equal(counts.reduce((sum,group)=>sum+group.planned,0),108);
});

test('the publish alert stopped request 74 before any publication intent, acknowledgement or next request',()=>{
  assert.equal(archive.overall,'STOPPED');
  assert.deepEqual([archive.main.requests,archive.main.checkpointCount,archive.main.operatorRequests],[74,55,0]);
  assert.deepEqual([archive.main.fault.stage,archive.main.fault.phase,archive.main.fault.code],
    ['step06-publish','release-ready','R18_ENGINE_PRODUCT_ALERT']);
  assert.deepEqual(archive.main.fault.readbackDiagnostics,{
    engineMatches:1,engineEnabled:0,engineOffscreen:0,engineAlertCount:1,enginePlanBlocked:false,
    enginePlanReady:false,enginePlanControlEnabled:true,engineReviewerPresent:true,
  });
  assert.deepEqual(archive.faultReadback,{
    request:{run,id:'step06-publish',seq:74},responsePresent:false,ackPresent:false,intentPresent:false,
    quickIntentPresent:false,nextRequestPresent:false,
  });
  assert.equal(report('step06-plan').status,'INVOKED');
  assert.equal(main('final-readback.json').files.filter(row=>row.name==='step06-plan.intent.json').length,1);
});

test('the six historical confirmations stay scoped to R4-27 and live receipts cover only reached B06–B09 gates',()=>{
  assert.deepEqual(manifest.archive.run27.priorCoverage.operatorWitnesses.map(row=>row.id),priorWitnessIds);
  assert.equal(businessSteps.filter(step=>step.witness).length,13);
  assert.ok(priorWitnessIds.every(id=>!businessSteps.some(step=>step.id===id)));
  const requests=readdirSync(join(root,'state/main')).filter(name=>/^response-\d+\.json$/u.test(name))
    .map(main).filter(row=>row.report?.status==='AWAITING_EVIDENCE');
  assert.equal(requests.length,archive.main.operatorRequests);
  for(const {id,report:response} of requests){
    assert.ok(Object.hasOwn(criteria,id));
    assert.equal(response.workspaceId,archive.workspaceId);
    if(sequence[id])assert.deepEqual(verifyWitness(join(root,'state/operator'),id,archive.workspaceId),main(id+'.json'));
  }
});

test('six materials and the permitted two-page OCR result bind to the fresh case',()=>{
  const imported=main('step01-materials.json');
  assert.equal(imported.workspace.workspaceId,archive.workspaceId);
  assert.equal(imported.materials.length,6);
  assert.equal(archive.parse.completedResultsVerified,6);
  assert.deepEqual(verifySettledScan(main('step02-settled-originals.json'),imported,report('observe-parse'),manifest.scanFixture),
    main('step02-material06-ocr-audit.json'));
});

test('normal same-process exit and both task removals are proven by independent readbacks',()=>{
  const terminal=main('result.json');
  assert.ok(terminal.closes.length);
  for(const close of terminal.closes){
    assert.deepEqual([close.status,close.closeCalls,close.forceUsed,close.remaining,close.exitProof.exited],['CLOSED',1,false,[],true]);
    assert.equal(close.exitProof.source,'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE');
    assert.ok(Date.parse(close.exitProof.exitUtc)>=Date.parse(close.exitProof.startedUtc));
  }
  assert.deepEqual(main('administrative-readback.json').candidateProcesses,[]);
  for(const [branch,taskName,cleanup] of [['main',task,main('cleanup.json')],['network',networkTask,net('cleanup.json')]]){
    assert.deepEqual(cleanup,{task:taskName,remaining:false,forceUsed:false,xmlSha256:sha('state/'+branch+'/task.xml')});
  }
  assert.deepEqual(main('final-readback.json').tasks,[{task,remaining:false},{task:networkTask,remaining:false}]);
});

test('raw protection digests, startup recovery evidence and the protection verdict are cross-bound',()=>{
  const audit=main('protection-comparison.json');
  const terminal=main('result.json');
  for(const [name,pin] of Object.entries(audit.hashes))assert.equal(sha('state/main/'+name+'.json'),pin);
  assert.equal(audit.host,'MATCH');
  assert.deepEqual(audit.guest,terminal.protection);
  assert.equal(terminal.protectionUnchanged,sha('state/main/guest-before.json')===sha('state/main/guest-after.json'));
  const recovery=main('startup-workspace-recovery.json').startup;
  assert.deepEqual(archive.startupRecovery,recovery);
  if(audit.guest.status==='ATTRIBUTED_STARTUP_REGION_INPUT_CLEANUP'){
    assert.equal(audit.guest.removedDirectories,1);
    assert.equal(audit.guest.routeRecordsPassed,true);
    assert.equal(recovery.pid,terminal.closes[0].exitProof.pid);
    assert.deepEqual(recovery.routeRecords,[{phase:'route-records',outcome:'passed',code:null}]);
  }
  assert.deepEqual(main('guest-before.json').flatEvidenceFiles,net('network-result.json').flatEvidenceFiles);
  assert.deepEqual(main('guest-after.json').flatEvidenceFiles,net('network-result.json').flatEvidenceFiles);
});

test('the full guest snapshot difference is one old case region-input directory and three direct files',()=>{
  const {existingCases:before,...beforeOther}=main('guest-before.json');
  const {existingCases:after,...afterOther}=main('guest-after.json');
  assert.deepEqual(beforeOther,afterOther);
  assert.deepEqual(before.map(row=>row.root),after.map(row=>row.root));
  const remainingByPath=rows=>new Map(rows.map(row=>[row.path,row]));
  const differences=before.map((row,index)=>{
    const current=after[index];
    const removed=(oldRows,newRows)=>{
      const previous=remainingByPath(oldRows),next=remainingByPath(newRows);
      for(const [path,record] of next)assert.deepEqual(previous.get(path),record);
      return oldRows.filter(record=>!next.has(record.path)).map(record=>record.path);
    };
    return {root:row.root,directories:removed(row.directories,current.directories),files:removed(row.files,current.files)};
  }).filter(row=>row.directories.length||row.files.length);
  assert.equal(differences.length,1);
  const [change]=differences;
  assert.equal(change.directories.length,1);
  const [region]=change.directories;
  assert.match(win32.relative(change.root,region),/^02_解析中间产物\\[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\\region-input$/u);
  assert.ok(change.files.every(file=>win32.dirname(file)===region));
  assert.deepEqual(change.files.map(file=>win32.basename(file)).sort(),['index.json','page-0001-0001.png','page-0001-0002.png']);
  assert.equal(archive.protection.guest,'ATTRIBUTED_STARTUP_REGION_INPUT_CLEANUP');
});

test('the execution index binds every archived evidence file to its SHA-256',()=>{
  const files=['authorization.json',...readdirSync(join(root,'state'),{recursive:true})
    .map(name=>('state/'+name).replaceAll('\\','/')).filter(name=>statSync(join(root,name)).isFile())].sort();
  assert.deepEqual(Object.keys(archive.evidence).sort(),files);
  for(const name of files)assert.equal(archive.evidence[name],sha(name));
  for(const row of main('final-readback.json').files){
    const name='state/main/final-readback-files/'+row.name;
    assert.equal(bytes(name).length,row.bytes);
    assert.equal(sha(name),row.sha256);
  }
});
