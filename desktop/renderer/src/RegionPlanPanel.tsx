import { useEffect, useRef, useState } from 'react';
import { matchesCaseResponse, type CaseRequest } from '../../shared/case-contract.ts';
import { finalRegionPlanSchema, type FinalRegionPlan } from '../../shared/final-region-contract.ts';
import { sensitivePreviewSchema, type SensitivePreview } from '../../shared/preview-contract.ts';
import { regionPageResultSchema, regionRenderResultSchema,
  type RegionManifest } from '../../shared/region-render-contract.ts';
import { sensitiveRegionPlanSchema, type SensitiveRegionPlan } from '../../shared/region-contract.ts';
import { readinessPreviewDigest, reviewReadinessSchema,
  previewConfirmationSchema,
  type ReviewReadiness } from '../../shared/review-readiness-contract.ts';
import type { WorkspaceSummary } from '../../shared/workspace-contract.ts';
import { VerifiedSafePage } from './ImageRegionPanel';
import { readCaseAction } from './case-read-retry.ts';
import { materialLabel } from './shell-model.ts';

const blockerLabels: Record<string, string> = {
  POLICY_SCAN_STALE: '策略与扫描不一致', SCAN_RESOLUTION_STALE: '扫描与分组不一致',
  OCR_SOURCE_CHANGED: 'OCR 来源已变化或不可用', MANUAL_SPAN_SPLIT: '人工选词跨越识别区块',
  UNRESOLVED_CONFLICT: '仍有未解决的分组冲突', UNDECIDED: '仍有未完成的律师决定',
  PREVIEW_NOT_CONFIRMED: '尚未核对当前文本预览', PREVIEW_STALE: '文本预览已变化',
  IMAGE_NOT_RENDERED: '尚无安全图片', IMAGE_STALE: '安全图片与当前决定不一致',
};

export function RegionPlanPanel({ workspace, disabled, onBusyChange }: {
  workspace: WorkspaceSummary | null; disabled: boolean; onBusyChange: (busy: boolean) => void;
}): React.JSX.Element {
  const [suggestion, setSuggestion] = useState<SensitiveRegionPlan | null>(null);
  const [finalPlan, setFinalPlan] = useState<FinalRegionPlan | null>(null);
  const [render, setRender] = useState<RegionManifest | null>(null);
  const [safePage, setSafePage] = useState<ReturnType<typeof regionPageResultSchema.parse> | null>(null);
  const [preview, setPreview] = useState<SensitivePreview | null>(null);
  const [previewDigest, setPreviewDigest] = useState<string | null>(null);
  const [confirmedPreviewDigest, setConfirmedPreviewDigest] = useState<string | null>(null);
  const [readiness, setReadiness] = useState<ReviewReadiness | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const workspaceId = workspace?.workspaceId;
  const currentWorkspaceId = useRef(workspaceId);
  const renderToken = useRef<string | null>(null);
  const confirmToken = useRef<string | null>(null);
  currentWorkspaceId.current = workspaceId;
  useEffect(() => {
    setSuggestion(null); setFinalPlan(null); setRender(null); setSafePage(null);
    setPreview(null); setPreviewDigest(null); setConfirmedPreviewDigest(null);
    setReadiness(null); setError(''); setBusy(false);
    renderToken.current = null; confirmToken.current = null;
  }, [workspaceId]);
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  const current = (id: string) => currentWorkspaceId.current === id;
  async function ask(input: CaseRequest): Promise<unknown> {
    const readOnly = input.action === 'region.plan' || input.action === 'region.final-plan'
      || input.action === 'region.page' || input.action === 'review.preview'
      || input.action === 'review.readiness';
    const answer = readOnly
      ? await readCaseAction(input, (request) => window.caseActions.request(request),
        { retries: 12, retryMs: 1_000, isCurrent: () => current(input.workspaceId) })
      : await window.caseActions.request(input);
    if (!answer.ok) throw new Error(`${answer.error.message}（${answer.error.code}）`);
    if (!readOnly && !matchesCaseResponse(input, answer))
      throw new Error('案件应答无效（INVALID_RESPONSE）');
    return answer.result;
  }
  async function perform(action: (id: string) => Promise<void>) {
    if (!workspaceId || disabled || busy) return;
    setBusy(true); setError('');
    try { await action(workspaceId); }
    catch (failure) {
      if (current(workspaceId)) setError(failure instanceof Error ? failure.message : '图片复核失败');
    } finally { if (current(workspaceId)) setBusy(false); }
  }
  const request = (id: string, action: CaseRequest['action'], extra = {}) =>
    ({ protocolVersion: 1, requestId: crypto.randomUUID(), workspaceId: id,
      action, ...extra }) as CaseRequest;

  const inspect = () => perform(async (id) => {
    const result = sensitiveRegionPlanSchema.parse(await ask(request(id, 'region.plan')));
    if (current(id)) setSuggestion(result);
  });
  const planFinal = () => perform(async (id) => {
    setFinalPlan(null); setRender(null); setSafePage(null); setPreview(null);
    setPreviewDigest(null); setConfirmedPreviewDigest(null); setReadiness(null);
    renderToken.current = null; confirmToken.current = null;
    const result = finalRegionPlanSchema.parse(await ask(request(id, 'region.final-plan')));
    if (current(id)) setFinalPlan(result);
  });
  const renderFinal = () => perform(async (id) => {
    if (!finalPlan?.publishable) return;
    setRender(null); setSafePage(null); setReadiness(null);
    renderToken.current ??= crypto.randomUUID();
    const result = regionRenderResultSchema.parse(await ask(request(id, 'region.render', {
      planDigest: finalPlan.planDigest, clientToken: renderToken.current,
    })));
    if (current(id)) setRender({ ...result, version: 'region-manifest-v1', workspaceId: id });
  });
  const showPage = (documentId: string, page: number) => perform(async (id) => {
    const renderDigest = render?.renderDigest ?? readiness?.renderDigest;
    if (!renderDigest) return;
    setSafePage(null);
    const result = regionPageResultSchema.parse(await ask(request(id, 'region.page', {
      renderDigest, documentId, page,
    })));
    const metadata = render?.pages.find((item) => item.documentId === documentId && item.page === page);
    if (result.renderDigest !== renderDigest || (render && (!metadata || result.sha256 !== metadata.sha256)))
      throw new Error('安全页与清单不一致（SENSITIVE_REGION_MANIFEST_TAMPERED）');
    if (current(id)) setSafePage(result);
  });
  const inspectPreview = () => perform(async (id) => {
    if (!finalPlan) return;
    setPreview(null); setPreviewDigest(null); setConfirmedPreviewDigest(null);
    setReadiness(null); confirmToken.current = null;
    const result = sensitivePreviewSchema.parse(await ask(request(id, 'review.preview')));
    const digest = await readinessPreviewDigest(result, finalPlan.contextDigest);
    if (current(id)) { setPreview(result); setPreviewDigest(digest); }
  });
  const confirmPreview = () => perform(async (id) => {
    if (!preview || !previewDigest) return;
    confirmToken.current ??= crypto.randomUUID();
    const result = previewConfirmationSchema.parse(await ask(request(id,
      'review.confirm-preview', { expectedPreviewDigest: previewDigest,
        clientToken: confirmToken.current })));
    if (result.previewDigest !== previewDigest)
      throw new Error('预览确认应答与当前预览不一致（INVALID_RESPONSE）');
    if (current(id)) setConfirmedPreviewDigest(result.previewDigest);
  });
  const checkReadiness = () => perform(async (id) => {
    const result = reviewReadinessSchema.parse(await ask(request(id, 'review.readiness', {
      expectedPreviewDigest: previewDigest,
    })));
    if (current(id)) setReadiness(result);
  });

  const pagePlan = finalPlan?.materials.find((material) => material.documentId === safePage?.documentId)
    ?.pages.find((page) => page.page === safePage?.page);
  const pageOutput = render?.pages.find((page) => page.documentId === safePage?.documentId
    && page.page === safePage?.page);
  return <section className="import-card" aria-labelledby="region-plan-title" data-region-plan>
    <div className="import-card-copy">
      <p className="card-kicker">复核最后一步</p>
      <h2 id="region-plan-title">核对最终结果与预览</h2>
      <p>生成最终计划，核对文本和安全图片，再明确确认当前预览。发布前还会重新检查。</p>
    </div>
    <div className="region-actions">
      <button type="button" onClick={planFinal} disabled={disabled || busy || !workspaceId}>重算最终遮挡计划</button>
      <button type="button" onClick={renderFinal} disabled={disabled || busy || !finalPlan?.publishable}>生成安全图片</button>
      <button type="button" onClick={inspectPreview} disabled={disabled || busy || !finalPlan}>核对当前文本预览</button>
      <button type="button" onClick={confirmPreview}
        disabled={disabled || busy || !preview || !previewDigest}>确认当前文本预览</button>
      <button type="button" onClick={checkReadiness} disabled={disabled || busy || !workspaceId}>复核就绪检查</button>
    </div>
    {busy ? <p role="status">正在核对案件盘上状态…</p> : null}
    {error ? <p role="alert" className="workspace-error">{error}</p> : null}
    <details className="advanced-tools" data-coordinate-tools>
      <summary>图片坐标建议与区块明细（按需查看）</summary>
      <button type="button" onClick={inspect} disabled={disabled || busy || !workspaceId}>生成 OCR 坐标建议</button>
    {suggestion ? <div data-region-suggestion>
      <p>{`OCR 建议：${suggestion.stats.materialCount} 份材料、${suggestion.stats.pageCount} 页，`
        + `${suggestion.stats.boxCount} 个建议框；${suggestion.stats.blockingCount} 行尚需复核。`}</p>
      {suggestion.materials.map((material) => <section key={material.documentId}>
        <h3 title={material.documentId}>{materialLabel(material.documentId)}</h3>
        {material.pages.map((page) => <div key={page.page}>
          <h4>{`第 ${page.page} 页 · ${page.width}×${page.height}`}</h4>
          <p>{`OCR 页图摘要 ${page.imageSha256.slice(0, 16)}…`}</p>
          <table><caption>OCR 区块与建议坐标</caption><thead><tr><th>区块</th><th>识别文字</th><th>坐标</th></tr></thead>
            <tbody>{page.boxes.map((box) => {
              const block = page.blocks.find((item) => item.blockId === box.blockId);
              return <tr key={box.blockId}><td>{box.blockId}</td><td>{block?.text ?? ''}</td>
                <td>{box.bbox.join(', ')}</td></tr>;
            })}</tbody></table>
        </div>)}
      </section>)}
    </div> : null}
    </details>
    {finalPlan ? <div data-final-region-plan>
      <p role="status">{`最终计划：${finalPlan.materials.length} 份材料，${finalPlan.materials.flatMap((m) => m.pages).length} 页；`
        + (finalPlan.publishable ? '可生成安全衍生页。' : `仍阻断：${finalPlan.blockers.join('、')}。`)}</p>
      <details className="advanced-tools"><summary>查看最终遮挡坐标明细</summary>
      {finalPlan.materials.map((material) => <section key={material.documentId}>
        <h3 title={material.documentId}>{materialLabel(material.documentId)}</h3>
        {material.pages.map((page) => <div key={page.page}>
          <h4>{`第 ${page.page} 页：${page.boxes.length} 个最终遮框`}</h4>
          <ul>{page.boxes.map((box) => <li key={box.blockId}>
            {`${box.blockId} [${box.bbox.join(', ')}] · 决定 ${box.rowIds.join('、') || '无'} · 人工规则 ${box.ruleIds.join('、') || '无'}`}
          </li>)}</ul>
        </div>)}
      </section>)}
      </details>
    </div> : null}
    {render ? <div data-safe-render>
      <p>{`已提交安全图片清单 ${render.renderDigest.slice(0, 16)}…；展示前逐页复核来源和文件。`}</p>
      {render.pages.map((item) => <button type="button" key={`${item.documentId}-${item.page}`}
        disabled={disabled || busy} onClick={() => showPage(item.documentId, item.page)}>
        {`查看 ${materialLabel(item.documentId)} 第 ${item.page} 页安全图片`}</button>)}
    </div> : null}
    {!render && readiness?.renderDigest && finalPlan ? <div data-safe-render>
      <p>{`当前安全图片清单 ${readiness.renderDigest.slice(0, 16)}…；重启后每次展示仍重新核验。`}</p>
      {finalPlan.materials.flatMap((material) => material.pages.map((page) =>
        <button type="button" key={`${material.documentId}-${page.page}`} disabled={disabled || busy}
          onClick={() => showPage(material.documentId, page.page)}>
          {`查看 ${materialLabel(material.documentId)} 第 ${page.page} 页安全图片`}</button>))}
    </div> : null}
    {safePage && pagePlan
      ? <VerifiedSafePage page={pagePlan} output={pageOutput ?? null} image={safePage.image} /> : null}
    {preview ? <div data-review-preview>
      <h3>当前文本预览</h3>
      {preview.documents.map((document) => <section key={document.documentId}>
        <h4 title={document.documentId}>{materialLabel(document.documentId)}</h4>
        <pre>{document.agent?.text ?? '当前分组尚不能生成 Agent 文本'}</pre>
      </section>)}
      <p>{`预览摘要 ${previewDigest?.slice(0, 16)}…；复核检查会重新计算。`}</p>
      {confirmedPreviewDigest === previewDigest
        ? <p role="status">已记录这版文本预览的人工确认；发布前仍会核验案件变化。</p> : null}
    </div> : null}
    {readiness ? <div data-review-readiness data-ready={readiness.ready ? 'true' : 'false'}>
      <h3>{readiness.ready ? '当前案件复核检查通过' : '仍有复核阻断'}</h3>
      <p>该结果只说明当前案件条件；发布前仍会重新校验。</p>
      <ul>{readiness.blockers.map((blocker) => <li key={blocker} data-blocker={blocker}>
        {`${blocker}：${blockerLabels[blocker]}`}</li>)}</ul>
    </div> : null}
  </section>;
}
