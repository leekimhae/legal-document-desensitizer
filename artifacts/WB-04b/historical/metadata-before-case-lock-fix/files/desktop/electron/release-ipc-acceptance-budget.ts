/** WB-04a real-window deadlines, not product timeouts.
 * The reviewed-case diagnostic 25463c1e measured readiness at 161005 ms,
 * final-plan at 189893 ms, and pre-publication setup at 1006040 ms.
 * The dd92f890 window reached planner grant after 1025193 ms. The earlier
 * successful 8d4cb9ff window took another 67133 ms from grant to plan answer.
 * A publisher worker can run 600000 ms inside a 900000 ms ACL lease. */
export const measuredWindowMs = Object.freeze({
  reviewedReadiness: 161_005,
  finalPlan: 189_893,
  prePublication: 1_006_040,
  readyPlanGrantObserved: 1_025_193,
  readyPlanTailObserved: 67_133,
  publisherWorker: 600_000,
  publisherAclLease: 900_000,
});

export const caseWindowBudgetMs = Object.freeze({
  ordinary: 210_000,
  readiness: 300_000,
  finalPlan: 300_000,
});

export const releaseWindowBudgetMs = Object.freeze({
  planBlocked: 300_000,
  planReady: 1_300_000,
  publishStale: 300_000,
  publishReady: 1_900_000,
  rollback: 1_030_000,
  status: 300_000,
  accessGrant: 300_000,
  accessRead: 300_000,
  accessRevoke: 60_000,
});

export type ReleaseWindowBudgetKind = keyof typeof releaseWindowBudgetMs;
export function releaseBudgetKind(action: string,
  scenario: 'normal' | 'blocked' | 'stale' = 'normal'): ReleaseWindowBudgetKind {
  if (action === 'release.plan') return scenario === 'blocked' ? 'planBlocked' : 'planReady';
  if (action === 'release.publish') return scenario === 'stale' ? 'publishStale' : 'publishReady';
  if (action === 'release.rollback') return 'rollback';
  if (action === 'release.status') return 'status';
  if (action === 'access.grant') return 'accessGrant';
  if (action === 'access.read') return 'accessRead';
  if (action === 'access.revoke') return 'accessRevoke';
  throw new Error(`No WB-04a window budget for ${action}`);
}

const phaseMargin = 300_000;
export const releasePhaseBudgetMs = Object.freeze({
  publish: measuredWindowMs.prePublication + phaseMargin
    + releaseWindowBudgetMs.planBlocked + releaseWindowBudgetMs.planReady
    + releaseWindowBudgetMs.publishStale + releaseWindowBudgetMs.publishReady
    + releaseWindowBudgetMs.status,
  restart: phaseMargin + 2 * releaseWindowBudgetMs.status
    + caseWindowBudgetMs.readiness + releaseWindowBudgetMs.planReady
    + releaseWindowBudgetMs.publishReady + releaseWindowBudgetMs.rollback
    + 4 * releaseWindowBudgetMs.accessGrant
    + 8 * releaseWindowBudgetMs.accessRead + releaseWindowBudgetMs.accessRevoke,
  missingWitness: phaseMargin + releaseWindowBudgetMs.planBlocked,
  prepare: measuredWindowMs.prePublication + caseWindowBudgetMs.readiness + phaseMargin,
  diagnoseReviewed: phaseMargin + releaseWindowBudgetMs.planBlocked,
});
