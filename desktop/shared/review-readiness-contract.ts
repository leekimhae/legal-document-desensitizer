import { z } from 'zod';
import { sensitivePreviewSchema, type SensitivePreview } from './preview-contract.ts';

export const REVIEW_READINESS_BLOCKERS = [
  'POLICY_SCAN_STALE', 'SCAN_RESOLUTION_STALE', 'OCR_SOURCE_CHANGED',
  'MANUAL_SPAN_SPLIT', 'UNRESOLVED_CONFLICT', 'UNDECIDED',
  'PREVIEW_NOT_CONFIRMED', 'PREVIEW_STALE', 'IMAGE_NOT_RENDERED', 'IMAGE_STALE',
] as const;
export const reviewReadinessBlockerSchema = z.enum(REVIEW_READINESS_BLOCKERS);
type Blocker = z.infer<typeof reviewReadinessBlockerSchema>;
const sha = z.string().regex(/^[a-f0-9]{64}$/);
export const reviewReadinessSchema = z.strictObject({
  ready: z.boolean(), contextDigest: sha, previewDigest: sha,
  renderDigest: sha.nullable(),
  blockers: z.array(reviewReadinessBlockerSchema).max(REVIEW_READINESS_BLOCKERS.length),
}).superRefine((view, ctx) => {
  if (view.ready !== (view.blockers.length === 0)
    || view.blockers.some((blocker, index) => index > 0
      && REVIEW_READINESS_BLOCKERS.indexOf(blocker)
      <= REVIEW_READINESS_BLOCKERS.indexOf(view.blockers[index - 1])))
    ctx.addIssue({ code: 'custom', message: 'Readiness and ordered blockers disagree' });
});
export type ReviewReadiness = z.infer<typeof reviewReadinessSchema>;
/** Persisted confirmation of exactly the preview the lawyer inspected. */
export const previewConfirmationSchema = z.strictObject({
  previewDigest: sha, contextDigest: sha, renderDigest: sha,
});
export type PreviewConfirmation = z.infer<typeof previewConfirmationSchema>;

export type ReadinessFacts = {
  policyDigest: string; scanDigest: string | null; resolutionDigest: string | null;
  finalContextDigest: string | null; previewDigest: string; renderDigest: string | null;
  expectedPreviewDigest: string | null; imageState: 'current' | 'missing' | 'stale' | 'not-required';
  sourceProblem: Extract<Blocker, 'POLICY_SCAN_STALE' | 'SCAN_RESOLUTION_STALE'
    | 'OCR_SOURCE_CHANGED' | 'MANUAL_SPAN_SPLIT'> | null;
  planBlockers: readonly ('UNRESOLVED_CONFLICT' | 'UNDECIDED')[];
};

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) =>
      `${JSON.stringify(key)}:${canonical(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

async function digest(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonical(value));
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Renderer can echo only the preview it actually received and a final plan it
 * actually saw. Main recomputes both under the case lock on every readiness read. */
export async function readinessPreviewDigest(preview: SensitivePreview,
  finalContextDigest: string): Promise<string> {
  return await digest({ preview: sensitivePreviewSchema.parse(preview),
    contextDigest: sha.parse(finalContextDigest) });
}

export async function deriveReadiness(facts: ReadinessFacts): Promise<ReviewReadiness> {
  const context = { policyDigest: facts.policyDigest, scanDigest: facts.scanDigest,
    resolutionDigest: facts.resolutionDigest, finalContextDigest: facts.finalContextDigest,
    previewDigest: facts.previewDigest, renderDigest: facts.renderDigest,
    imageState: facts.imageState, sourceProblem: facts.sourceProblem,
    planBlockers: [...facts.planBlockers].sort() };
  const contextDigest = await digest(context);
  const present = new Set<Blocker>();
  if (facts.sourceProblem) present.add(facts.sourceProblem);
  for (const blocker of facts.planBlockers) present.add(blocker);
  if (facts.expectedPreviewDigest === null) present.add('PREVIEW_NOT_CONFIRMED');
  else if (facts.expectedPreviewDigest !== facts.previewDigest) present.add('PREVIEW_STALE');
  if (facts.imageState === 'missing') present.add('IMAGE_NOT_RENDERED');
  if (facts.imageState === 'stale') present.add('IMAGE_STALE');
  const blockers = REVIEW_READINESS_BLOCKERS.filter((blocker) => present.has(blocker));
  return reviewReadinessSchema.parse({ ready: blockers.length === 0, contextDigest,
    previewDigest: facts.previewDigest, renderDigest: facts.renderDigest, blockers });
}
