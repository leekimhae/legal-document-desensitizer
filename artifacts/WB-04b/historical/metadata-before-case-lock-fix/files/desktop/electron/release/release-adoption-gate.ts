import { createHash } from 'node:crypto';
import { releaseManifestSchema, PUBLISH_MAX_FILE_BYTES }
  from '../../shared/atomic-release-contract.ts';

type AdoptionCode = 'SENSITIVE_PUBLISH_NO_VERSION' |
  'SENSITIVE_PUBLISH_CANDIDATE_DRIFT' |
  'SENSITIVE_RELEASE_PLAN_STALE' | 'SENSITIVE_PUBLISH_POINTER_DRIFT';

export class ReleaseAdoptionError extends Error {
  readonly code: AdoptionCode;
  constructor(code: AdoptionCode) { super(code); this.code = code; }
}

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const digest = /^[a-f0-9]{64}$/u;

/** The lock-scoped Main preflight checks the selected manifest and safety report
 * against a freshly recomputed plan. The worker independently verifies every
 * file in the candidate before it can switch the pointer. */
export function verifyAdoptionCandidate(input: {
  releaseId: string;
  unclaimed: readonly string[];
  manifestBytes: Uint8Array;
  reportBytes: Uint8Array;
  freshPlan: { sourcePlanDigest: string; indexDigest: string; reportDigest: string;
    candidateContentDigest: string };
}): { releaseId: string; manifestSha256: string } {
  if (!input.unclaimed.includes(input.releaseId))
    throw new ReleaseAdoptionError('SENSITIVE_PUBLISH_NO_VERSION');
  if (input.manifestBytes.length > PUBLISH_MAX_FILE_BYTES ||
      input.reportBytes.length > PUBLISH_MAX_FILE_BYTES)
    throw new ReleaseAdoptionError('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
  let raw: unknown;
  try { raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(input.manifestBytes)); }
  catch { throw new ReleaseAdoptionError('SENSITIVE_PUBLISH_CANDIDATE_DRIFT'); }
  const parsed = releaseManifestSchema.safeParse(raw);
  if (!parsed.success || parsed.data.releaseId !== input.releaseId)
    throw new ReleaseAdoptionError('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
  const manifest = parsed.data;
  if (Object.values(manifest.provenance).some((value) => value === null || !digest.test(value)))
    throw new ReleaseAdoptionError('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
  const canonicalEntries = manifest.entries.map((entry) => ({
    byteSize: entry.byteSize, digest: entry.digest, path: entry.path,
  }));
  if (manifest.contentDigest !== sha(Buffer.from(JSON.stringify(canonicalEntries))))
    throw new ReleaseAdoptionError('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
  const reportEntry = manifest.entries.find((entry) => entry.path === 'safety-report.json');
  if (!reportEntry || reportEntry.byteSize !== input.reportBytes.length ||
      reportEntry.digest !== sha(input.reportBytes))
    throw new ReleaseAdoptionError('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
  if (manifest.provenance.sourcePlanDigest !== input.freshPlan.sourcePlanDigest ||
      manifest.provenance.indexDigest !== input.freshPlan.indexDigest ||
      manifest.provenance.reportDigest !== input.freshPlan.reportDigest)
    throw new ReleaseAdoptionError('SENSITIVE_RELEASE_PLAN_STALE');
  if (!digest.test(input.freshPlan.candidateContentDigest) ||
      manifest.contentDigest !== input.freshPlan.candidateContentDigest)
    throw new ReleaseAdoptionError('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
  return { releaseId: input.releaseId, manifestSha256: sha(input.manifestBytes) };
}

export function verifyAdoptionPointer(before: Uint8Array | null,
  atWrite: Uint8Array | null): void {
  if (before === null ? atWrite !== null :
      atWrite === null || !Buffer.from(before).equals(Buffer.from(atWrite)))
    throw new ReleaseAdoptionError('SENSITIVE_PUBLISH_POINTER_DRIFT');
}
