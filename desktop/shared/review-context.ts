import { sensitiveReviewListSchema, sensitiveReviewViewSchema,
  type SensitiveReviewList, type SensitiveReviewView } from './review-contract.ts';

/** Main's full list and the renderer's unconstrained view share these complete
 * rows. A selected view is never a write precondition. */
export async function reviewContextDigest(listing: SensitiveReviewList | SensitiveReviewView): Promise<string> {
  const full = sensitiveReviewListSchema.safeParse(listing);
  let view: SensitiveReviewView | null = null;
  if (!full.success) {
    view = sensitiveReviewViewSchema.parse(listing);
    if (!view.unconstrained || view.rows.length !== view.stats.rowCount)
      throw new Error('A selected review view is not a full-case context');
  }
  const source = full.success ? full.data : view!;
  const canonical = JSON.stringify({ reviewVersion: source.reviewVersion,
    resolutionVersion: source.resolutionVersion, rows: source.rows }, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item as Record<string, unknown>)
        .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0))
      : item);
  const bytes = new TextEncoder().encode(canonical);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
