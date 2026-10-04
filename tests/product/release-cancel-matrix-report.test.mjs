import assert from 'node:assert/strict';
import test from 'node:test';
import { cancelMatrixOutcome } from '../../tools/acceptance/release-cancel-matrix-report.mjs';
import { contract, digest, id, oldId, current, good } from '../fixtures/WB-04/cancel-matrix-report.mjs';

test('cancel refuses bounded recovery IO omitted from both snapshots', () => {
  const report = good(); assert.equal(cancelMatrixOutcome(report).ok, true);
  delete report.sourceHashes['desktop/electron/workspace/recovery-io.ts'];
  delete report.sourceHashesAfter['desktop/electron/workspace/recovery-io.ts'];
  assert.equal(cancelMatrixOutcome(report).ok, false);
});
test('unresolved publication evidence must block a new intent before another Native job', () => {
  for (const mutate of [r => { delete r.rows[0].interruptionGate; },
    r => { r.rows[4].interruptionGate.after = 'b'.repeat(64); },
    r => { r.rows[6].interruptionGate.nativeJobsStarted = 1; },
    r => { r.firstPublicationRows[0].interruptionGate.code = 'SENSITIVE_RELEASE_PLAN_STALE'; }]) {
    const bad = good(); mutate(bad); assert.equal(cancelMatrixOutcome(bad).ok, false);
  }
});
test('cancellation refuses a region artifact source omitted from both snapshots', () => {
  const report = good(); assert.equal(cancelMatrixOutcome(report).ok, true);
  delete report.sourceHashes['desktop/electron/case/region-artifact-store.ts'];
  delete report.sourceHashesAfter['desktop/electron/case/region-artifact-store.ts'];
  assert.equal(cancelMatrixOutcome(report).ok, false);
});

test('real checkpoint readings distinguish unapplied, unclaimed and pointer-committed cancellation', () => {
  assert.equal(cancelMatrixOutcome(good()).ok, true);
  const cancelled = good(); cancelled.rows[0].response.error.code = 'CANCELLED';
  assert.equal(cancelMatrixOutcome(cancelled).ok, false);
  cancelled.rows[0].after.stagingCount = 0;
  assert.equal(cancelMatrixOutcome(cancelled).ok, true);
  for (let index = 3; index < 8; index++) {
    const bad = good(); bad.rows[index].response.error.code = 'CANCELLED';
    assert.equal(cancelMatrixOutcome(bad).ok, false, contract.checkpoints[index]);
  }
});
test('a missing native receipt, automatic recovery, lost version or skipped restart cannot pass', () => {
  for (const mutate of [
    (r) => { r.rows[0].job.events[1].treeReaped = false; },
    (r) => { r.rows[0].job.events[2].profileDeleted = false; },
    (r) => { r.rows[0].job.stages.push(contract.checkpoints[1]); },
    (r) => { r.rows[3].restart.status.unclaimed = []; },
    (r) => { r.rows[5].restart.status.current = null; },
    (r) => { r.rows[3].discard.after.versions = {}; },
    (r) => { r.rows[0].restart.after = 'b'.repeat(64); },
    (r) => { r.rows[0].discard.after.nativeJournalCount = 1; },
    (r) => { r.rows[0].discard.after.caseLeaseAbsent = false; },
    (r) => { r.rows[0].after.derivedPackageCount = 1; },
    (r) => { r.phases[1].timedOut = true; },
  ]) { const bad = good(); mutate(bad); assert.equal(cancelMatrixOutcome(bad).ok, false); }
});

test('empty baseline versions and a null current cannot prove preservation of an existing publication', () => {
  const report = good();
  report.rows[0].before.versions = {};
  report.rows[0].before.pointer.releaseId = null;
  assert.equal(cancelMatrixOutcome(report).ok, false);
});

test('real seed, its native recovery, current version, and every retained old digest are required', () => {
  assert.equal(cancelMatrixOutcome(good()).ok, true);
  for (const mutate of [
    r => { r.seed = null; }, r => { r.seed.pid++; },
    r => { r.seed.response.ok = false; }, r => { r.seed.statusAnswer.ok = false; },
    r => { r.seed.job.events.pop(); }, r => { r.seed.facts.versions = {}; },
    r => { r.rows[0].before.pointer.releaseId = null; },
    r => { delete r.rows[0].before.versions[oldId]; },
    r => { r.rows[7].after.versions[oldId] = 'b'.repeat(64); },
    r => { r.rows[0].restart.status.current = null; },
  ]) { const bad = good(); mutate(bad); assert.equal(cancelMatrixOutcome(bad).ok, false); }
});

test('first-publication committed candidates require distinct empty cases and a fresh post-discard restart', () => {
  assert.equal(cancelMatrixOutcome(good()).ok, true);
  for (const mutate of [
    r => { r.firstPublicationRows = []; },
    r => { r.firstPublicationRows[1].workspaceId = r.firstPublicationRows[0].workspaceId; },
    r => { r.firstPublicationRows[0].before.versions[oldId] = digest; },
    r => { r.firstPublicationRows[0].restart.status.current = current(id); },
    r => { r.firstPublicationRows[0].discardedRestart.status.current = current(id); },
    r => { r.firstPublicationRows[0].discardedRestart.pid = 200; },
    r => { r.firstPublicationRows[0].discardedRestart.facts.versions = {}; },
  ]) { const bad = good(); mutate(bad); assert.equal(cancelMatrixOutcome(bad).ok, false); }
});

test('duplicate or reordered checkpoint evidence cannot substitute for all eight checkpoints', () => {
  const duplicate = good(); duplicate.rows[1] = structuredClone(duplicate.rows[0]);
  assert.equal(cancelMatrixOutcome(duplicate).ok, false);
  const reordered = good(); [reordered.rows[0], reordered.rows[1]] = [reordered.rows[1], reordered.rows[0]];
  assert.equal(cancelMatrixOutcome(reordered).ok, false);
});

test('cleanup preserves applied history and never promotes an unswitched candidate',()=>{
  assert.equal(cancelMatrixOutcome(good()).ok,true);
  for(const mutate of [
    r=>{delete r.seed.facts.publishedRelations;},
    r=>{delete r.rows[5].discard.after.publishedRelations[id];},
    r=>{r.rows[6].discard.after.publishedRelations[r.rows[6].releaseId].previousReleaseId=null;},
    r=>{r.rows[5].discard.after.publishedRelations[id].manifestSha256='b'.repeat(64);},
    r=>{r.rows[5].discard.response.result.actions=['cleared-journal'];},
    r=>{r.rows[3].discard.after.publishedRelations[id]={manifestSha256:digest,previousReleaseId:oldId};},
    r=>{r.rows[0].discard.after.publishedRelations[oldId].manifestSha256='b'.repeat(64);},
    r=>{r.firstPublicationRows[0].discardedRestart.facts.publishedRelations[id]={manifestSha256:digest,previousReleaseId:null};},
  ]) {const bad=good();mutate(bad);assert.equal(cancelMatrixOutcome(bad).ok,false);}
});
test('serial child boundaries cannot reset published history or retained versions',()=>{
  for(const mutate of [
    r=>{for(const facts of [r.rows[0].before,r.rows[0].after,r.rows[0].restart.facts,
      r.rows[0].discard.before,r.rows[0].discard.after])facts.publishedRelations={};},
    r=>{for(const facts of [r.rows[6].before,r.rows[6].after,r.rows[6].restart.facts,
      r.rows[6].discard.before,r.rows[6].discard.after])delete facts.publishedRelations[id];},
    r=>{delete r.rows[4].before.versions[r.rows[3].releaseId];},
  ]) {const bad=good();mutate(bad);assert.equal(cancelMatrixOutcome(bad).ok,false);}
});
