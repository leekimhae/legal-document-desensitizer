import { useEffect, useRef, useState } from 'react';
import { caseReviewSnapshotSchema, caseScanReceiptViewSchema, matchesCaseResponse,
  type CaseRequest } from '../../shared/case-contract.ts';
import { sensitiveResolutionReceiptSchema, sensitiveCategoryCatalog, SENSITIVE_AMBIGUOUS_CATEGORY_IDS,
  type SensitiveResolutionReceipt } from '../../shared/sensitive-contract.ts';
import { decisionTrailDigest } from '../../shared/decision-contract.ts';
import { reviewContextDigest } from '../../shared/review-context.ts';
import { casePayloadDigest } from '../../shared/case-digest.ts';
import { sensitiveBatchPlanSchema, sensitiveBatchRequestSchema,
  type SensitiveBatchRequest } from '../../shared/batch-contract.ts';
import type { WorkspaceSummary } from '../../shared/workspace-contract.ts';
import { resolutionRestatement } from './review-grouping.ts';
import { readCaseAction } from './case-read-retry.ts';
import { materialLabel } from './shell-model.ts';

const categoryLabel = (id: string) => sensitiveCategoryCatalog.categories.find((item) => item.id === id)?.label ?? id;
const riskLabel = (risk: string) => ({ 'pending-decision': '待确定归属', unverified: '待人工核验', verified: '规则校验通过' })[risk] ?? risk;
const decisionLabel = (state: string) => ({ undecided: '尚未决定', confirmed: '已确认替换', kept: '已保留原文', edited: '已指定代称', confirm: '确认替换', keep: '保留原文', edit: '指定代称' })[state] ?? state;

type Snapshot = ReturnType<typeof caseReviewSnapshotSchema.parse>;
type ScanView = ReturnType<typeof caseScanReceiptViewSchema.parse>;
type BatchPlan = ReturnType<typeof sensitiveBatchPlanSchema.parse>;
type PendingBatch = { request: SensitiveBatchRequest; plan: BatchPlan;
  expectedDecisionDigest: string; reviewContextDigest: string };
const envelope = (workspaceId: string) => ({ protocolVersion: 1 as const,
  requestId: crypto.randomUUID(), workspaceId });
async function ask<T>(request: CaseRequest, schema: { parse(value: unknown): T }): Promise<T> {
  const answer = await window.caseActions.request(request);
  if (!answer.ok) throw new Error(`${answer.error.message}（${answer.error.code}）`);
  if (!matchesCaseResponse(request, answer)) throw new Error('应答与请求不一致（INVALID_RESPONSE）');
  return schema.parse(answer.result);
}

export function CaseReviewActionsPanel({ workspace, disabled, onBusyChange }: {
  workspace: WorkspaceSummary | null; disabled: boolean; onBusyChange: (busy: boolean) => void;
}): React.JSX.Element {
  const workspaceId = workspace?.workspaceId;
  const currentId = useRef(workspaceId);
  currentId.current = workspaceId;
  const [scan, setScan] = useState<ScanView | null>(null);
  const [resolution, setResolution] = useState<SensitiveResolutionReceipt | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [categoryId, setCategoryId] = useState<string>(SENSITIVE_AMBIGUOUS_CATEGORY_IDS[0]);
  const [assigned, setAssigned] = useState<Record<string, string>>({});
  const [rowId, setRowId] = useState('');
  const [kind, setKind] = useState<'confirm' | 'keep' | 'edit' | 'revoke'>('confirm');
  const [token, setToken] = useState('');
  const [actor, setActor] = useState('');
  const [batchKind, setBatchKind] = useState<'replace' | 'merge'>('replace');
  const [batchMethod, setBatchMethod] = useState<'confirm' | 'token'>('confirm');
  const [axis, setAxis] = useState<'category' | 'document' | 'entity' | 'row' | 'risk'>('category');
  const [values, setValues] = useState<string[]>([]);
  const [batchToken, setBatchToken] = useState('');
  const [pendingBatch, setPendingBatch] = useState<PendingBatch | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const locked = busy || disabled || !workspaceId;
  useEffect(() => { if (pendingBatch) setBatchOpen(true); }, [pendingBatch]);
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);
  useEffect(() => {
    setScan(null); setResolution(null); setSnapshot(null); setAssigned({});
    setRowId(''); setPendingBatch(null); setError(''); setMessage('');
  }, [workspaceId]);

  async function fetchCase(id: string) {
    const read = async <T,>(request: CaseRequest, schema: { parse(value: unknown): T }): Promise<T> => {
      const answer = await readCaseAction(request, (input) => window.caseActions.request(input),
        { isCurrent: () => currentId.current === id });
      if (!answer.ok) throw new Error(`${answer.error.message}（${answer.error.code}）`);
      return schema.parse(answer.result);
    };
    const currentScan = await read({ ...envelope(id), action: 'scan.receipt' }, caseScanReceiptViewSchema);
    if (currentScan.stale || !currentScan.receipt) return { scan: currentScan, resolution: null, snapshot: null };
    const request: CaseRequest = { ...envelope(id), action: 'resolve.receipt' };
    const response = await readCaseAction(request, (input) => window.caseActions.request(input),
      { isCurrent: () => currentId.current === id });
    if (!response.ok && response.error.code === 'SENSITIVE_RESOLUTION_STALE')
      return { scan: currentScan, resolution: null, snapshot: null };
    if (!response.ok) throw new Error(`${response.error.message}（${response.error.code}）`);
    if (!matchesCaseResponse(request, response)) throw new Error('应答与请求不一致（INVALID_RESPONSE）');
    const currentResolution = sensitiveResolutionReceiptSchema.parse(response.result);
    const currentSnapshot = await read({ ...envelope(id), action: 'review.snapshot' }, caseReviewSnapshotSchema);
    return { scan: currentScan, resolution: currentResolution, snapshot: currentSnapshot };
  }
  function showCase(id: string, data: Awaited<ReturnType<typeof fetchCase>>) {
    if (currentId.current !== id) return;
    setScan(data.scan); setResolution(data.resolution); setSnapshot(data.snapshot); setPendingBatch(null);
    setRowId(data.snapshot?.listing.rows[0]?.rowId ?? '');
    if (data.resolution) {
      const initial: Record<string, string> = {};
      for (const finding of data.resolution.documents.flatMap((document) => document.findings)
        .filter((item) => item.categoryId === categoryId))
        initial[finding.mentionId] = finding.entityId ?? `待定-${finding.mentionId}`;
      setAssigned(initial);
    } else setAssigned({});
  }
  async function perform(work: (id: string) => Promise<void>) {
    if (locked || !workspaceId) return;
    setBusy(true); setError(''); setMessage('');
    try { await work(workspaceId); }
    catch (cause) { if (currentId.current === workspaceId)
      setError(cause instanceof Error ? cause.message : '操作失败'); }
    finally { setBusy(false); }
  }
  const load = () => perform(async (id) => showCase(id, await fetchCase(id)));
  const runResolve = () => perform(async (id) => {
    if (!scan?.receipt || scan.stale || resolution) return;
    await ask({ ...envelope(id), action: 'resolve.run',
      scanReceiptDigest: await casePayloadDigest(scan.receipt), clientToken: crypto.randomUUID() },
    sensitiveResolutionReceiptSchema);
    showCase(id, await fetchCase(id));
  });
  const decideGrouping = () => perform(async (id) => {
    if (!resolution) return;
    const decisions = resolutionRestatement(resolution, categoryId, assigned);
    await ask({ ...envelope(id), action: 'resolve.decide', decisions,
      expectedResolutionDigest: await casePayloadDigest(resolution),
      clientToken: crypto.randomUUID() }, sensitiveResolutionReceiptSchema);
    showCase(id, await fetchCase(id));
  });
  const row = snapshot?.listing.rows.find((item) => item.rowId === rowId);
  const entry = snapshot?.decision.entries.find((item) => item.rowId === rowId);
  const decideRow = () => perform(async (id) => {
    if (!snapshot || !entry || !actor.trim()) return;
    await ask({ ...envelope(id), action: 'review.decide', rowId,
      kind, token: kind === 'edit' ? token.trim() : null,
      revokes: kind === 'revoke' ? entry.seq : null, actor: actor.trim(),
      expectedDecisionDigest: decisionTrailDigest(snapshot.decision),
      reviewContextDigest: await reviewContextDigest(snapshot.listing),
      clientToken: crypto.randomUUID() }, { parse: (value: unknown) => value });
    showCase(id, await fetchCase(id));
  });
  const batchOptions = !snapshot ? [] : [...new Set(snapshot.listing.rows.map((item) =>
    axis === 'category' ? item.categoryId : axis === 'document' ? item.documentId
      : axis === 'entity' ? item.entityId : axis === 'row' ? item.rowId : item.risk)
    .filter((item): item is string => item !== null))];
  const planBatch = () => perform(async (id) => {
    if (!snapshot) return;
    const request = sensitiveBatchRequestSchema.parse({ kind: batchKind, method: batchMethod, axis,
      values, token: batchMethod === 'token' ? batchToken.trim() : null });
    const plan = await ask({ ...envelope(id), action: 'batch.plan', ...request }, sensitiveBatchPlanSchema);
    if (currentId.current === id) setPendingBatch({ request, plan,
      expectedDecisionDigest: decisionTrailDigest(snapshot.decision),
      reviewContextDigest: await reviewContextDigest(snapshot.listing) });
  });
  const applyBatch = () => perform(async (id) => {
    if (!pendingBatch || !actor.trim()) return;
    await ask({ ...envelope(id), action: 'batch.apply', ...pendingBatch.request,
      scopeDigest: pendingBatch.plan.scopeDigest, actor: actor.trim(),
      expectedDecisionDigest: pendingBatch.expectedDecisionDigest,
      reviewContextDigest: pendingBatch.reviewContextDigest,
      clientToken: crypto.randomUUID() }, { parse: (value: unknown) => value });
    showCase(id, await fetchCase(id));
  });
  const grouped = resolution?.documents.flatMap((document) => document.findings.map((finding) =>
    ({ ...finding, documentId: document.documentId })))
    .filter((finding) => finding.categoryId === categoryId) ?? [];
  const changeBatch = () => setPendingBatch(null);

  return <section className="import-card" data-case-review-actions
    data-decision-record-count={snapshot?.decision.stats.recordCount ?? -1}
    data-scan-read={scan ? 'true' : 'false'}
    aria-labelledby="case-review-actions-title">
    <div className="import-card-copy"><p className="card-kicker">律师决定</p>
      <h2 id="case-review-actions-title">逐项核对替换建议</h2>
      <p>选择一处建议，确认替换或保留原文。完成后继续核对下方最终预览。</p></div>
    {error ? <p role="alert" className="workspace-error">{error}</p> : null}
    {message ? <p role="status">{message}</p> : null}
    {busy ? <p role="status">正在处理复核操作，请稍候…</p> : null}
    {!workspaceId ? <p role="status">请先打开案件。</p> : <>
      <button type="button" data-review-actions-load disabled={locked} onClick={load}>读取本案复核数据</button>
      {scan?.receipt && !scan.stale && !resolution ? <div><p>识别已有结果，尚无可读取的分组回执。</p>
        <button type="button" disabled={locked} onClick={runResolve} data-resolve-run>生成初始跨文件分组</button></div> : null}
      {scan?.stale ? <p role="alert">识别回执已失效，请返回解析与识别重新运行。</p> : null}
      {resolution ? <>
        <div data-resolution-state={resolution.resolved ? 'resolved' : 'conflict'}>
          <h3>跨文件分组与冲突</h3><p>{resolution.stats.entityCount} 个实体，
            {resolution.stats.conflictCount} 处冲突；{resolution.resolved ? '分组已完成' : '仍需人工分组'}。</p>
          <details className="advanced-tools" data-grouping-tools open={!resolution.resolved}>
          <summary>{resolution.resolved ? '调整跨文件分组（按需操作）' : '处理分组冲突（需完成）'}</summary>
          {resolution.conflicts.map((conflict) => <p key={conflict.conflictId} role="status">
            {conflict.conflictId} · {categoryLabel(conflict.categoryId)} · 涉及 {conflict.mentionIds.join('、')}
          </p>)}
          <label>待编辑类别 <select value={categoryId} disabled={locked} onChange={(event) => {
            const next = event.target.value; setCategoryId(next);
            const initial: Record<string, string> = {};
            for (const finding of resolution.documents.flatMap((document) => document.findings)
              .filter((item) => item.categoryId === next))
              initial[finding.mentionId] = finding.entityId ?? `待定-${finding.mentionId}`;
            setAssigned(initial);
          }}>{SENSITIVE_AMBIGUOUS_CATEGORY_IDS.map((id) => <option key={id} value={id}>{categoryLabel(id)}</option>)}</select></label>
          <table aria-label="跨文件实体分组"><thead><tr><th>材料</th><th>原文</th><th>当前实体</th><th>指定分组</th></tr></thead>
            <tbody>{grouped.map((finding) => <tr key={finding.mentionId}><td title={finding.documentId}>{materialLabel(finding.documentId)}</td>
              <td>{finding.text}</td><td>{finding.entityId ?? '待定'}</td>
              <td><input aria-label={`${finding.mentionId} 分组`} value={assigned[finding.mentionId] ?? ''}
                disabled={locked} onChange={(event) => setAssigned((before) =>
                  ({ ...before, [finding.mentionId]: event.target.value }))} /></td></tr>)}</tbody></table>
          <p>填写相同分组名表示同一实体；每处都要有分组名。写入会重新计算建议代称。</p>
          <button type="button" disabled={locked || grouped.length === 0 || grouped.some((item) => !assigned[item.mentionId])}
            onClick={decideGrouping} data-resolve-decide>确认并重新绑定分组</button>
          </details>
        </div>
        {snapshot ? <>
          <div><h3>确认替换或保留原文</h3>
            <label>复核行 <select data-review-row-select value={rowId} disabled={locked} onChange={(event) => setRowId(event.target.value)}>
              {snapshot.listing.rows.map((item) => <option key={item.rowId} value={item.rowId}>
                {materialLabel(item.documentId)} · {categoryLabel(item.categoryId)} · {item.text} · {riskLabel(item.risk)}</option>)}</select></label>
            {row && entry ? <p>原文：{row.contextBefore}<strong>{row.text}</strong>{row.contextAfter}；
              建议：{row.suggestedToken ?? '无'}；当前决定：{decisionLabel(entry.state)}</p> : null}
            <div className="review-quick-actions" role="group" aria-label="选择复核决定">
              <button type="button" data-review-quick-kind="confirm" aria-pressed={kind === 'confirm'} disabled={locked || !row?.suggestedToken}
                onClick={() => setKind('confirm')}>确认建议替换</button>
              <button type="button" data-review-quick-kind="keep" aria-pressed={kind === 'keep'} disabled={locked}
                onClick={() => setKind('keep')}>保留原文</button>
            </div>
            <details className="advanced-tools" open={kind === 'edit' || kind === 'revoke'}>
            <summary>指定代称或撤销已有决定</summary>
            <label>操作 <select data-review-kind value={kind} disabled={locked} onChange={(event) => setKind(event.target.value as typeof kind)}>
              <option value="confirm">确认建议</option><option value="keep">保留原文</option>
              <option value="edit">指定代称</option><option value="revoke">撤销当前决定</option></select></label>
            {kind === 'edit' ? <label>指定代称 <input data-review-edit-token value={token} disabled={locked}
              onChange={(event) => setToken(event.target.value)} /></label> : null}
            </details>
            <p>本次选择：{kind === 'confirm' ? '确认建议替换' : kind === 'keep' ? '保留原文' : kind === 'edit' ? '指定代称' : '撤销当前决定'}；点击下方按钮后保存。</p>
            <label>操作人标识 <input value={actor} disabled={locked}
              onChange={(event) => setActor(event.target.value)} /></label>
            <button type="button" disabled={locked || !row || !entry || !actor.trim()
              || (kind === 'confirm' && !row.suggestedToken) || (kind === 'revoke' && entry.seq === null)
              || (kind === 'edit' && !token.trim())} onClick={decideRow} data-review-decide>确认并写入这处决定</button>
          </div>
          <details className="advanced-tools" data-batch-tools open={batchOpen} onToggle={(event) => {
            if (busy && !event.currentTarget.open) event.currentTarget.open = true;
            setBatchOpen(event.currentTarget.open);
          }}><summary>批量复核（可选，先查看影响范围）</summary>
            <label>操作 <select value={batchKind} disabled={locked} onChange={(event) => {
              setBatchKind(event.target.value as typeof batchKind); changeBatch(); }}>
              <option value="replace">批量替换</option><option value="merge">合并两个实体</option></select></label>
            <label>方式 <select value={batchMethod} disabled={locked} onChange={(event) => {
              setBatchMethod(event.target.value as typeof batchMethod); changeBatch(); }}>
              <option value="confirm">接受建议代称</option><option value="token">使用指定代称</option></select></label>
            <label>范围轴 <select value={axis} disabled={locked} onChange={(event) => {
              setAxis(event.target.value as typeof axis); setValues([]); changeBatch(); }}>
              <option value="category">类别</option><option value="document">材料</option>
              <option value="entity">实体</option><option value="row">复核行</option>
              <option value="risk">风险</option></select></label>
            <fieldset disabled={locked}><legend>选择影响范围</legend>{batchOptions.map((value) =>
              <label key={value} className="case-choice"><input type="checkbox" checked={values.includes(value)}
                onChange={() => { setValues((before) => before.includes(value)
                  ? before.filter((item) => item !== value) : [...before, value]); changeBatch(); }} />{axis === 'category' ? categoryLabel(value) : axis === 'risk' ? riskLabel(value) : axis === 'document' ? materialLabel(value) : value}</label>)}</fieldset>
            {batchMethod === 'token' ? <label>指定代称 <input value={batchToken} disabled={locked}
              onChange={(event) => { setBatchToken(event.target.value); changeBatch(); }} /></label> : null}
            <button type="button" disabled={locked || values.length === 0} onClick={planBatch}
              data-batch-plan-button>查看批量影响计划</button>
            {pendingBatch ? <div data-batch-plan><p>计划影响 {pendingBatch.plan.affectedCount} 处，
              已生效 {pendingBatch.plan.unchangedCount} 处。</p>
              <ul>{pendingBatch.plan.affected.map((item) => <li key={item.rowId}>
                {item.rowId}：{item.stateBefore} → {item.nextKind} {item.nextToken}</li>)}</ul>
              <button type="button" disabled={locked || !actor.trim()} onClick={applyBatch}
                data-batch-apply>确认并写入批量决定</button></div> : null}
          </details>
        </> : null}
      </> : null}
    </>}
  </section>;
}
