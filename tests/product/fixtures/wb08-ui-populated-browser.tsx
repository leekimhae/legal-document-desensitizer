import { createRoot } from 'react-dom/client';
import { caseFailure, caseReviewSnapshotSchema } from '../../../desktop/shared/case-contract.ts';
import { workspaceFailure } from '../../../desktop/shared/workspace-contract.ts';
import { buildSensitiveReviewList, applySensitiveReviewFilter } from '../../../desktop/shared/review-contract.ts';
import { buildSensitivePreview } from '../../../desktop/shared/preview-contract.ts';
import { finalRegionPlanSchema } from '../../../desktop/shared/final-region-contract.ts';
import { regionRenderResultSchema, regionPageResultSchema } from '../../../desktop/shared/region-render-contract.ts';
import { readinessPreviewDigest } from '../../../desktop/shared/review-readiness-contract.ts';
import { casePayloadDigest } from '../../../desktop/shared/case-digest.ts';
import { caseScanReceiptSchema, sensitiveCategoryIdSchema, SENSITIVE_FOLDING_VERSION } from '../../../desktop/shared/sensitive-contract.ts';
import { sensitiveManualDraftSchema, SENSITIVE_MANUAL_VERSION } from '../../../desktop/shared/manual-contract.ts';
import { previewClearedDocuments } from './preview-case.mjs';
import clearedReceipt from './preview-cleared-receipt.json';
import '../../../desktop/renderer/src/styles.css';

// Real App, real panels, synthetic successful IPC. This is layout evidence only:
// no engine, native renderer, persisted confirmation, publication or live grant.
const workspace = { workspaceId: '00000000-0000-4000-8000-000000000001',
  caseLabel: '合成成功态布局案件'.repeat(6), revision: 1,
  publication: 'unpublished' as const, storageFormat: 'activation-v2' as const };
const releaseId = '00000000-0000-4000-8000-000000000003';
const materialId = '00000000-0000-4000-8000-000000000002';
const grantId = '00000000-0000-4000-8000-000000000004';
const stamp = '2026-10-23T00:00:00.000Z';
const sha = (value: string) => value.repeat(64);
const imports = { documents: [{ materialId, name: '合成长材料名称'.repeat(15) + '.txt',
  extension: '.txt', bytes: 12000, sha256: sha('a'), importedAt: stamp }], lastBatch: null };
const preview = buildSensitivePreview(previewClearedDocuments, clearedReceipt);
const expectedPreview = previewClearedDocuments.map(document => {
  const receipt = clearedReceipt.documents.find(item => item.documentId === document.documentId)!;
  let end = 0;
  const pieces: string[] = [];
  for (const finding of receipt.findings) {
    pieces.push(document.text.slice(end, finding.start), finding.suggestedToken!);
    end = finding.end;
  }
  pieces.push(document.text.slice(end));
  return pieces.join('');
});
const listing = applySensitiveReviewFilter(buildSensitiveReviewList(clearedReceipt));
const scan = caseScanReceiptSchema.parse({
  ruleSetVersion: clearedReceipt.ruleSetVersion, policyVersion: clearedReceipt.policyVersion,
  foldingVersion: SENSITIVE_FOLDING_VERSION, enabled: clearedReceipt.enabled,
  disabled: sensitiveCategoryIdSchema.options.filter(id => !clearedReceipt.enabled.includes(id)),
  documents: clearedReceipt.documents.map(document => {
    const findings = document.findings.map(({ entityId, mentionId, ...finding }) => finding);
    const byCategory: Record<string, number> = {};
    for (const finding of findings) byCategory[finding.categoryId] = (byCategory[finding.categoryId] ?? 0) + 1;
    const verifiedCount = findings.filter(finding => finding.verified).length;
    return { ...document, findings, stats: { findingCount: findings.length, verifiedCount,
      unverifiedCount: findings.length - verifiedCount, supersededCount: 0, supersededByCategory: {},
      vetoedCount: 0, vetoedByCategory: {}, nestedCount: 0, nestedTruncated: false, overlapCount: 0,
      nestedCandidates: [], byCategory } };
  }),
});
const totalText = previewClearedDocuments.reduce((total, doc) => total + doc.text.length, 0);
const manual = sensitiveManualDraftSchema.parse({
  manualVersion: SENSITIVE_MANUAL_VERSION, reviewVersion: listing.reviewVersion, resolutionVersion: listing.resolutionVersion,
  rules: [], hits: [], byMaterial: previewClearedDocuments.map(({ documentId }) => ({ documentId, hitCount: 0, redactedCharacterCount: 0 })),
  documents: previewClearedDocuments.map(({ documentId, text }) => ({
    documentId, text, length: text.length, pieces: [{ kind: 'plain', ruleId: null, text }],
    replacedHitCount: 0, redactedCharacterCount: 0, plainCharacterCount: text.length, tokenCharacterCount: 0 })),
  stats: { ruleCount: 0, inForceCount: 0, revokedCount: 0, hitCount: 0, replacedHitCount: 0, replacedRuleCount: 0,
    tokenCount: 0, redactedCharacterCount: 0, plainCharacterCount: totalText, draftLength: totalText,
    sourceLength: totalText, unplacedRowCount: 0, affectedMaterialCount: previewClearedDocuments.length },
});
const records = listing.rows.map((row, index) => ({ seq: index + 1, rowId: row.rowId,
  kind: 'confirm', actor: 'synthetic-reviewer', at: stamp, token: null, revokes: null,
  valueDigest: sha('a'), previousDigest: index ? sha('b') : null, digest: sha('b'),
  contextDigest: sha('c') }));
const entries = listing.rows.map((row, index) => ({ rowId: row.rowId, documentId: row.documentId,
  categoryId: row.categoryId, risk: row.risk, entityId: row.entityId, placed: true,
  state: 'confirm', token: row.suggestedToken, seq: index + 1, actor: 'synthetic-reviewer',
  at: stamp, revokedSeq: null, revisionCount: 1 }));
const snapshot = caseReviewSnapshotSchema.parse({ listing, decision: {
  decisionsVersion: 'sensitive-decisions-v2', resolutionVersion: clearedReceipt.resolutionVersion,
  saltFingerprint: sha('d'), records, entries,
  stats: { rowCount: entries.length, recordCount: records.length, undecidedCount: 0, keptCount: 0,
    settledCount: entries.length, unplacedCount: 0, unplacedSettledCount: 0,
    revokedRecordCount: 0, revisedRowCount: 0, byKind: { confirm: records.length }, readyToPublish: true },
} });
const longParagraphs = Array.from({ length: 75 }, (_, index) =>
  '合成授权正文第' + (index + 1) + '段。' + '仅用于长内容和局部滚动检查，不构成真实案件或发布验收。'.repeat(5));
const expectedRelease = ['合成授权材料标题', ...longParagraphs].join('\n\n');
const probe = {
  ready: false, setupError: '', calls: [] as { channel: string; action: string }[],
  unexpected: [] as string[], expectedPreview, expectedRelease, confirmationDigest: '',
  image: { width: 800, height: 1000, bbox: [80, 120, 320, 180] },
};
Object.assign(window, { populatedProbe: probe });
const record = (channel: string, action: string) => probe.calls.push({ channel, action });
const ok = (requestId: string, result: unknown) => ({ protocolVersion: 1, requestId, ok: true, result });
const digestBytes = async (bytes: Uint8Array) => Array.from(
  new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource)),
  byte => byte.toString(16).padStart(2, '0')).join('');
const pngBytes = (data: string) => Uint8Array.from(atob(data.split(',')[1]), char => char.charCodeAt(0));

async function mount() {
  // A deterministic in-memory synthetic page, with real PNG dimensions and hashes.
  const canvas = document.createElement('canvas');
  canvas.width = probe.image.width; canvas.height = probe.image.height;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#334455'; context.font = '24px sans-serif';
  context.fillText('Synthetic safe-page layout fixture', 40, 60);
  const sourceSha256 = await digestBytes(pngBytes(canvas.toDataURL('image/png')));
  const inputPixelSha256 = await digestBytes(new Uint8Array(context.getImageData(0, 0, 800, 1000).data.buffer));
  context.fillStyle = '#000000'; context.fillRect(80, 120, 240, 60);
  const outputPng = canvas.toDataURL('image/png');
  const outputBytes = pngBytes(outputPng);
  const outputSha256 = await digestBytes(outputBytes);
  const outputPixelSha256 = await digestBytes(new Uint8Array(context.getImageData(0, 0, 800, 1000).data.buffer));
  const contextFields = { sourceDigest: sha('1'), resolutionDigest: await casePayloadDigest(clearedReceipt),
    decisionDigest: await casePayloadDigest(snapshot.decision), manualDigest: await casePayloadDigest(manual) };
  const contextDigest = await casePayloadDigest(contextFields);
  const planPayload = { finalRegionVersion: 'sensitive-final-regions-v1',
    resolutionVersion: clearedReceipt.resolutionVersion, ...contextFields, contextDigest,
    fill: [0, 0, 0, 255], publishable: true, blockers: [],
    materials: [{ documentId: 'p1', pages: [{ page: 1, width: 800, height: 1000,
      imageSha256: sourceSha256, boxes: [{ blockId: 'p0001-b0001', page: 1,
        bbox: probe.image.bbox, fill: [0, 0, 0, 255], rowIds: [listing.rows[0].rowId], ruleIds: [] }] }] }],
  };
  const finalPlan = finalRegionPlanSchema.parse({ ...planPayload, planDigest: await casePayloadDigest(planPayload) });
  const render = regionRenderResultSchema.parse({ planDigest: finalPlan.planDigest, contextDigest,
    renderDigest: sha('5'), pages: [{ documentId: 'p1', page: 1, width: 800, height: 1000,
      sourceSha256, bytes: outputBytes.length, sha256: outputSha256,
      boxCount: 1, boxPixelCount: 14400, changedPixelCount: 14400, filledPixelCount: 14400,
      outsideChangedPixelCount: 0, inputPixelSha256, outputPixelSha256, reencoded: true }] });
  const page = regionPageResultSchema.parse({ documentId: 'p1', page: 1,
    renderDigest: render.renderDigest, sha256: outputSha256, bytes: outputBytes.length,
    image: outputPng.split(',')[1] });
  const previewDigest = await readinessPreviewDigest(preview, contextDigest);
  let confirmed = false;
  window.caseWorkspace = { request: async (input: { requestId: string; action: string }) => {
    record('workspace', input.action);
    if (input.action === 'status' || input.action === 'list-imports') return {
      protocolVersion: 1, requestId: input.requestId, ok: true, workspace, cancelled: false,
      ...(input.action === 'list-imports' ? { imports } : {}) };
    probe.unexpected.push('workspace:' + input.action);
    return workspaceFailure(input.requestId, 'INVALID_REQUEST');
  } } as typeof window.caseWorkspace;
  window.caseActions = { request: async input => {
    record('case', input.action);
    const result = (value: unknown) => ok(input.requestId, value) as Awaited<ReturnType<typeof window.caseActions.request>>;
    if (input.action === 'review.snapshot') return result(snapshot);
    if (input.action === 'scan.receipt') return result({ stale: false, receipt: scan });
    if (input.action === 'resolve.receipt') return result(clearedReceipt);
    if (input.action === 'manual.state') return result(manual);
    if (input.action === 'region.final-plan') return result(finalPlan);
    if (input.action === 'region.render' && input.planDigest === finalPlan.planDigest) return result(render);
    if (input.action === 'region.page' && input.renderDigest === render.renderDigest
      && input.documentId === 'p1' && input.page === 1) return result(page);
    if (input.action === 'review.preview') return result(preview);
    if (input.action === 'review.confirm-preview' && input.expectedPreviewDigest === previewDigest) {
      confirmed = true; probe.confirmationDigest = input.expectedPreviewDigest;
      return result({ previewDigest, contextDigest, renderDigest: render.renderDigest });
    }
    if (input.action === 'review.readiness') {
      // With no screen digest, Main may return an already committed witness.
      const ready = input.expectedPreviewDigest === null || confirmed;
      return result({ ready, contextDigest, previewDigest, renderDigest: render.renderDigest,
        blockers: ready ? [] : ['PREVIEW_NOT_CONFIRMED'] });
    }
    probe.unexpected.push('case:' + input.action);
    return caseFailure(input.requestId, 'INVALID_REQUEST');
  } };
  window.caseRelease = { request: async (input: { requestId: string; action: string; path?: string }) => {
    record('release', input.action);
    if (input.action === 'release.status') return ok(input.requestId, {
      current: { releaseId, manifestSha256: sha('a') }, versions: [releaseId], unclaimed: [], issues: [] });
    if (input.action === 'release.plan') return ok(input.requestId, {
      publishable: true, releaseId, planDigest: sha('a'), blockers: [] });
    if (input.action === 'access.grant') return ok(input.requestId, { grantId, releaseId, ttlMs: 300000 });
    if (input.action === 'access.revoke') return ok(input.requestId, { revoked: true });
    if (input.action === 'access.read' && input.path?.startsWith('versions/' + releaseId + '/documents/')) {
      return ok(input.requestId, { material: {
        documentId: input.path.split('/').at(-1)!.slice(0, -3),
        path: input.path.split('/').slice(2).join('/'), digest: sha('6'),
        byteSize: new TextEncoder().encode(expectedRelease).length, heading: '合成授权材料标题',
        paragraphs: longParagraphs }, headingOrigin: 'markdown' });
    }
    probe.unexpected.push('release:' + input.action);
    return { protocolVersion: 1, requestId: input.requestId, ok: false,
      error: { code: 'INVALID_REQUEST', message: '合成测试拒绝未声明动作' } };
  } } as typeof window.caseRelease;
  window.caseRedactor = {
    getStatus: async () => ({ ok: false }), cancel: async () => ({ ok: false }),
  } as typeof window.caseRedactor;
  const { App } = await import('../../../desktop/renderer/src/App');
  createRoot(document.getElementById('root')!).render(<App />);
  probe.ready = true;
}
void mount().catch(error => { probe.setupError = String(error); });
