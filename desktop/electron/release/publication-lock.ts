import { reviewReadinessSchema, type ReviewReadiness }
  from '../../shared/review-readiness-contract.ts';
import type { z } from 'zod';
import { reviewReadinessBlockerSchema }
  from '../../shared/review-readiness-contract.ts';

const SHA = /^[a-f0-9]{64}$/u;

export class PublicationLockError extends Error {
  readonly code = 'SENSITIVE_RELEASE_PLAN_STALE';
  readonly blockers: readonly z.infer<typeof reviewReadinessBlockerSchema>[];
  constructor(blockers: readonly z.infer<typeof reviewReadinessBlockerSchema>[] = []) {
    super('SENSITIVE_RELEASE_PLAN_STALE');
    this.blockers = blockers;
  }
}

export type PublicationCallbackResult<T> =
  { kind: 'returned'; value: T } | { kind: 'threw'; error: unknown };

export interface PublicationPointerFact {
  releaseId: string;
  manifestSha256: string;
}

export interface PublicationReceiptFact {
  current: PublicationPointerFact;
}

/** The callback's answer is an internal fact, not a Renderer response. A changed
 * session after callback entry makes it an investigation input for a separate
 * pointer read under the same releaseId, never a cancellation claim. */
export type PublicationLockOutcome<T> =
  { state: 'complete'; releaseId: string; value: T;
    observedPointer: PublicationPointerFact } |
  { state: 'indeterminate'; releaseId: string;
    callback: PublicationCallbackResult<T>; observationError?: unknown;
    observedPointer?: PublicationPointerFact | null; lockError?: unknown };

export interface PublicationLockDeps<Broker,
  Prepared extends { safeText: unknown; manifest: { renderDigest: string } }, Pages> {
  withLock: <T>(operation: (broker: Broker) => Promise<T>) => Promise<T>;
  beforeReadinessInLock?: (broker: Broker) => Promise<void>;
  verifyPreviewWitnessInLock?: (broker: Broker) => Promise<{
    expectedPreviewDigest: string }>;
  readinessInLock: (broker: Broker, expectedPreviewDigest: string) => Promise<unknown>;
  prepareInLock: (broker: Broker, readiness: ReviewReadiness) => Promise<Prepared>;
  /** Once a derived package exists, every exit path must remove it while the
   * same case lock and broker are still held. */
  cleanupPreparedInLock?: (broker: Broker, prepared: Prepared) => Promise<void>;
  bindPagesInLock: (broker: Broker, prepared: Prepared) => Promise<Pages>;
  beforePublishInLock: (broker: Broker, snapshot: {
    readiness: ReviewReadiness; safeText: Prepared['safeText'];
    safePages: Pages; renderDigest: string;caseHeadsDigest?:string }) => Promise<void>;
}

/** One trusted Main critical section. A caller cannot supply the just-computed
 * preview digest as proof of lawyer confirmation. Until a disk-backed verifier
 * is approved and wired, this gate refuses before any publisher callback. */
export async function runPublicationInLock<Broker,
  Prepared extends { safeText: unknown; manifest: { renderDigest: string } },
  Pages, Result>(deps: PublicationLockDeps<Broker, Prepared, Pages>,
  publish: (snapshot: { readiness: ReviewReadiness; safeText: Prepared['safeText'];
  safePages: Pages; renderDigest: string;caseHeadsDigest?:string }, broker: Broker) =>
    Promise<Result>): Promise<Result> {
  if (!deps.verifyPreviewWitnessInLock)
    throw new PublicationLockError(['PREVIEW_NOT_CONFIRMED']);
  return await deps.withLock(async (broker) => {
    await deps.beforeReadinessInLock?.(broker);
    const witness = await deps.verifyPreviewWitnessInLock!(broker);
    if (!witness || !SHA.test(witness.expectedPreviewDigest))
      throw new PublicationLockError(['PREVIEW_NOT_CONFIRMED']);
    let readiness: ReviewReadiness;
    try { readiness = reviewReadinessSchema.parse(
      await deps.readinessInLock(broker, witness.expectedPreviewDigest)); }
    catch { throw new PublicationLockError(); }
    if (readiness.previewDigest !== witness.expectedPreviewDigest)
      throw new PublicationLockError(['PREVIEW_STALE']);
    if (!readiness.ready || readiness.blockers.length)
      throw new PublicationLockError(readiness.blockers);
    const prepared = await deps.prepareInLock(broker, readiness);
    try {
      if (prepared.manifest.renderDigest !== readiness.renderDigest)
        throw new PublicationLockError(['IMAGE_STALE']);
      const safePages = await deps.bindPagesInLock(broker, prepared);
      // Package preparation can take minutes. A separate process may replace the
      // durable confirmation while we hold this case lock, so verify it again at
      // the last point before the publisher receives any external write access.
      const currentWitness = await deps.verifyPreviewWitnessInLock!(broker);
      if (!currentWitness || !SHA.test(currentWitness.expectedPreviewDigest) ||
          currentWitness.expectedPreviewDigest !== witness.expectedPreviewDigest)
        throw new PublicationLockError(['PREVIEW_STALE']);
      const snapshot:{readiness:ReviewReadiness;safeText:Prepared['safeText'];safePages:Pages;renderDigest:string;caseHeadsDigest?:string} = { readiness, safeText: prepared.safeText,
        safePages, renderDigest: prepared.manifest.renderDigest };
      await deps.beforePublishInLock(broker, snapshot);
      return await publish(snapshot, broker);
    } finally { await deps.cleanupPreparedInLock?.(broker, prepared); }
  });
}

/** A callback can have switched the release pointer before it throws or before
 * the user changes case. Preserve its exact result/error for the caller to
 * compare with an independent pointer read for the same releaseId. */
export async function runPublicationWithOutcome<Broker,
  Prepared extends { safeText: unknown; manifest: { renderDigest: string } },
  Pages, Result extends PublicationReceiptFact>(
  deps: PublicationLockDeps<Broker, Prepared, Pages>,
  publication: { releaseId: string; isSessionCurrent: () => boolean;
    observeCurrentPointerInLock: (broker: Broker) =>
      Promise<PublicationPointerFact | null> },
  publish: (snapshot: { readiness: ReviewReadiness; safeText: Prepared['safeText'];
    safePages: Pages; renderDigest: string;caseHeadsDigest?:string }) => Promise<Result>,
): Promise<PublicationLockOutcome<Result>> {
  const settled: { current: PublicationCallbackResult<Result> | null } = { current: null };
  try {
    return await runPublicationInLock(deps, async (snapshot, broker) => {
      let callback: PublicationCallbackResult<Result>;
      try { callback = { kind: 'returned', value: await publish(snapshot) }; }
      catch (error) { callback = { kind: 'threw', error }; }
      settled.current = callback;
      let observedPointer: PublicationPointerFact | null | undefined;
      let observationError: unknown;
      try { observedPointer = await publication.observeCurrentPointerInLock(broker); }
      catch (error) { observationError = error; }
      let sessionCurrent = false;
      try {
        sessionCurrent = publication.isSessionCurrent();
      } catch (error) { observationError ??= error; }
      const reported = callback.kind === 'returned' && callback.value &&
        typeof callback.value === 'object' ? callback.value.current : null;
      if (callback.kind === 'returned' && sessionCurrent &&
          observedPointer !== undefined && observedPointer !== null &&
          typeof observedPointer.releaseId === 'string' &&
          typeof observedPointer.manifestSha256 === 'string' &&
          reported !== null &&
          typeof reported.releaseId === 'string' &&
          typeof reported.manifestSha256 === 'string' &&
          observedPointer.releaseId === publication.releaseId &&
          observedPointer.releaseId === reported.releaseId &&
          SHA.test(observedPointer.manifestSha256) &&
          observedPointer.manifestSha256 === reported.manifestSha256)
        return { state: 'complete', releaseId: publication.releaseId,
          value: callback.value, observedPointer } as const;
      return { state: 'indeterminate', releaseId: publication.releaseId,
        callback, observedPointer, observationError } as const;
    });
  } catch (lockError) {
    if (!settled.current) throw lockError;
    return { state: 'indeterminate', releaseId: publication.releaseId,
      callback: settled.current, lockError };
  }
}
