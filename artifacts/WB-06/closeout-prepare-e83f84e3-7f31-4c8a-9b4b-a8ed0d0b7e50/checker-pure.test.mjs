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
