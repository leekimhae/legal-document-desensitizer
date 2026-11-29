import type { ReviewReadiness } from '../../shared/review-readiness-contract.ts';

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

export const reviewBlockerLabels: Record<ReviewReadiness['blockers'][number], string> = {
  POLICY_SCAN_STALE: '识别范围已更新，请到步骤 02 重新识别材料。',
  SCAN_RESOLUTION_STALE: '识别结果已更新，请返回复核结果，刷新分组并核对。',
  OCR_SOURCE_CHANGED: '扫描页需要重新核对。含扫描图的 Word 或网页请转为 PDF 后导入；PDF 请重新解析并确认。',
  MANUAL_SPAN_SPLIT: '补充选中的文字跨越段落，请返回复核结果，在补充工具中分段选择。',
  UNRESOLVED_CONFLICT: '还有同名项需要区分，请返回复核结果，确认它们分别属于谁。',
  UNDECIDED: '还有待处理的项目，请返回复核结果，逐项选择替换或保留。',
  PREVIEW_NOT_CONFIRMED: '尚未确认脱敏结果，请返回复核结果，核对后点击「确认脱敏结果」。',
  PREVIEW_STALE: '脱敏结果已有更新，请返回复核结果，刷新对照并再次确认。',
  IMAGE_NOT_RENDERED: '扫描页还需生成安全图片，请返回复核结果，点击「确认脱敏结果」。',
  IMAGE_STALE: '扫描页需要按最新决定重新遮挡，请返回复核结果，再次确认脱敏结果。',
};
