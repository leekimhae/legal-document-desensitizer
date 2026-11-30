import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { caseReviewSnapshotSchema, caseScanReceiptViewSchema, matchesCaseResponse,
  type CaseRequest } from '../../shared/case-contract.ts';
import { sensitiveResolutionReceiptSchema, sensitiveCategoryCatalog, SENSITIVE_AMBIGUOUS_CATEGORY_IDS,
  type SensitiveResolutionReceipt } from '../../shared/sensitive-contract.ts';
import { decisionTrailDigest, sensitiveDecisionViewSchema, type SensitiveDecisionView } from '../../shared/decision-contract.ts';
import { reviewContextDigest } from '../../shared/review-context.ts';
import { matchingDecisionChanges, matchingReviewRows, type DecisionChange } from '../../shared/review-matching.ts';
import { casePayloadDigest } from '../../shared/case-digest.ts';
import { sensitiveBatchPlanSchema, sensitiveBatchRequestSchema,
  type SensitiveBatchRequest } from '../../shared/batch-contract.ts';
import type { WorkspaceSummary } from '../../shared/workspace-contract.ts';
import type { SensitivePreview } from '../../shared/preview-contract.ts';
import { sensitiveManualDraftSchema, type SensitiveManualDraft } from '../../shared/manual-contract.ts';
import { resolutionRestatement } from './review-grouping.ts';
import { loadReviewCase } from './load-review-case.ts';
import { saveReviewDecision } from './save-review-decision.ts';
import { materialLabel } from './shell-model.ts';
import { ReviewHistory, ReviewView } from './ReviewPanel';
import { ReviewComparison, ReviewScopeControl } from './ReviewComparison.tsx';
import { saveManualWords, type AddManualWords } from './save-manual-words.ts';
import type { ManualAnchor } from './manual-selection.ts';
import { applyDecisionReceipt, buildComparison, type ComparisonDocument } from './review-comparison-model.ts';
import { acceptSuggestions, suggestedRows } from './review-suggestions.ts';
import { ReviewEntityMerge, type MergeEntities } from './ReviewEntityMerge.tsx';
import { reviewMergeChoices } from './review-merge-choices.ts';
import { organizationAssociations, type OrganizationAssociation } from './review-organization-associations.ts';

const categoryLabel = (id: string) => sensitiveCategoryCatalog.categories.find((item) => item.id === id)?.label ?? id;
const riskLabel = (risk: string) => ({ 'pending-decision': '待确定归属', unverified: '待人工核验', verified: '规则校验通过' })[risk] ?? risk;
const decisionLabel = (state: string) => ({ undecided: '尚未决定', confirmed: '已确认替换', kept: '已保留原文', edited: '已指定代称', confirm: '确认替换', keep: '保留原文', edit: '指定代称' })[state] ?? state;

type Snapshot = ReturnType<typeof caseReviewSnapshotSchema.parse>;
type ScanView = ReturnType<typeof caseScanReceiptViewSchema.parse>;
type BatchPlan = ReturnType<typeof sensitiveBatchPlanSchema.parse>;
type PendingBatch = { request: SensitiveBatchRequest; plan: BatchPlan;
  expectedDecisionDigest: string; reviewContextDigest: string };
export type ReviewComparisonData = { preview: SensitivePreview; snapshot: Snapshot;
  manual: SensitiveManualDraft; resolution: SensitiveResolutionReceipt };
type ReviewProps = {
  workspace: WorkspaceSummary | null; disabled: boolean; onBusyChange: (busy: boolean) => void;
  renderConfirmation?: (data: ReviewComparisonData | null) => ReactNode;
  advancedTools?: ReactNode; refreshVersion?: number; onManualChanged?: () => void;
};
const envelope = (workspaceId: string) => ({ protocolVersion: 1 as const,
  requestId: crypto.randomUUID(), workspaceId });
async function ask<T>(request: CaseRequest, schema: { parse(value: unknown): T }): Promise<T> {
  const answer = await window.caseActions.request(request);
  if (!answer.ok) throw new Error(`${answer.error.message}（${answer.error.code}）`);
  if (!matchesCaseResponse(request, answer)) throw new Error('应答与请求不一致（INVALID_RESPONSE）');
  return schema.parse(answer.result);
}

export function CaseReviewActionsPanel(props: ReviewProps): React.JSX.Element {
  return <CaseReviewSession key={props.workspace?.workspaceId ?? ''} {...props} />;
}

function CaseReviewSession({ workspace, disabled, onBusyChange, renderConfirmation, advancedTools, refreshVersion = 0, onManualChanged }: ReviewProps): React.JSX.Element {
  const workspaceId = workspace?.workspaceId;
  const currentId = useRef(workspaceId);
  const running = useRef(false);
  const requestedVersion = useRef<number | null>(null);
  const [scan, setScan] = useState<ScanView | null>(null);
  const [resolution, setResolution] = useState<SensitiveResolutionReceipt | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [comparison, setComparison] = useState<(ReviewComparisonData & {documents: ComparisonDocument[]}) | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [sync, setSync] = useState(true);
  const [categoryId, setCategoryId] = useState<string>(SENSITIVE_AMBIGUOUS_CATEGORY_IDS[0]);
  const [assigned, setAssigned] = useState<Record<string, string>>({});
  const [rowId, setRowId] = useState('');
  const [kind, setKind] = useState<'confirm' | 'keep' | 'edit' | 'revoke'>('confirm');
  const [token, setToken] = useState('');
  const [actor, setActor] = useState('律师');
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
  const [manualMessage, setManualMessage] = useState('');
  const locked = busy || disabled || !workspaceId;
  useEffect(() => { if (pendingBatch) setBatchOpen(true); }, [pendingBatch]);
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);
  useEffect(() => {
    currentId.current = workspaceId;
    return () => { currentId.current = undefined; };
  }, [workspaceId]);

  function ensureCurrent(id: string) {
    if (currentId.current !== id) throw new Error('案件已切换，请重新读取。');
  }

  const fetchCase = (id: string) => loadReviewCase(id, () => currentId.current === id);
  function showCase(id: string, data: Awaited<ReturnType<typeof fetchCase>>) {
    if (currentId.current !== id) return;
    setScan(data.scan); setResolution(data.resolution); setSnapshot(data.snapshot); setPendingBatch(null);
    setComparison(data.comparison); setNames(data.names); setError(data.warning);
    setRowId((before) => data.snapshot?.listing.rows.some((item) => item.rowId === before) ? before : data.snapshot?.listing.rows[0]?.rowId ?? '');
    if (data.resolution) {
      const initial: Record<string, string> = {};
      for (const finding of data.resolution.documents.flatMap((document) => document.findings)
        .filter((item) => item.categoryId === categoryId))
        initial[finding.mentionId] = finding.entityId ?? `待定-${finding.mentionId}`;
      setAssigned(initial);
    } else setAssigned({});
  }
  async function perform(work: (id: string) => Promise<void>, recoverAfterWrite = false) {
    if (locked || !workspaceId || running.current) return false;
    running.current = true;
    setBusy(true); setError(''); setMessage(''); setManualMessage('');
    try { await work(workspaceId); return true; }
    catch (cause) {
      if (currentId.current !== workspaceId) return false;
      const reason = cause instanceof Error ? cause.message : '操作失败，请刷新后再试。';
      // A write may already be durable even when its reply was lost. Only read
      // here. The next user action starts from the state returned by Main.
      // Controls stay locked during readback. Keep the form mounted so a
      // rejected token can be corrected without losing the selected words.
      try {
        if (!recoverAfterWrite) throw cause;
        showCase(workspaceId, await fetchCase(workspaceId));
      } catch {
        setScan(null); setResolution(null); setSnapshot(null); setComparison(null); setPendingBatch(null);
      }
      if (currentId.current === workspaceId) setError(reason);
      return false;
    }
    finally { running.current = false; if (currentId.current === workspaceId) setBusy(false); }
  }
  const load = () => perform(async (id) => showCase(id, await fetchCase(id)));
  useEffect(() => {
    if (!workspaceId || locked || running.current || requestedVersion.current === refreshVersion) return;
    let active = true;
    // A cancelled mount (including StrictMode's probe) sends no request.
    queueMicrotask(() => {
      if (!active || currentId.current !== workspaceId || running.current) return;
      requestedVersion.current = refreshVersion;
      void load();
    });
    return () => { active = false; };
  }, [workspaceId, locked, refreshVersion]);
  const runResolve = () => perform(async (id) => {
    if (!scan?.receipt || scan.stale || resolution) return;
    const digest = await casePayloadDigest(scan.receipt);
    ensureCurrent(id);
    await ask({ ...envelope(id), action: 'resolve.run',
      scanReceiptDigest: digest, clientToken: crypto.randomUUID() },
    sensitiveResolutionReceiptSchema);
    showCase(id, await fetchCase(id));
  }, true);
  const decideGrouping = () => perform(async (id) => {
    if (!resolution) return;
    const decisions = resolutionRestatement(resolution, categoryId, assigned);
    const expectedResolutionDigest = await casePayloadDigest(resolution);
    ensureCurrent(id);
    await ask({ ...envelope(id), action: 'resolve.decide', decisions,
      expectedResolutionDigest,
      clientToken: crypto.randomUUID() }, sensitiveResolutionReceiptSchema);
    showCase(id, await fetchCase(id));
  }, true);
  const row = snapshot?.listing.rows.find((item) => item.rowId === rowId);
  const entry = snapshot?.decision.entries.find((item) => item.rowId === rowId);
  const associations = useMemo(() => snapshot ? organizationAssociations(snapshot.listing, snapshot.decision) : new Map<string, OrganizationAssociation>(), [snapshot]);
  // Adopting a pending alias is one new explicit decision, not a new grant to
  // change the already-confirmed full name or any independently decided alias.
  const matchingCount = (target: string) => associations.has(target) ? 1 : snapshot ? matchingReviewRows(snapshot.listing.rows, target).length : 0;
  async function showDecision(id: string, decision: SensitiveDecisionView, expected: DecisionChange[]) {
    ensureCurrent(id);
    const next = comparison && applyDecisionReceipt(comparison, decision, expected, actor.trim());
    if (!comparison || !next) {
      showCase(id, await fetchCase(id));
      return;
    }
    setSnapshot(next.snapshot);
    setComparison({ ...comparison, ...next });
    setPendingBatch(null);
  }
  const decide = (target: string, choice: typeof kind, alias?: string) => perform(async (id) => {
    const targetEntry = snapshot?.decision.entries.find((item) => item.rowId === target);
    if (!snapshot || !targetEntry || !actor.trim()) return;
    const association = choice === 'confirm' ? associations.get(target) : undefined;
    const actualChoice = association ? 'edit' : choice;
    const change = { rowId: target, kind: actualChoice, token: association?.token ?? (choice === 'edit' ? alias?.trim() ?? null : null),
      revokes: choice === 'revoke' ? targetEntry.seq : null };
    const peers = matchingCount(target);
    const matching = sync && peers > 1;
    const expected = matching
      ? matchingDecisionChanges(snapshot.listing.rows, snapshot.decision.entries, target, actualChoice, change.token)
      : [change];
    const context = await reviewContextDigest(snapshot.listing);
    ensureCurrent(id);
    const decision = await saveReviewDecision({ ...envelope(id), action: 'review.decide', ...change, scope: matching ? 'matching' : 'single', actor: actor.trim(),
      expectedDecisionDigest: decisionTrailDigest(snapshot.decision),
      reviewContextDigest: context,
      clientToken: crypto.randomUUID() }, input => window.caseActions.request(input), () => currentId.current === id);
    if (expected.length) await showDecision(id, decision, expected);
    else if (decisionTrailDigest(decision) !== decisionTrailDigest(snapshot.decision)) showCase(id, await fetchCase(id));
    if (currentId.current === id) setMessage(matching
      ? (expected.length ? `已同步处理全案 ${peers} 处，本次更新 ${expected.length} 处。` : `全案 ${peers} 处已全部一致。`)
      : '已保存这处决定。');
  }, true);
  const decideRow = () => decide(rowId, kind, token);
  async function showManual(id: string, manual: SensitiveManualDraft) {
    ensureCurrent(id);
    const documents = comparison && buildComparison(comparison.preview, comparison.snapshot, manual);
    if (comparison && documents) setComparison({ ...comparison, manual, documents });
    else showCase(id, await fetchCase(id));
    setPendingBatch(null);
  }
  const addManual: AddManualWords = async (items, token, documents) => {
    let added: ManualAnchor | null = null;
    let succeededTexts: string[] = [];
    await perform(async id => {
      const result = await saveManualWords(items, token, { workspaceId: id, actor: actor.trim(), documents,
        send: input => window.caseActions.request(input), isCurrent: () => currentId.current === id });
      ensureCurrent(id);
      try {
        if (result.readBack) showCase(id, await fetchCase(id));
        else if (result.draft) await showManual(id, result.draft);
        ensureCurrent(id);
        added = result.firstAdded;
        succeededTexts = result.succeededTexts;
      } finally {
        if (currentId.current === id) {
          if (!result.firstAdded && items.length === 1 && !result.readBack) setError(result.message);
          else setManualMessage(result.message);
          if (result.writeAttempted) onManualChanged?.();
        }
      }
    }, true);
    return { anchor: added, succeededTexts };
  };
  const changeManual = (ruleId: string, mode?: 'keep' | 'restore') => perform(async id => {
    try {
      const manual = await ask({ ...envelope(id), action: 'manual.revoke', ruleId, ...(mode ? { mode } : {}),
        actor: actor.trim(), clientToken: crypto.randomUUID() }, sensitiveManualDraftSchema);
      await showManual(id, manual);
      setMessage(mode === 'keep' ? '这条规则的所有位置已保留原文。' :
        mode === 'restore' ? '这条规则的所有位置已恢复替换。' : '已撤销这条人工规则。');
    } finally { if (currentId.current === id) onManualChanged?.(); }
  }, true);
  const suggestions = useMemo(() => snapshot ? suggestedRows(snapshot.listing, snapshot.decision) : [], [snapshot]);
  const mergeChoices = useMemo(() => snapshot ? reviewMergeChoices(snapshot.listing, snapshot.decision) : [], [snapshot]);
  const mergeEntities: MergeEntities = (values, token) => perform(async id => {
    if (!snapshot) throw new Error('请先刷新本案复核数据。');
    const request = sensitiveBatchRequestSchema.parse({ kind: 'merge', method: 'token', axis: 'entity', values, token });
    const context = await reviewContextDigest(snapshot.listing);
    ensureCurrent(id);
    const plan = await ask({ ...envelope(id), action: 'batch.plan', ...request }, sensitiveBatchPlanSchema);
    ensureCurrent(id);
    if (plan.affectedCount) {
      const decision = await ask({ ...envelope(id), action: 'batch.apply', ...request, scopeDigest: plan.scopeDigest,
        expectedDecisionDigest: decisionTrailDigest(snapshot.decision), reviewContextDigest: context,
        actor: actor.trim(), clientToken: crypto.randomUUID() }, sensitiveDecisionViewSchema);
      await showDecision(id, decision, plan.affected.map(item => ({ rowId: item.rowId, kind: 'edit',
        token: item.nextToken, revokes: null })));
    }
    ensureCurrent(id);
    setMessage(`全案 ${plan.selectedCount} 处已统一为 ${token}。`);
  }, true);
  const replaceAll = () => perform(async (id) => {
    if (!snapshot || !comparison || !actor.trim() || !suggestions.length) return;
    const context = await reviewContextDigest(snapshot.listing);
    const decision = await acceptSuggestions(suggestions, snapshot.decision, {
      plan: (selection) => {
        ensureCurrent(id);
        return ask({ ...envelope(id), action: 'batch.plan', ...selection }, sensitiveBatchPlanSchema);
      },
      apply: (selection, scopeDigest, expectedDecisionDigest) => {
        ensureCurrent(id);
        return ask({ ...envelope(id), action: 'batch.apply', ...selection, scopeDigest, expectedDecisionDigest,
          reviewContextDigest: context, actor: actor.trim(), clientToken: crypto.randomUUID() }, sensitiveDecisionViewSchema);
      },
    });
    await showDecision(id, decision, suggestions.map(item => ({ rowId: item.rowId,
      kind: item.organizationAssociation ? 'edit' : 'confirm', token: item.organizationAssociation?.token ?? null, revokes: null })));
    if (currentId.current === id) setMessage(`已采用 ${suggestions.length} 处建议替换。`);
  }, true);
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
    const decision = await ask({ ...envelope(id), action: 'batch.apply', ...pendingBatch.request,
      scopeDigest: pendingBatch.plan.scopeDigest, actor: actor.trim(),
      expectedDecisionDigest: pendingBatch.expectedDecisionDigest,
      reviewContextDigest: pendingBatch.reviewContextDigest,
      clientToken: crypto.randomUUID() }, sensitiveDecisionViewSchema);
    await showDecision(id, decision, pendingBatch.plan.affected.map(item => ({ rowId: item.rowId, kind: item.nextKind,
      token: item.nextKind === 'edit' ? item.nextToken : null, revokes: null })));
  }, true);
  const grouped = resolution?.documents.flatMap((document) => document.findings.map((finding) =>
    ({ ...finding, documentId: document.documentId })))
    .filter((finding) => finding.categoryId === categoryId) ?? [];
  const changeBatch = () => setPendingBatch(null);

  const waitingForRefresh = requestedVersion.current !== refreshVersion;
  return <section className="review-workbench" data-case-review-actions data-panel="review"
    data-busy={busy || Boolean(workspaceId && waitingForRefresh)} aria-busy={busy}
    data-decision-record-count={snapshot?.decision.stats.recordCount ?? -1}
    data-scan-read={scan ? 'true' : 'false'}
    aria-labelledby="case-review-actions-title">
    <div className="review-workbench-heading">
      <h2 id="case-review-actions-title">原文与脱敏件对照</h2>
      {snapshot ? <ReviewView summaryOnly blocked="" read={{ kind: 'read', view: snapshot.decision, listing: snapshot.listing }} /> : null}
      {comparison ? <button type="button" className="review-refresh" data-review-actions-load disabled={locked} onClick={load}>刷新对照</button> : null}
    </div>
    {error ? <p role="alert" className="workspace-error">{error}</p> : null}
    {busy || (workspaceId && waitingForRefresh) ? <p role="status">{snapshot ? '正在更新复核结果…' : '正在读取复核结果…'}</p> : null}
    {!workspaceId ? <p role="status">请先打开案件。</p> : <>
      {scan?.receipt && !scan.stale && !resolution ? <div className="review-empty"><p>材料已识别，生成替换建议后即可查看对照。</p>
        <button type="button" disabled={locked} onClick={runResolve} data-resolve-run>生成替换建议</button></div> : null}
      {scan?.stale || (scan && !scan.receipt) ? <p role="status"><a href="#recognize">返回自动解析</a>，{scan.stale ? '重新识别本案材料。' : '先识别本案材料。'}</p> : null}
      {error && !comparison ? <button type="button" data-review-actions-load disabled={locked} onClick={load}>重新读取对照</button> : null}
      {resolution && !resolution.resolved ? <p className="review-attention">有同名内容需要区分。<button type="button" disabled={locked}
        onClick={() => setAdvancedOpen(true)}>核对分组</button></p> : null}
      {comparison ? <ReviewComparison {...comparison} documentLabels={names} disabled={locked || waitingForRefresh || !actor.trim()}
        entityMerge={<ReviewEntityMerge choices={mergeChoices} onMerge={mergeEntities} disabled={locked || waitingForRefresh || !actor.trim()} />}
        onDecide={decide} scope={{ matchingCount, sync, setSync }} onAdd={addManual} onRule={changeManual} /> : null}
      {message ? <p role="status">{message}</p> : null}
      {manualMessage ? <p role="status" data-review-manual-result>{manualMessage}</p> : null}
      <div className="review-main-actions">
        {comparison ? <button type="button" className="secondary-button" data-review-accept-all
          disabled={locked || waitingForRefresh || !actor.trim() || !suggestions.length} onClick={replaceAll}>全部采用建议替换{suggestions.length ? `（${suggestions.length} 处）` : ''}</button> : null}
        {renderConfirmation?.(busy || waitingForRefresh || comparison?.documents.some(doc => doc.overlap) ? null : comparison)}
      </div>
      <details className="advanced-tools" data-advanced-review open={advancedOpen}
        onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}>
      <summary>高级复核与补充工具</summary>
      {!error && !comparison ? <button type="button" data-review-actions-load disabled={locked} onClick={load}>刷新本案复核数据</button> : null}
      <label>操作人标识 <input value={actor} disabled={locked} maxLength={64} onChange={(event) => setActor(event.target.value)}
        onBlur={() => { if (!actor.trim()) setActor('律师'); }} /></label>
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
            <tbody>{grouped.map((finding) => <tr key={finding.mentionId}><td title={finding.documentId}>{names[finding.documentId] ?? materialLabel(finding.documentId)}</td>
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
                {names[item.documentId] ?? materialLabel(item.documentId)} · {categoryLabel(item.categoryId)} · {item.text} · {riskLabel(item.risk)}</option>)}</select></label>
            {row && entry ? <p>原文：{row.contextBefore}<strong>{row.text}</strong>{row.contextAfter}；
              建议：{associations.get(row.rowId)?.token ?? row.suggestedToken ?? '无'}；当前决定：{decisionLabel(entry.state)}
              {associations.has(row.rowId) ? `；已关联本案已确认企业「${associations.get(row.rowId)!.fullName}」，此简称仍待人工确认，采用建议仅处理这处。` : ''}</p> : null}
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
            <ReviewScopeControl count={matchingCount(rowId)} sync={sync} setSync={setSync} disabled={locked} />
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
              <option value="replace">批量替换</option><option value="merge">合并同名实体</option></select></label>
            <label>方式 <select value={batchMethod} disabled={locked} onChange={(event) => {
              setBatchMethod(event.target.value as typeof batchMethod); changeBatch(); }}>
              <option value="confirm">接受规则建议代称（不含关联建议）</option><option value="token">使用指定代称</option></select></label>
            <label>范围轴 <select value={axis} disabled={locked} onChange={(event) => {
              setAxis(event.target.value as typeof axis); setValues([]); changeBatch(); }}>
              <option value="category">类别</option><option value="document">材料</option>
              <option value="entity">实体</option><option value="row">复核行</option>
              <option value="risk">风险</option></select></label>
            <fieldset disabled={locked}><legend>选择影响范围</legend>{batchOptions.map((value) =>
              <label key={value} className="case-choice"><input type="checkbox" checked={values.includes(value)}
                onChange={() => { setValues((before) => before.includes(value)
                  ? before.filter((item) => item !== value) : [...before, value]); changeBatch(); }} />{axis === 'category' ? categoryLabel(value) : axis === 'risk' ? riskLabel(value) : axis === 'document' ? names[value] ?? materialLabel(value) : value}</label>)}</fieldset>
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
          <ReviewHistory view={snapshot.decision} />
        </> : null}
      </> : null}
      {advancedTools}
      </details>
    </>}
  </section>;
}
