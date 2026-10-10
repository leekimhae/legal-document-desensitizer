// Memory fixtures only. No actual receipts, inventory, package verifier, ZIP or OS calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {assertLaunchPassed,assertFrozenSources,verifyIsolatedReceipt,tap,assertFinalReview} from './verify-closeout.mjs';
const receipt=()=>({exitCode:0,childExitCode:0,signal:null,failure:null,removed:true,managedCacheRemoved:true,
  startedAt:'2026-10-09T01:00:00.000Z',endedAt:'2026-10-09T01:01:00.000Z',
  tempRoot:join(process.cwd(),'memory-fixture-temp'),managedCacheRoot:join(process.cwd(),'memory-fixture-temp','memory-cache')});
const absentOptions={absentPath:async()=>true};
const transcript=overrides=>Object.entries({tests:2,pass:2,fail:0,cancelled:0,skipped:0,todo:0,...overrides})
  .map(([key,value])=>'# '+key+' '+value).join('\n')+'\n';
const expectedReview={candidateHead:'1'.repeat(40),inventorySha256:'2'.repeat(64),checkerSha256:'3'.repeat(64),
  completedAfter:'2026-10-09T01:01:00.000Z',reviewedSha256:{'memory/status.json':'4'.repeat(64)}};
const review=()=>({schemaVersion:1,task:'WB-06',kind:'final-independent-evidence-review',reviewer:'independent-memory-fixture',
  verdict:'no-blocking-findings',blockingFindings:[],candidateHead:expectedReview.candidateHead,
  inventorySha256:expectedReview.inventorySha256,checkerSha256:expectedReview.checkerSha256,
  completedAt:'2026-10-09T01:02:00.000Z',reviewedSha256:structuredClone(expectedReview.reviewedSha256),
  scope:['actual-package','cleanup','final-six-gates','named-prerequisites','old-raw-preservation','source-payload-zip']});

test('completed memory launch and isolated cleanup are accepted',async()=>{
  assertLaunchPassed({exitCode:0,signal:null,launchError:null},'launchError');await verifyIsolatedReceipt(receipt(),absentOptions);
});
test('nonzero launcher, child exit and termination signal are refused',async()=>{
  assert.throws(()=>assertLaunchPassed({exitCode:1,signal:null,launchError:null},'launchError'),assert.AssertionError);
  assert.throws(()=>assertLaunchPassed({exitCode:0,signal:'SIGTERM',launchError:null},'launchError'),assert.AssertionError);
  await assert.rejects(verifyIsolatedReceipt({...receipt(),childExitCode:1},absentOptions),assert.AssertionError);
});
test('launch error is refused despite exit zero',()=>{
  assert.throws(()=>assertLaunchPassed({exitCode:0,signal:null,error:'launch failed'},'error'),assert.AssertionError);
});
test('claimed cleanup cannot pass with remaining owned Temp or cache',async()=>{
  await assert.rejects(verifyIsolatedReceipt(receipt(),{absentPath:async()=>false}),/owned Temp remains/);
  const r=receipt();await assert.rejects(verifyIsolatedReceipt(r,{absentPath:async path=>path===r.tempRoot}),/managed cache remains/);
  await assert.rejects(verifyIsolatedReceipt({...r,removed:false},absentOptions),assert.AssertionError);
  await assert.rejects(verifyIsolatedReceipt({...r,managedCacheRemoved:false},absentOptions),assert.AssertionError);
});
test('backdated completion and unrelated cache roots are refused',async()=>{
  await assert.rejects(verifyIsolatedReceipt({...receipt(),endedAt:'2026-10-08T01:00:00.000Z'},absentOptions),/completion before start/);
  await assert.rejects(verifyIsolatedReceipt({...receipt(),managedCacheRoot:join(process.cwd(),'other-cache')},absentOptions),assert.AssertionError);
});
test('TAP totals are derived and cancellation, skip, failure, todo are refused',()=>{
  assert.equal(tap(transcript()).tests,2);
  for(const key of ['fail','cancelled','skipped','todo'])assert.throws(()=>tap(transcript({[key]:1})),assert.AssertionError,key);
  assert.throws(()=>tap(transcript({pass:1})),assert.AssertionError);
});
test('literal pnpm product and Demo counts need exactly two complete summaries',()=>{
  const counts=tap(transcript()+transcript({tests:3,pass:3}),2,false);assert.equal(counts.product.tests,2);assert.equal(counts.demo.tests,3);
  assert.throws(()=>tap(transcript(),2,false),/TAP summaries/);
  assert.throws(()=>tap(transcript()+transcript({cancelled:1}),2,false),assert.AssertionError);
  assert.throws(()=>tap(transcript()+transcript()+transcript(),2,false),/TAP summaries/);
});
test('current source hash, missing file and unregistered file mismatch are refused',()=>{
  const frozen={'memory/product.js':'a'.repeat(64)};assertFrozenSources({...frozen},frozen);
  for(const current of [{}, {...frozen,'memory/new.js':'b'.repeat(64)}, {'memory/product.js':'c'.repeat(64)}])
    assert.throws(()=>assertFrozenSources(current,frozen),/current source\/payload drift/);
});
test('exact completed independent review is accepted',()=>assertFinalReview(review(),expectedReview));
test('missing independent review, arbitrary boolean and review with blocking finding are refused',()=>{
  assert.throws(()=>assertFinalReview(undefined,expectedReview),/final independent review required/);
  assert.throws(()=>assertFinalReview({approved:true},expectedReview),assert.AssertionError);
  assert.throws(()=>assertFinalReview({...review(),blockingFindings:['unresolved issue']},expectedReview),assert.AssertionError);
});
test('review must cover exact artifact hashes, checker bytes and candidate source identity',()=>{
  for(const changed of [{reviewedSha256:{}},{checkerSha256:'f'.repeat(64)},{candidateHead:'f'.repeat(40)},{inventorySha256:'f'.repeat(64)}])
    assert.throws(()=>assertFinalReview({...review(),...changed},expectedReview),assert.AssertionError);
});
test('review before final gates and incomplete scope are refused',()=>{
  assert.throws(()=>assertFinalReview({...review(),completedAt:'2026-10-09T01:00:00.000Z'},expectedReview),/review must follow all six gates/);
  assert.throws(()=>assertFinalReview({...review(),scope:['cleanup']},expectedReview),assert.AssertionError);
});

const oldDir='artifacts/WB-06/package-prepare-7fea9ea2-30d2-492f-8e00-f6021819fb59';
const reuseInventory='0159a9adb37797f157b76e37960203fe20ee378b90f1e26cce2c6d910df46b55';
const reuseArchive='ace66b6d4fead79c49c06ef9ce5a7a5c761ec9d9e7f1cee2ead58a1c040e02f9';
function reusedFixture(){
  const sources=Object.fromEntries(Array.from({length:1319},(_,i)=>['memory/source-'+i+'.js','1'.repeat(64)]));
  const hashes={status:'fa95ee552545436518cf8803467919eb6e14b6b1bf66f6b247ce7565ebb24cb6',
    buildLog:'7c4afb1b63a01f7cfb4648cd2b9a31f758e714a79b97afa5f84ea25f0ae6258d',
    candidate:'d6c8e96b6a0cd2b696f71d5a749315328c0afa5d036cc943ca7d4c5de3f34864',
    sourcesBefore:'5af62917f37e2f295e58ad01ea844776ebee6a9368f12436657a4ec8a4429bd9',
    sourcesAfter:'5af62917f37e2f295e58ad01ea844776ebee6a9368f12436657a4ec8a4429bd9',
    previousManifest:'0b27e0c38cb567b886f0f3e1a7346d3700cf839690acca27e3489189fa8a05bb'};
  const previousRaw=Object.fromEntries(Array.from({length:13},(_,i)=>['memory/old-'+i+'.json',{copy:'previous-package/'+i+'.json',sha256:'2'.repeat(64),bytes:4,nonEmpty:true}]));
  const builtIdentity={profile:'full',archive:join(process.cwd(),'releases/portable/legal-redactor-portable-full-wb06-staging-7fea9ea2-30d2-492f-8e00-f6021819fb59.zip'),archiveBytes:2386286284,archiveSha256:reuseArchive,totals:{entries:30447,unpackedBytes:3847244561}};
  const oldZip={path:'releases/portable/old.zip',bytes:2386286172,sha256:'75731a69bfbb013b4873f9182f9de2eb36fc6fc285b09c939eaa9bab3ae22d5b'};
  const previousIdentity={runId:'b4ff6652-70aa-4b45-ab04-67ab8bf97c98',sourceBindings:303,payloadBindings:358,archive:{path:'releases/portable/legal-redactor-portable-full-wb05-candidate.zip',before:oldZip.sha256,after:oldZip.sha256}};
  const candidateHead='58ca399453f5becd866a4befd93d07540f40a269';
  const reuse={schemaVersion:1,sourceRunId:'7fea9ea2-30d2-492f-8e00-f6021819fb59',statusPath:oldDir+'/status.json',statusSha256:hashes.status,
    buildLogPath:oldDir+'/build-package.log',buildLogSha256:hashes.buildLog,buildStep:{name:'build-package',exitCode:0,signal:null,error:null},
    candidatePath:oldDir+'/candidate.json',candidateSha256:hashes.candidate,candidateHead,
    sourcesBeforePath:oldDir+'/sources-before.json',sourcesBeforeSha256:hashes.sourcesBefore,
    sourcesAfterPath:oldDir+'/sources-after.json',sourcesAfterSha256:hashes.sourcesAfter,
    sourceCount:1319,inventorySha256:reuseInventory,archive:{path:'releases/portable/legal-redactor-portable-full-wb05-candidate.zip',bytes:2386286284,sha256:reuseArchive},
    oldZip,builtIdentity,previousIdentity,previousManifestPath:oldDir+'/previous-package-manifest.json',previousManifestSha256:hashes.previousManifest,previousRaw};
  const facts={hashes,status:{task:'WB-06',runId:reuse.sourceRunId,status:'incomplete',head:candidateHead,sourceCount:1319,inventorySha256:reuseInventory,candidateSha256:hashes.candidate,
      steps:[{...reuse.buildStep,log:'build-package.log',logSha256:hashes.buildLog,startedAt:'2026-10-09T01:00:00Z',endedAt:'2026-10-09T01:01:00Z'}],
      oldZip:structuredClone(oldZip),builtIdentity:structuredClone(builtIdentity),previousIdentity:structuredClone(previousIdentity),previousRaw:structuredClone(previousRaw)},
    candidate:{schemaVersion:1,task:'WB-06',head:candidateHead,sourceCount:1319,inventorySha256:reuseInventory,sources:structuredClone(sources)},
    sourcesBefore:structuredClone(sources),sourcesAfter:structuredClone(sources),sourceInventorySha256:reuseInventory,
    previousManifest:{runId:previousIdentity.runId,entries:structuredClone(previousRaw)},buildLogIdentity:structuredClone(builtIdentity)};
  return {reuse,facts,sources};
}
test('reused archive accepts actual successful build evidence while old package status stays incomplete',async()=>{
  const {assertReusedBuildEvidence}=await import('./verify-closeout.mjs');const f=reusedFixture();assertReusedBuildEvidence(f.reuse,f.facts,f.sources);
});
test('reuse boolean and mismatched immutable build anchors cannot substitute for original build evidence',async()=>{
  const {assertReusedBuildEvidence}=await import('./verify-closeout.mjs');assert.equal(typeof assertReusedBuildEvidence,'function');const f=reusedFixture();assert.throws(()=>assertReusedBuildEvidence(true,f.facts,f.sources));
  for(const key of ['status','buildLog','candidate','sourcesBefore','sourcesAfter','previousManifest']){const row=reusedFixture();row.facts.hashes[key]='f'.repeat(64);assert.throws(()=>assertReusedBuildEvidence(row.reuse,row.facts,row.sources));}
});
test('a forged reused build success cannot hide a failed original build or rewritten old status',async()=>{
  const {assertReusedBuildEvidence}=await import('./verify-closeout.mjs');assert.equal(typeof assertReusedBuildEvidence,'function');
  for(const change of [f=>f.facts.status.steps[0].exitCode=1,f=>f.facts.status.steps[0].signal='SIGTERM',f=>f.facts.status.steps[0].error='spawn failed',f=>f.facts.status.status='checks-passed',f=>f.facts.buildLogIdentity.archiveSha256='f'.repeat(64)]){
    const f=reusedFixture();change(f);assert.throws(()=>assertReusedBuildEvidence(f.reuse,f.facts,f.sources));
  }
});
test('reuse rejects candidate source mutation, missing source, count drift and inventory drift',async()=>{
  const {assertReusedBuildEvidence}=await import('./verify-closeout.mjs');assert.equal(typeof assertReusedBuildEvidence,'function');
  for(const change of [f=>f.facts.candidate.sources['memory/source-0.js']='f'.repeat(64),f=>delete f.facts.sourcesAfter['memory/source-0.js'],f=>f.reuse.sourceCount=1318,f=>f.facts.sourceInventorySha256='f'.repeat(64),f=>f.reuse.candidateHead='f'.repeat(40)]){
    const f=reusedFixture();change(f);assert.throws(()=>assertReusedBuildEvidence(f.reuse,f.facts,f.sources));
  }
});
test('reuse requires the exact built ZIP, original old ZIP and all thirteen original raw rows',async()=>{
  const {assertReusedBuildEvidence}=await import('./verify-closeout.mjs');assert.equal(typeof assertReusedBuildEvidence,'function');
  for(const change of [f=>f.reuse.archive.bytes++,f=>f.reuse.archive.sha256='f'.repeat(64),f=>f.reuse.oldZip.sha256='f'.repeat(64),f=>delete f.reuse.previousRaw['memory/old-0.json'],f=>f.reuse.previousRaw['memory/old-0.json'].sha256='f'.repeat(64)]){
    const f=reusedFixture();change(f);assert.throws(()=>assertReusedBuildEvidence(f.reuse,f.facts,f.sources));
  }
});
test('resumed package has exactly actual-package and ten-contracts and finds them by name',async()=>{
  const {packageStepsByName}=await import('./verify-closeout.mjs');const rows=[{name:'actual-package'},{name:'ten-contracts'}];
  assert.equal(packageStepsByName(rows).actualPackage,rows[0]);assert.equal(packageStepsByName(rows).contracts,rows[1]);
  for(const invalid of [[],[...rows,{name:'build-package'}],[rows[0],rows[0]],[rows[1],rows[0]]])assert.throws(()=>packageStepsByName(invalid));
});
test('only the two exact paused metadata hashes can use the fixed historical Git blobs',async()=>{
  const {historicalReadPlan}=await import('./verify-closeout.mjs');assert.equal(typeof historicalReadPlan,'function');
  const docs={'docs/verification/WB-06-验收.md':'c749a2f2b4039f5affbbee1dae69e9f0a0eb36627549a1a1130c0d7b5202f0c3','docs/操作日志.md':'72c4869f320d80f291720cc654d45d05f49eb6e60cab13760503c43c5a92245e'};
  for(const [name,hash]of Object.entries(docs)){
    assert.deepEqual(historicalReadPlan(name,hash,true),{kind:'git-blob',commit:'54d6d2100edd8e2e8ba6bdefd2045b8157d46742',path:name});
    assert.deepEqual(historicalReadPlan(name,hash,false),{kind:'file',path:name});
    assert.throws(()=>historicalReadPlan(name,'f'.repeat(64),true));
  }
  assert.deepEqual(historicalReadPlan('artifacts/WB-06/raw.json','1'.repeat(64),true),{kind:'file',path:'artifacts/WB-06/raw.json'});
});
test('all seven genuine package checkpoints retain exact names, native cleanup and workspace snapshots',async()=>{
  const {assertPackageCheckpoints}=await import('./verify-closeout.mjs');assert.equal(typeof assertPackageCheckpoints,'function');
  const names=['source-and-history-locked','built-archive-reuse-verified','previous-thirteen-raw-preserved','full-runtime-path-budget-verified','actual-package-passed','ten-contracts-passed','current-package-verifier-passed'];
  const value={workspaceBefore:['memory'],startedAt:'2026-10-09T01:00:00Z',endedAt:'2026-10-09T01:02:00Z',checkpoints:names.map(name=>({name,native:[],workspace:['memory'],at:'2026-10-09T01:01:00Z'}))};
  assertPackageCheckpoints(value);
  for(const change of [f=>f.checkpoints.pop(),f=>f.checkpoints[0].name='invented',f=>f.checkpoints[1].native=[1],f=>f.checkpoints[2].workspace=[],f=>f.checkpoints[3].at='2026-10-09T02:00:00Z']){
    const row=structuredClone(value);change(row);assert.throws(()=>assertPackageCheckpoints(row));
  }
});
