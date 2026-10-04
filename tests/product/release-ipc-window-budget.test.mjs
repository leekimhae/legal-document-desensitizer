import assert from 'node:assert/strict';
import test from 'node:test';
import { caseWindowBudgetMs, measuredWindowMs, releaseBudgetKind,
  releasePhaseBudgetMs, releaseWindowBudgetMs }
  from '../../desktop/electron/release-ipc-acceptance-budget.ts';

test('reviewed-case and publication deadlines exceed measured work and ACL boundary', () => {
  assert.equal(measuredWindowMs.reviewedReadiness, 161_005);
  assert.equal(measuredWindowMs.finalPlan, 189_893);
  assert.ok(caseWindowBudgetMs.readiness >= measuredWindowMs.reviewedReadiness + 60_000);
  assert.ok(caseWindowBudgetMs.finalPlan >= measuredWindowMs.finalPlan + 60_000);
  assert.ok(releaseWindowBudgetMs.planBlocked >= measuredWindowMs.reviewedReadiness + 60_000);
  assert.ok(releaseWindowBudgetMs.planReady > measuredWindowMs.publisherAclLease);
  assert.ok(releaseWindowBudgetMs.planReady > measuredWindowMs.publisherWorker);
  // In dd92f890 the planner grant arrived 1,025,193 ms after the request.
  // The earlier successful window needed another 67,133 ms after that grant.
  // Keep a measured tail and a small scheduling margin in the UI deadline.
  assert.equal(measuredWindowMs.readyPlanGrantObserved, 1_025_193);
  assert.equal(measuredWindowMs.readyPlanTailObserved, 67_133);
  assert.ok(releaseWindowBudgetMs.planReady >=
    measuredWindowMs.readyPlanGrantObserved + measuredWindowMs.readyPlanTailObserved + 120_000);
  assert.ok(releaseWindowBudgetMs.publishReady > 2 * measuredWindowMs.publisherAclLease);
});

test('every exercised release action gets its explicit scenario deadline', () => {
  assert.equal(releaseBudgetKind('release.plan', 'blocked'), 'planBlocked');
  assert.equal(releaseBudgetKind('release.plan'), 'planReady');
  assert.equal(releaseBudgetKind('release.publish', 'stale'), 'publishStale');
  assert.equal(releaseBudgetKind('release.publish'), 'publishReady');
  for (const [action, kind] of [['release.status', 'status'],
    ['access.grant', 'accessGrant'], ['access.read', 'accessRead'],
    ['access.revoke', 'accessRevoke']])
    assert.equal(releaseBudgetKind(action), kind);
  assert.equal(releaseBudgetKind('release.rollback'), 'rollback');
});

test('parent deadlines cover the measured preparation plus exercised action budgets', () => {
  const p = releaseWindowBudgetMs;
  assert.ok(releasePhaseBudgetMs.publish > measuredWindowMs.prePublication
    + p.planBlocked + p.planReady + p.publishStale + p.publishReady + p.status);
  assert.ok(releasePhaseBudgetMs.restart > p.status + caseWindowBudgetMs.readiness
    + p.planReady + 2 * p.accessGrant + 6 * p.accessRead + p.accessRevoke);
  assert.ok(releasePhaseBudgetMs.restart > 2 * p.status + caseWindowBudgetMs.readiness
    + p.planReady + p.publishReady + p.rollback + 4 * p.accessGrant + 8 * p.accessRead + p.accessRevoke);
  assert.ok(releasePhaseBudgetMs.prepare > measuredWindowMs.prePublication
    + caseWindowBudgetMs.readiness);
  assert.ok(releasePhaseBudgetMs.missingWitness > p.planBlocked);
  assert.ok(releasePhaseBudgetMs.diagnoseReviewed > p.planBlocked);
});
