import { sensitiveReviewListSchema, type SensitiveReviewList } from './review-contract.ts';

/** Only an unfiltered full-case list is admissible here. A selector view has a
 * different schema and must never become the write precondition. */
export async function reviewContextDigest(listing: SensitiveReviewList): Promise<string> {
  const full = sensitiveReviewListSchema.parse(listing);
  const canonical = JSON.stringify(full, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item as Record<string, unknown>)
        .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0))
      : item);
  const bytes = new TextEncoder().encode(canonical);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
