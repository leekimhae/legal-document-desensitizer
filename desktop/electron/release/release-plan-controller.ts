import { createHash, randomUUID } from 'node:crypto';
import { correlationId } from '../../shared/ipc-contract.ts';
import { PUBLISH_MAX_ENTRIES, PUBLISH_MAX_FILE_BYTES, PUBLISH_STAGE_ENTRY_TOO_LARGE,
  PUBLISH_STAGE_TOO_MANY_ENTRIES } from '../../shared/atomic-release-contract.ts';
import { releasePlanViewSchema } from '../../shared/release-actions-contract.ts';
import { releaseErrorCodeSchema, releaseFailure, releaseRequestSchema,
  type ReleaseErrorCode, type ReleaseResponse } from '../../shared/release-contract.ts';
import { REVIEW_READINESS_BLOCKERS, reviewReadinessSchema,
  type ReviewReadiness } from '../../shared/review-readiness-contract.ts';
import { publishPlanReceiptSchema } from '../../shared/sidecar-contract.ts';
import type { CaseController } from '../case/case-controller.ts';
import { PublicationLockError } from './publication-lock.ts';
import type { BoundSafePage } from './safe-page-package.ts';
import type { SafeTextPackageReference } from './safe-text-package.ts';
import {withPublicationSnapshot,publicationDependencySchema,type PublicationDependency,type ReleaseWorkspaceStore} from './publication-context.ts';

export interface ReleasePlanJobInput {
  workspaceId: string;
  releaseId: string;
  safeText: SafeTextPackageReference;
  safePages: BoundSafePage[];
  publicationBinding?:{workspaceId:string;epochId:string};
}

export interface ReleasePlanControllerDeps {
  store?:ReleaseWorkspaceStore;
  caseController: Pick<CaseController, 'handle' | 'withReleasePlanSnapshot'>;
  planJob: (input: ReleasePlanJobInput, signal: AbortSignal) => Promise<unknown>;
}

export interface ReleasePlanCredential {
  workspaceId: string;
  releaseId: string;
  planDigest: string;
}

export interface ReleasePlanRecalculation {
  readiness: ReviewReadiness;
  provenance: { sourcePlanDigest: string; indexDigest: string; reportDigest: string };
  publication?:PublicationDependency|null;
  caseHeadsDigest?:string;
}

export class ReleasePlanCredentialError extends Error {
  readonly code = 'SENSITIVE_RELEASE_PLAN_STALE';
  constructor() { super('SENSITIVE_RELEASE_PLAN_STALE'); }
}

export class ReleasePlanReceiptError extends Error {
  readonly code: ReleaseErrorCode;
  constructor(code: ReleaseErrorCode) { super(code); this.code = code; }
}

/** Source material plus report and index. The case snapshot verifies actual
 * native objects; this is an early budget check, not publication authority. */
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

/** Both plan and publish preflight use the same binding of the engine's
 * read-only plan to the current safe package and page identities. */
export function verifiedReleasePlanReceipt(input: {
  releaseId: string; safeText: SafeTextPackageReference;
  safePages: BoundSafePage[];
}, raw: unknown) {
  const receipt = publishPlanReceiptSchema.safeParse(raw);
  if (!receipt.success) throw new ReleasePlanReceiptError('INVALID_RESPONSE');
  const files = input.safeText.files;
  if (!files.length || files.at(-1)?.name !== 'safety-report.json')
    throw new ReleasePlanReceiptError('SENSITIVE_RELEASE_PLAN_INVALID');
  const materialByteSizes = [...files.slice(0, -1).map((file) => file.bytes),
    ...input.safePages.map((page) => page.bytes)];
  if (receipt.data.releaseId !== input.releaseId ||
      receipt.data.reportDigest !== input.safeText.reportDigest ||
      receipt.data.reportBytes !== files.at(-1)!.bytes ||
      receipt.data.materialByteSizes.length !== materialByteSizes.length ||
      receipt.data.materialByteSizes.some((size, index) => size !== materialByteSizes[index]))
    throw new ReleasePlanReceiptError('SENSITIVE_RELEASE_PLAN_STALE');
  const budget = candidateBudget(receipt.data.materialByteSizes,
    receipt.data.reportBytes, receipt.data.indexBytes);
  if (!budget.ok) throw new ReleasePlanReceiptError(budget.code);
  return { sourcePlanDigest: receipt.data.sourcePlanDigest,
    indexDigest: receipt.data.indexDigest, reportDigest: receipt.data.reportDigest };
}

function blockedPlan(blockers: readonly string[]) {
  const present = new Set(blockers);
  const ordered = REVIEW_READINESS_BLOCKERS.filter((name) => present.has(name));
  return releasePlanViewSchema.parse({ publishable: false, releaseId: null,
    planDigest: null, provenance: null, blockers: ordered });
}

/** A current digest alone is not proof of lawyer confirmation. This helper is
 * only for the no-witness blocked path; it never issues a release ID. */
export function blockedPlanFromReadiness(raw: unknown) {
  const reading = reviewReadinessSchema.parse(raw);
  return blockedPlan([...reading.blockers, 'PREVIEW_NOT_CONFIRMED']);
}

/** Publish recomputes this exact tuple under the case lock before consuming it.
 * Fixed array order avoids a second, implicit JSON object-canonicalizer. */
export function deriveReleasePlanDigest(input: {
  workspaceId: string; releaseId: string; readiness: ReviewReadiness;
  provenance: { sourcePlanDigest: string; indexDigest: string; reportDigest: string };
  publication?:PublicationDependency|null;
  caseHeadsDigest?:string;
}): string {
  const { workspaceId, releaseId, readiness, provenance } = input;
  const publication=input.publication?publicationDependencySchema.parse(input.publication):null;
  if(publication&&publication.workspaceId!==workspaceId)throw new ReleasePlanCredentialError();
  if(publication&&!/^[a-f0-9]{64}$/u.test(input.caseHeadsDigest??''))throw new ReleasePlanCredentialError();
  return createHash('sha256').update(JSON.stringify([
    publication?'release-plan-v2':'release-plan-v1', workspaceId, releaseId, readiness.contextDigest,
    readiness.previewDigest, readiness.renderDigest,
    provenance.sourcePlanDigest, provenance.indexDigest, provenance.reportDigest,
    ...(publication?[publication.epochId,publication.headDigest,input.caseHeadsDigest]:[]),
  ]), 'utf8').digest('hex');
}

function codeOf(error: unknown, fallback: ReleaseErrorCode): ReleaseErrorCode {
  const raw = error && typeof error === 'object' && 'code' in error
    ? (error as { code: unknown }).code : null;
  const parsed = releaseErrorCodeSchema.safeParse(raw);
  return parsed.success ? parsed.data : fallback;
}

/** One case-lock callback owns the durable witness, current readiness,
 * safe-text package and safe-page identities. Renderer supplies no provenance. */
export function createReleasePlanController(deps: ReleasePlanControllerDeps) {
  const issued = new Map<string, ReleasePlanCredential & {
    provenance: ReleasePlanRecalculation['provenance']; finalContextDigest: string;publication:PublicationDependency|null }>();
  return {
    /** Navigation ends the page generation that received these IDs. */
    invalidateAll(): void { issued.clear(); },
    /** This lookup supplies the case-lock entry's expected final-region context.
     * It is not publication authorization: the lock callback still rederives
     * all facts and consumes the credential before any external writer starts. */
    peekFinalContextDigest(input: ReleasePlanCredential): string {
      const saved = issued.get(input.releaseId);
      if (!saved || saved.workspaceId !== input.workspaceId ||
          saved.planDigest !== input.planDigest)
        throw new ReleasePlanCredentialError();
      return saved.finalContextDigest;
    },
    /** Call only inside the same case lock that recomputed readiness and all
     * three engine plans. Deletion precedes comparison so a failed attempt
     * cannot later revive an old credential when source facts revert. */
    consumeInLock(input: ReleasePlanCredential,
      recomputed: ReleasePlanRecalculation): void {
      const saved = issued.get(input.releaseId);
      if (!saved || saved.workspaceId !== input.workspaceId)
        throw new ReleasePlanCredentialError();
      issued.delete(input.releaseId);
      const fresh = deriveReleasePlanDigest({ workspaceId: input.workspaceId,
        releaseId: input.releaseId, readiness: recomputed.readiness,
        provenance: recomputed.provenance,publication:recomputed.publication,caseHeadsDigest:recomputed.caseHeadsDigest });
      if (saved.planDigest !== input.planDigest || fresh !== input.planDigest ||
          saved.provenance.sourcePlanDigest !== recomputed.provenance.sourcePlanDigest ||
          saved.provenance.indexDigest !== recomputed.provenance.indexDigest ||
          saved.provenance.reportDigest !== recomputed.provenance.reportDigest)
        throw new ReleasePlanCredentialError();
    },
    async plan(raw: unknown, alive: () => boolean,
      outerSignal?: AbortSignal): Promise<ReleaseResponse> {
      const parsed = releaseRequestSchema.safeParse(raw);
      if (!parsed.success || parsed.data.action !== 'release.plan')
        return releaseFailure(correlationId(raw), 'INVALID_REQUEST');
      const input = parsed.data;
      if (!alive()) return releaseFailure(input.requestId, 'FORBIDDEN');
      const releaseId = randomUUID();
      let finalContextDigest: string | null = null;
      let publication:PublicationDependency|null=null;
      try {
        const outcome = await deps.caseController.withReleasePlanSnapshot(
          { workspaceId: input.workspaceId, releaseId }, async (snapshot, caseSignal) => {
            const signal = outerSignal
              ? AbortSignal.any([caseSignal, outerSignal]) : caseSignal;
            const readiness = reviewReadinessSchema.parse(snapshot.readiness);
            if (input.expectedPreviewDigest !== readiness.previewDigest)
              return { kind: 'refused' as const, code: 'SENSITIVE_RELEASE_PLAN_STALE' as const };
            if (!readiness.ready || readiness.blockers.length)
              return { kind: 'view' as const, value: blockedPlan(readiness.blockers) };
            if (snapshot.renderDigest !== readiness.renderDigest ||
                snapshot.safeText.releaseId !== releaseId ||
                snapshot.safeText.contextDigest !== snapshot.finalContextDigest)
              throw new PublicationLockError(['IMAGE_STALE']);
            const files = snapshot.safeText.files;
            if (!files.length || files.at(-1)?.name !== 'safety-report.json')
              return { kind: 'refused' as const, code: 'SENSITIVE_RELEASE_PLAN_INVALID' as const };
            const materialByteSizes = [...files.slice(0, -1).map((file) => file.bytes),
              ...snapshot.safePages.map((page) => page.bytes)];
            const earlyBudget = candidateBudget(materialByteSizes, files.at(-1)!.bytes, 0);
            if (!earlyBudget.ok) return { kind: 'refused' as const, code: earlyBudget.code };
            if (signal.aborted || !alive())
              return { kind: 'refused' as const, code: 'CANCELLED' as const };
            return await withPublicationSnapshot(deps.store,input.workspaceId,async publicationScope=>{
            publication=publicationScope?.dependency??null;
            const rawPlan = await deps.planJob({ workspaceId: input.workspaceId, releaseId,
              safeText: snapshot.safeText, safePages: snapshot.safePages,
              ...(publication?{publicationBinding:{workspaceId:publication.workspaceId,epochId:publication.epochId}}:{}) }, signal);
            let provenance: ReturnType<typeof verifiedReleasePlanReceipt>;
            try { provenance = verifiedReleasePlanReceipt({ releaseId,
              safeText: snapshot.safeText, safePages: snapshot.safePages }, rawPlan); }
            catch (error) {
              if (error instanceof ReleasePlanReceiptError)
                return { kind: 'refused' as const, code: error.code };
              throw error;
            }
            if (signal.aborted || !alive())
              return { kind: 'refused' as const, code: 'CANCELLED' as const };
            finalContextDigest = snapshot.finalContextDigest;
            return { kind: 'view' as const, value: releasePlanViewSchema.parse({
              publishable: true, releaseId, materialFiles: [...files.slice(0, -1).map(file => file.name),
                ...snapshot.safePages.map(page => `assets/${page.sha256}.png`)],
              planDigest: deriveReleasePlanDigest({ workspaceId: input.workspaceId,
                releaseId, readiness, provenance,publication,caseHeadsDigest:snapshot.caseHeadsDigest }), provenance, blockers: [] }) };
            });
          });
        if (!alive()) return releaseFailure(input.requestId, 'FORBIDDEN');
        if (outerSignal?.aborted) return releaseFailure(input.requestId, 'CANCELLED');
        if (outcome.kind === 'refused')
          return releaseFailure(input.requestId, outcome.code);
        if (outcome.value.publishable) {
          if (finalContextDigest === null)
            return releaseFailure(input.requestId, 'INVALID_RESPONSE');
          if (issued.size >= 4096 || issued.has(releaseId))
            return releaseFailure(input.requestId, 'RESOURCE_LIMIT');
          issued.set(releaseId, { workspaceId: input.workspaceId, releaseId,
            planDigest: outcome.value.planDigest!, provenance: outcome.value.provenance!,
            finalContextDigest,publication });
        }
        return { protocolVersion: 1, requestId: input.requestId, ok: true,
          result: outcome.value };
      } catch (error) {
        const code = codeOf(error, 'INTERNAL_ERROR');
        // A cancelled request cannot establish that its isolation was reclaimed.
        if (code === 'ISOLATION_REQUIRED' || code === 'PATH_RECOVERY')
          return releaseFailure(input.requestId, code);
        if (!alive()) return releaseFailure(input.requestId, 'FORBIDDEN');
        if (outerSignal?.aborted) return releaseFailure(input.requestId, 'CANCELLED');
        if (error instanceof PublicationLockError && error.blockers.length) {
          // A second read only gives additional repair guidance for an already
          // blocked plan. It never supplies confirmation or a positive plan.
          const reading = await deps.caseController.handle({ protocolVersion: 1,
            requestId: randomUUID(), action: 'review.readiness',
            workspaceId: input.workspaceId, expectedPreviewDigest: null }, alive);
          if (!reading.ok) return releaseFailure(input.requestId,
            codeOf(reading.error, 'INTERNAL_ERROR'));
          const current = reviewReadinessSchema.safeParse(reading.result);
          if (!current.success) return releaseFailure(input.requestId, 'INVALID_RESPONSE');
          const blockers = new Set<string>(current.data.blockers);
          if (!error.blockers.includes('PREVIEW_NOT_CONFIRMED'))
            blockers.delete('PREVIEW_NOT_CONFIRMED');
          for (const blocker of error.blockers) blockers.add(blocker);
          return { protocolVersion: 1, requestId: input.requestId, ok: true,
            result: blockedPlan([...blockers]) };
        }
        return releaseFailure(input.requestId, code);
      }
    },
  };
}
