import { caseReviewSnapshotSchema, caseScanReceiptViewSchema, type CaseRequest } from '../../shared/case-contract.ts';
import { sensitiveResolutionReceiptSchema } from '../../shared/sensitive-contract.ts';
import { sensitivePreviewSchema, SENSITIVE_PREVIEW_DEFAULT_LAYOUT } from '../../shared/preview-contract.ts';
import { sensitiveManualDraftSchema } from '../../shared/manual-contract.ts';
import { workspaceResponseSchema } from '../../shared/workspace-contract.ts';
import { readCaseAction } from './case-read-retry.ts';
import { buildComparison } from './review-comparison-model.ts';
import { noteWorkspaceRequestStarted, noteWorkspaceRequestFinished } from './workspace-inflight.ts';

const envelope = (workspaceId: string) => ({ protocolVersion: 1 as const,
  requestId: crypto.randomUUID(), workspaceId });

export async function readReviewDocumentNames(id: string, isCurrent: () => boolean) {
  const requestId = crypto.randomUUID();
  noteWorkspaceRequestStarted(requestId);
  try {
    const answer = workspaceResponseSchema.parse(await window.caseWorkspace.request({
      protocolVersion: 1, requestId, action: 'list-imports' }));
    if (!isCurrent()) throw new Error('案件已切换，请重新读取。');
    if (!answer.ok || answer.requestId !== requestId || answer.workspace?.workspaceId !== id || !answer.imports)
      throw new Error('材料清单读取失败，请刷新后再试。');
    return Object.fromEntries(answer.imports.documents.map(({ materialId, name }) => [materialId, name]));
  } finally { noteWorkspaceRequestFinished(requestId); }
}

export async function loadReviewCase(id: string, isCurrent: () => boolean) {
  const read = async <T,>(request: CaseRequest, schema: { parse(value: unknown): T }): Promise<T> => {
    const answer = await readCaseAction(request, (input) => window.caseActions.request(input),
      { isCurrent });
    if (!answer.ok) throw new Error(`${answer.error.message}（${answer.error.code}）`);
    return schema.parse(answer.result);
  };
  const currentScan = await read({ ...envelope(id), action: 'scan.receipt' }, caseScanReceiptViewSchema);
  const starting = { scan: currentScan, resolution: null, snapshot: null, comparison: null, names: {}, warning: '' };
  if (currentScan.stale || !currentScan.receipt) return starting;
  const request: CaseRequest = { ...envelope(id), action: 'resolve.receipt' };
  const response = await readCaseAction(request, (input) => window.caseActions.request(input),
    { isCurrent });
  if (!response.ok && response.error.code === 'SENSITIVE_RESOLUTION_STALE')
    return starting;
  if (!response.ok) throw new Error(`${response.error.message}（${response.error.code}）`);
  const currentResolution = sensitiveResolutionReceiptSchema.parse(response.result);
  const currentSnapshot = await read({ ...envelope(id), action: 'review.snapshot' }, caseReviewSnapshotSchema);
  const reviewing = { ...starting, resolution: currentResolution, snapshot: currentSnapshot };
  try {
    const preview = await read({ ...envelope(id), action: 'review.preview', layout: SENSITIVE_PREVIEW_DEFAULT_LAYOUT }, sensitivePreviewSchema);
    const manual = await read({ ...envelope(id), action: 'manual.state' }, sensitiveManualDraftSchema);
    const labels = await readReviewDocumentNames(id, isCurrent);
    const documents = buildComparison(preview, currentSnapshot, manual);
    if (!documents) throw new Error('材料或决定已变化，请重新读取对照。');
    return { ...reviewing, names: labels, comparison: { preview, snapshot: currentSnapshot, manual, resolution: currentResolution, documents } };
  } catch (cause) {
    if (!isCurrent()) throw cause;
    return { ...reviewing, warning: cause instanceof Error ? cause.message : '暂时无法读取文档对照，请刷新后再试。' };
  }
}
