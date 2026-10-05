/** Same version-scoped safe document identity as _publish_document_id.
 * Renderer receives an import ID, while the publication manifest names this ID. */
export async function publishedMaterialPath(releaseId: string, sourceId: string): Promise<string> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(releaseId))
    throw new Error('发布版本标识不符合约定');
  const encode = new TextEncoder();
  const prefix = encode.encode(`WB04a-safe-document-v1\0${releaseId}`);
  const source = encode.encode(sourceId);
  const input = new Uint8Array(prefix.length + 4 + source.length);
  input.set(prefix);
  new DataView(input.buffer).setUint32(prefix.length, source.length, false);
  input.set(source, prefix.length + 4);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', input)).slice(0, 16);
  digest[6] = (digest[6] & 0x0f) | 0x40;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  return `versions/${releaseId}/documents/${id}.md`;
}

export type PublicationObservation = 'unread' | 'uncertain' | 'observed';
export function publicationStatusLabel(status: { current: { releaseId: string } | null } | null,
  observation: PublicationObservation): string {
  if (observation === 'uncertain') return '当前发布状态待核对';
  if (observation !== 'observed' || status === null) return '尚未读取发布状态';
  return status.current?.releaseId ?? '尚未发布';
}
