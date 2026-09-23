import { useEffect, useRef, useState } from 'react';
import { matchesCaseResponse, type CaseRequest } from '../../shared/case-contract.ts';
import { sensitiveRegionPlanSchema, type SensitiveRegionPlan } from '../../shared/region-contract.ts';
import type { WorkspaceSummary } from '../../shared/workspace-contract.ts';

export function RegionPlanPanel({ workspace, disabled, onBusyChange }: {
  workspace: WorkspaceSummary | null; disabled: boolean; onBusyChange: (busy: boolean) => void;
}): React.JSX.Element {
  const [plan, setPlan] = useState<SensitiveRegionPlan | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const workspaceId = workspace?.workspaceId;
  const currentWorkspaceId = useRef(workspaceId);
  currentWorkspaceId.current = workspaceId;
  useEffect(() => { setPlan(null); setError(''); }, [workspaceId]);
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  async function inspect() {
    if (!workspaceId || disabled || busy) return;
    setBusy(true); setError(''); setPlan(null);
    const request: CaseRequest = { protocolVersion: 1, requestId: crypto.randomUUID(),
      workspaceId, action: 'region.plan' };
    try {
      const answer = await window.caseActions.request(request);
      if (!answer.ok) throw new Error(`${answer.error.message}（${answer.error.code}）`);
      if (!matchesCaseResponse(request, answer)) throw new Error('区域计划应答无效（INVALID_RESPONSE）');
      if (workspaceId === currentWorkspaceId.current) setPlan(sensitiveRegionPlanSchema.parse(answer.result));
    } catch (failure) {
      if (workspaceId === currentWorkspaceId.current)
        setError(failure instanceof Error ? failure.message : '区域计划读取失败');
    } finally { setBusy(false); }
  }

  return <section className="import-card" aria-labelledby="region-plan-title" data-region-plan>
    <div className="import-card-copy">
      <p className="card-kicker">图片区域</p>
      <h2 id="region-plan-title">核对 OCR 区块与遮挡坐标</h2>
      <p>计划只列坐标。图片安全导出尚未接通，图片材料目前不能生成或发布。</p>
    </div>
    <button type="button" onClick={inspect} disabled={disabled || busy || !workspaceId}>
      {busy ? '正在核对来源…' : '生成区域坐标计划'}</button>
    {error ? <p role="alert" className="workspace-error">{error}</p> : null}
    {plan ? <div>
      <p role="status">{`已核对 ${plan.stats.materialCount} 份材料、${plan.stats.pageCount} 页；`
        + `${plan.stats.boxCount} 个遮挡框，${plan.stats.blockingCount} 行仍阻断。图片仍不可发布。`}</p>
      {plan.materials.map((material) => <section key={material.documentId}
        aria-label={`材料 ${material.documentId}`}>
        <h3>{material.documentId}</h3>
        {material.pages.map((page) => <div key={page.page}>
          <h4>{`第 ${page.page} 页 · ${page.width}×${page.height}`}</h4>
          <p>{`页图摘要 ${page.imageSha256.slice(0, 16)}…`}</p>
          <table><caption>待遮挡区块坐标</caption><thead><tr><th>区块</th><th>识别文字</th><th>坐标</th></tr></thead>
            <tbody>{page.boxes.map((box) => {
              const block = page.blocks.find((item) => item.blockId === box.blockId);
              return <tr key={box.blockId}><td>{box.blockId}</td><td>{block?.text ?? ''}</td>
                <td>{box.bbox.join(', ')}</td></tr>;
            })}</tbody></table>
        </div>)}
      </section>)}
    </div> : null}
  </section>;
}
