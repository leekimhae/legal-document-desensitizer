import { randomUUID } from 'node:crypto';
import { correlationId } from '../../shared/ipc-contract.ts';
import { PUBLISH_MAX_ENTRIES, PUBLISH_MAX_FILE_BYTES, PUBLISH_STAGE_ENTRY_TOO_LARGE,
  PUBLISH_STAGE_TOO_MANY_ENTRIES } from '../../shared/atomic-release-contract.ts';
import { releasePlanViewSchema } from '../../shared/release-actions-contract.ts';
import { releaseErrorCodeSchema, releaseFailure, releaseRequestSchema,
  type ReleaseResponse } from '../../shared/release-contract.ts';
import { REVIEW_READINESS_BLOCKERS, reviewReadinessSchema }
  from '../../shared/review-readiness-contract.ts';
import type { CaseController } from '../case/case-controller.ts';

/** Source material plus the two root files written after it: report and index.
 * This is an early budget check over verified byte counts, not publication
 * authorization. The publisher must rewalk the candidate and verify every byte.
 */
export function candidateBudget(materialByteSizes: readonly number[], reportBytes: number,
  indexBytes: number): { ok: true } | { ok: false; code: typeof PUBLISH_STAGE_ENTRY_TOO_LARGE
    | typeof PUBLISH_STAGE_TOO_MANY_ENTRIES | 'SENSITIVE_RELEASE_PLAN_INVALID' } {
  if (!Array.isArray(materialByteSizes)
    || ![...materialByteSizes, reportBytes, indexBytes].every(
      (size) => Number.isSafeInteger(size) && size >= 0))
    return { ok: false, code: 'SENSITIVE_RELEASE_PLAN_INVALID' };
  if (materialByteSizes.some((size) => size > PUBLISH_MAX_FILE_BYTES)
    || reportBytes > PUBLISH_MAX_FILE_BYTES || indexBytes > PUBLISH_MAX_FILE_BYTES)
    return { ok: false, code: PUBLISH_STAGE_ENTRY_TOO_LARGE };
  if (materialByteSizes.length + 2 > PUBLISH_MAX_ENTRIES)
    return { ok: false, code: PUBLISH_STAGE_TOO_MANY_ENTRIES };
  return { ok: true };
}

/** The protocol has no durable preview-confirmation witness or approved
 * `expectedPreviewDigest` field yet. A recomputed digest is never evidence that
 * the lawyer viewed that preview, even if the other disk facts are current.
 */
export function blockedPlanFromReadiness(raw: unknown) {
  const reading = reviewReadinessSchema.parse(raw);
  const present = new Set([...reading.blockers, 'PREVIEW_NOT_CONFIRMED']);
  const blockers = REVIEW_READINESS_BLOCKERS.filter((name) => present.has(name));
  return releasePlanViewSchema.parse({ publishable: false, releaseId: null,
    planDigest: null, provenance: null, blockers });
}

/** A deliberately closed `release.plan` until preview confirmation and the
 * safe-text package pipeline have approved inputs. The case controller rereads
 * policy, decisions, OCR sources and safe-page manifest under its case lock.
 * No Renderer state, previous readiness response or recomputed preview digest
 * is accepted as confirmation.
 */
export function createReleasePlanController(caseController: Pick<CaseController, 'handle'>) {
  return {
    async plan(raw: unknown, alive: () => boolean): Promise<ReleaseResponse> {
      const parsed = releaseRequestSchema.safeParse(raw);
      if (!parsed.success || parsed.data.action !== 'release.plan')
        return releaseFailure(correlationId(raw), 'INVALID_REQUEST');
      const input = parsed.data;
      try {
        const reading = await caseController.handle({ protocolVersion: 1, requestId: randomUUID(),
          action: 'review.readiness', workspaceId: input.workspaceId,
          expectedPreviewDigest: null }, alive);
        if (!reading.ok) {
          const code = releaseErrorCodeSchema.safeParse(reading.error.code);
          return releaseFailure(input.requestId, code.success ? code.data : 'INTERNAL_ERROR');
        }
        const result = blockedPlanFromReadiness(reading.result);
        return { protocolVersion: 1, requestId: input.requestId, ok: true, result };
      } catch {
        return releaseFailure(input.requestId, 'INVALID_RESPONSE');
      }
    },
  };
}
