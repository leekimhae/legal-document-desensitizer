import { useEffect, useRef, useState } from 'react';
import { casePolicyViewSchema, casePolicyWriteSchema, caseScanReceiptViewSchema,
  matchesCaseResponse, type CaseRequest } from '../../shared/case-contract.ts';
import { sensitiveCategoryCatalogSchema, type SensitiveCategoryCatalog } from '../../shared/sensitive-contract.ts';
import type { WorkspaceSummary } from '../../shared/workspace-contract.ts';
import { matchesWorkspaceResponse, workspaceResponseSchema } from '../../shared/workspace-contract.ts';
import { noteWorkspaceRequestStarted, noteWorkspaceRequestFinished } from './workspace-inflight.ts';
import { loadDismissedParsingMaterials } from './parsing-dismissed.ts';

type PolicyView = ReturnType<typeof casePolicyViewSchema.parse>;
type ScanView = ReturnType<typeof caseScanReceiptViewSchema.parse>;
const envelope = (workspaceId: string) => ({ protocolVersion: 1 as const,
  requestId: crypto.randomUUID(), workspaceId });

async function ask<T>(request: CaseRequest, schema: { parse(value: unknown): T }): Promise<T> {
  const answer = await window.caseActions.request(request);
  if (!answer.ok) throw new Error(`${answer.error.message}（${answer.error.code}）`);
  if (!matchesCaseResponse(request, answer)) throw new Error('应答与请求不一致（INVALID_RESPONSE）');
  return schema.parse(answer.result);
}

/** Lawyer controlled category selection and recognition. No processing starts on mount. */
export function CaseRecognitionPanel({ workspace, disabled, onBusyChange }: {
  workspace: WorkspaceSummary | null; disabled: boolean; onBusyChange: (busy: boolean) => void;
}): React.JSX.Element {
  const [catalog, setCatalog] = useState<SensitiveCategoryCatalog | null>(null);
  const [policy, setPolicy] = useState<PolicyView | null>(null);
  const [scan, setScan] = useState<ScanView | null>(null);
  const [docNames, setDocNames] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const workspaceId = workspace?.workspaceId;
  const currentId = useRef(workspaceId);
  currentId.current = workspaceId;
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);
  useEffect(() => { setCatalog(null); setPolicy(null); setScan(null); setDocNames({}); setSelected([]); setError(''); }, [workspaceId]);
  const locked = busy || disabled || !workspaceId;
  const policyChanged = !!policy && JSON.stringify(selected) !== JSON.stringify(policy.policy.enabled);

  async function perform(work: (id: string) => Promise<void>) {
    if (locked || !workspaceId) return;
    setBusy(true); setError('');
    try { await work(workspaceId); }
    catch (cause) { if (currentId.current === workspaceId)
      setError(cause instanceof Error ? cause.message : '操作失败'); }
    finally { setBusy(false); }
  }
  const load = () => perform(async (id) => {
    const categories = await ask({ protocolVersion: 1, requestId: crypto.randomUUID(),
      action: 'policy.catalog' }, sensitiveCategoryCatalogSchema);
    const currentPolicy = await ask({ ...envelope(id), action: 'policy.get' }, casePolicyViewSchema);
    const currentScan = await ask({ ...envelope(id), action: 'scan.receipt' }, caseScanReceiptViewSchema);
    const names: Record<string, string> = {};
    const input = { protocolVersion: 1 as const, requestId: crypto.randomUUID(), action: 'list-imports' as const };
    noteWorkspaceRequestStarted(input.requestId);
    try {
      const parsed = workspaceResponseSchema.safeParse(await window.caseWorkspace.request(input));
      if (!parsed.success || !matchesWorkspaceResponse(input, parsed.data) || !parsed.data.ok
          || parsed.data.workspace?.workspaceId !== id || !parsed.data.imports)
        throw new Error('材料名称读取失败，请刷新后再核对识别建议。');
      for (const doc of parsed.data.imports.documents) names[doc.materialId] = doc.name;
    } finally { noteWorkspaceRequestFinished(input.requestId); }
    if (currentId.current === id) {
      setCatalog(categories); setPolicy(currentPolicy); setScan(currentScan); setDocNames(names);
      setSelected(currentPolicy.policy.enabled);
    }
  });
  const savePolicy = () => perform(async (id) => {
    if (!policy || !catalog || selected.length === 0) return;
    const enabled = catalog.categories.map((item) => item.id).filter((item) => selected.includes(item));
    await ask({ ...envelope(id), action: 'policy.set', expectedPolicyDigest: policy.policyDigest,
      policy: { policyVersion: catalog.policyVersion, enabled }, clientToken: crypto.randomUUID() },
    casePolicyWriteSchema);
    const next = await ask({ ...envelope(id), action: 'policy.get' }, casePolicyViewSchema);
    const currentScan = await ask({ ...envelope(id), action: 'scan.receipt' }, caseScanReceiptViewSchema);
    if (currentId.current === id) { setPolicy(next); setScan(currentScan); setSelected(next.policy.enabled); }
  });
  const runScan = () => perform(async (id) => {
    if (!policy || policyChanged) return;
    const dismissed = loadDismissedParsingMaterials(id);
    let materialIds: string[] | undefined;
    if (dismissed.size > 0) {
      const rawImports = await window.caseWorkspace.request({
        protocolVersion: 1, requestId: crypto.randomUUID(), action: 'list-imports',
      });
      const parsedImports = workspaceResponseSchema.safeParse(rawImports);
      if (parsedImports.success && parsedImports.data.ok && parsedImports.data.imports) {
        const included = parsedImports.data.imports.documents
          .map((doc) => doc.materialId)
          .filter((materialId) => !dismissed.has(materialId));
        if (included.length === 0) {
          throw new Error('所有材料均已移出解析列表，请先恢复至少一份材料后再运行识别。');
        }
        materialIds = included;
      }
    }
    await ask({ ...envelope(id), action: 'scan.run', policyDigest: policy.policyDigest,
      ...(materialIds ? { materialIds } : {}),
      // Main's path grant lasts timeout + 60 seconds and is capped at 900 seconds.
      timeoutMs: 600_000, clientToken: crypto.randomUUID() },
    { parse: (value: unknown) => value });
    const currentScan = await ask({ ...envelope(id), action: 'scan.receipt' }, caseScanReceiptViewSchema);
    if (currentId.current === id) setScan(currentScan);
  });

  return <section className="import-card" data-case-recognition aria-labelledby="case-recognition-title">
    <div className="import-card-copy"><p className="card-kicker">敏感信息识别</p>
      <h2 id="case-recognition-title">选择识别类别</h2>
      <p>勾选需识别的类别后运行本案扫描。</p></div>
    {error ? <p role="alert" className="workspace-error">{error}</p> : null}
    {!workspaceId ? <p role="status">请先打开案件。</p> : !catalog || !policy
      ? <button type="button" className="secondary-button" disabled={locked} onClick={load} data-case-recognition-load>读取类别与识别状态</button>
      : <>
        <fieldset disabled={locked}><legend>敏感信息类别</legend>
          {catalog.categories.map((item) => <label key={item.id} className="case-choice" data-category-id={item.id} title={item.description}>
            <input type="checkbox" checked={selected.includes(item.id)} onChange={() => setSelected((before) =>
              before.includes(item.id) ? before.filter((id) => id !== item.id)
                : catalog.categories.map((entry) => entry.id).filter((id) => before.includes(id) || id === item.id))} />
            {item.label}</label>)}</fieldset>
        <div className="case-actions"><button type="button" className="secondary-button" disabled={locked || !policyChanged || selected.length === 0}
          onClick={savePolicy} data-case-policy-save>保存类别</button>
          <button type="button" className="primary-button" disabled={locked || policyChanged} onClick={runScan}
            data-case-scan-run>运行识别</button>
          <button type="button" className="secondary-button" disabled={locked} onClick={load}>刷新</button></div>
        {policyChanged ? <p role="status">类别已改动，请先保存后再运行识别。</p> : null}
        {scan?.receipt ? <div data-scan-state={scan.stale ? 'stale' : 'current'}>
          <p role="status">{scan.stale ? '识别回执已失效，请重新运行识别。' :
            `当前识别：${scan.receipt.documents.length} 份材料，${scan.receipt.documents.flatMap((document) => document.findings).length} 处建议。`}</p>
          {!scan.stale ? <table aria-label="识别建议"><thead><tr><th>材料</th><th>类别</th><th>原文</th><th>建议代称</th><th>证据</th></tr></thead>
            <tbody>{scan.receipt.documents.flatMap((document) => document.findings.map((finding) => {
              const catLabel = catalog.categories.find((c) => c.id === finding.categoryId)?.label ?? '未知类别';
              return <tr key={`${document.documentId}-${finding.start}`}><td>{docNames[document.documentId] ?? '材料（名称未读取）'}</td>
                <td>{catLabel}</td><td>{finding.text}</td><td>{finding.suggestedToken}</td>
                <td>{finding.variant === 'org-declared-alias' ? '本案明确简称声明（待复核）' :
                   finding.categoryId === 'id_card' && !finding.verified &&
                      (finding.evidence.fold === 'ocr' || /[OolIiSsZz]/u.test(finding.text))
                     ? 'OCR 疑似证号（低置信候选，需人工核对）' : finding.verified ? '规则校验通过（待复核）' : '待人工核对'}</td></tr>;
            }))}</tbody></table> : null}</div>
          : <p role="status">本案还没有识别回执。</p>}
      </>}
  </section>;
}
