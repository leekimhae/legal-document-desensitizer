/** Browser-safe name for a committed case payload. Main uses the same sorted-key
 * JSON walk before SHA-256; keeping this free of Node imports lets Renderer send
 * the digest of the exact receipt it displayed as a write precondition. */
export async function casePayloadDigest(payload: unknown): Promise<string> {
  const canonical = JSON.stringify(payload, (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0))
      : value);
  const bytes = new TextEncoder().encode(canonical);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
