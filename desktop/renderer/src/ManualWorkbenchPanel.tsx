import { useEffect, useRef, useState } from 'react';
import { matchesCaseResponse, type CaseRequest } from '../../shared/case-contract.ts';
import { SENSITIVE_MANUAL_SCOPES, SENSITIVE_MANUAL_SCOPE_LABELS,
  sensitiveManualDraftSchema, sensitiveManualPlanSchema, type SensitiveManualDraft,
  type SensitiveManualPlan, type SensitiveManualScope } from '../../shared/manual-contract.ts';
import { sensitiveCategoryIdSchema } from '../../shared/sensitive-contract.ts';
import { sensitivePreviewSchema, type SensitivePreview } from '../../shared/preview-contract.ts';
import type { WorkspaceSummary } from '../../shared/workspace-contract.ts';
import { ManualRulePanel } from './ManualRulePanel';
import { manualSelectionOffsets } from './manual-selection';

type Selection = { documentId: string; start: number; end: number };
const envelope = (workspaceId: string) => ({ protocolVersion: 1 as const,
  requestId: crypto.randomUUID(), workspaceId });

async function ask<T>(request: CaseRequest, parse: { parse(value: unknown): T }): Promise<T> {
  const answer = await window.caseActions.request(request);
  if (!answer.ok) throw new Error(`${answer.error.message}（${answer.error.code}）`);
  if (!matchesCaseResponse(request, answer))
    throw new Error('应答与请求不一致（INVALID_RESPONSE）');
  return parse.parse(answer.result);
}

export function ManualWorkbenchPanel({ workspace, disabled, onBusyChange, onChanged }: {
  workspace: WorkspaceSummary | null; disabled: boolean; onBusyChange: (busy: boolean) => void;
  onChanged?: () => void;
}): React.JSX.Element {
  const [preview, setPreview] = useState<SensitivePreview | null>(null);
  const [draft, setDraft] = useState<SensitiveManualDraft | null>(null);
  const [plan, setPlan] = useState<SensitiveManualPlan | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [documentId, setDocumentId] = useState('');
  const [categoryId, setCategoryId] = useState<string>(sensitiveCategoryIdSchema.options[0]);
  const [scope, setScope] = useState<SensitiveManualScope>(SENSITIVE_MANUAL_SCOPES[0]);
  const [token, setToken] = useState('');
  const [actor, setActor] = useState('律师');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  const workspaceId = workspace?.workspaceId;
  const currentWorkspaceId = useRef(workspaceId);
  currentWorkspaceId.current = workspaceId;
  useEffect(() => {
    setPreview(null); setDraft(null); setPlan(null); setSelection(null); setDocumentId(''); setError('');
  }, [workspaceId]);

  const current = preview?.documents.find((document) => document.documentId === documentId);
  const invalidSelection = !selection || selection.documentId !== documentId || selection.end <= selection.start;
  const locked = busy || disabled || !workspaceId;
  const requestFields = () => ({ documentId, start: selection!.start, end: selection!.end,
    categoryId: categoryId as typeof sensitiveCategoryIdSchema.options[number], scope, token: token || null });

  async function perform(work: () => Promise<void>, changesRules = false) {
    if (locked) return;
    setBusy(true); setError('');
    try { await work(); }
    catch (failure) {
      setError(failure instanceof Error ? failure.message : '操作失败');
      if (changesRules) { setPlan(null); setSelection(null); setDraft(null); }
    } finally {
      // A lost write reply can follow a committed change. Re-read before the
      // comparison can be confirmed, without repeating the write.
      if (changesRules) onChanged?.();
      setBusy(false);
    }
  }

  const load = () => perform(async () => {
    if (!workspaceId) return;
    const currentDraft = await ask({ ...envelope(workspaceId), action: 'manual.state' }, sensitiveManualDraftSchema);
    const currentPreview = await ask({ ...envelope(workspaceId), action: 'review.preview', layout: 'full' },
      sensitivePreviewSchema);
    if (currentWorkspaceId.current === workspaceId) {
      setDraft(currentDraft); setPreview(currentPreview);
      setDocumentId(currentPreview.documents[0]?.documentId ?? '');
    }
  });

  const planSelection = () => perform(async () => {
    if (!workspaceId || invalidSelection) return;
    setPlan(await ask({ ...envelope(workspaceId), action: 'manual.plan', ...requestFields() },
      sensitiveManualPlanSchema));
  });
  const apply = () => perform(async () => {
    if (!workspaceId || !plan || !actor.trim()) return;
    setDraft(await ask({ ...envelope(workspaceId), action: 'manual.apply', ...requestFields(),
      scopeDigest: plan.planDigest, actor: actor.trim(), clientToken: crypto.randomUUID() },
    sensitiveManualDraftSchema));
    setPlan(null); setSelection(null);
  }, true);
  const revoke = (ruleId: string) => perform(async () => {
    if (!workspaceId || !actor.trim()) return;
    setDraft(await ask({ ...envelope(workspaceId), action: 'manual.revoke', ruleId,
      actor: actor.trim(), clientToken: crypto.randomUUID() }, sensitiveManualDraftSchema));
    setPlan(null);
  }, true);

  return <section className="import-card" aria-labelledby="manual-workbench-title" data-manual-workbench>
    <div className="import-card-copy">
      <p className="card-kicker">人工选词</p>
      <h2 id="manual-workbench-title">选择原文并先看影响范围</h2>
      <p>规则会写入本案件的审计日记。发布仍需完成全部复核与安全检查。</p>
    </div>
    {error ? <p role="alert" className="workspace-error">{error}</p> : null}
    {preview && draft ? <>
      <label>材料 <select value={documentId} disabled={locked} onChange={(event) => {
        setDocumentId(event.target.value); setSelection(null); setPlan(null);
      }}>{preview.documents.map((document) => <option key={document.documentId} value={document.documentId}>
        {document.documentId}</option>)}</select></label>
      <label>原文选区 <textarea readOnly value={current?.source.text ?? ''} disabled={locked}
        onSelect={(event) => { const field = event.currentTarget;
          try { setSelection({ documentId,
            ...manualSelectionOffsets(field.value, field.selectionStart, field.selectionEnd) });
            setError(''); }
          catch { setSelection(null); setError('选区边界不能落在 Unicode 字符内部。'); }
          setPlan(null); }} /></label>
      <p role="status">{selection && selection.documentId === documentId
        ? `已选 ${selection.start}–${selection.end}` : '请在原文框中选中要替换的文字。'}</p>
      <label>类别 <select value={categoryId} disabled={locked} onChange={(event) => {
        setCategoryId(event.target.value); setPlan(null);
      }}>{sensitiveCategoryIdSchema.options.map((id) => <option key={id} value={id}>{id}</option>)}</select></label>
      <label>范围 <select value={scope} disabled={locked} onChange={(event) => {
        setScope(event.target.value as SensitiveManualScope); setPlan(null);
      }}>{SENSITIVE_MANUAL_SCOPES.map((value) => <option key={value} value={value}>
        {SENSITIVE_MANUAL_SCOPE_LABELS[value]}</option>)}</select></label>
      <label>指定代称（可留空使用建议）<input value={token} disabled={locked} onChange={(event) => {
        setToken(event.target.value); setPlan(null);
      }} /></label>
      <label>操作人标识 <input value={actor} disabled={locked} onChange={(event) => setActor(event.target.value)} /></label>
      <div><button type="button" disabled={locked || invalidSelection} onClick={planSelection}>查看影响范围</button>
        <button type="button" disabled={locked || !plan || !actor.trim()} onClick={apply}>确认并写入规则</button></div>
      <ManualRulePanel plan={plan} draft={draft} disabled={locked || !actor.trim()} onRevoke={revoke} />
    </> : workspaceId ? <div><button type="button" data-manual-load disabled={locked} onClick={load}>
      {busy ? '正在读取本案材料与规则…' : '读取人工规则与原文'}</button></div>
      : <p role="status">请先打开案件。</p>}
  </section>;
}
