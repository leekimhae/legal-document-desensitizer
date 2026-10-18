import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import type { CaseRequest } from '../../shared/case-contract.ts';
import { reviewReadinessSchema } from '../../shared/review-readiness-contract.ts';
import { workspaceResponseSchema, type WorkspaceSummary }
  from '../../shared/workspace-contract.ts';
import { readCaseAction } from './case-read-retry.ts';
import { publishedMaterialPath, publicationStatusLabel,
  type PublicationObservation } from './publication-view.ts';
import { MappingVaultPanel } from './MappingVaultPanel.tsx';
import './release.css';

// Preload validates the complete release:v1 contract, including action/response
// pairing. This renderer projection reads only fields it displays, so the Node
// publish contracts (which use Buffer and process) never enter the web bundle.
const pointer = z.object({ releaseId: z.string().uuid(), manifestSha256: z.string() });
const planView = z.object({ publishable: z.boolean(), releaseId: z.string().uuid().nullable(),
  planDigest: z.string().nullable(), blockers: z.array(z.string()) });
const statusView = z.object({ current: pointer.nullable(), versions: z.array(z.string().uuid()),
  signing: z.object({ releaseId: z.string().uuid(), manifestSha256: z.string(),
    safetyReportDigest: z.string() }).nullable().optional(),
  unclaimed: z.array(z.string().uuid()), issues: z.array(z.string()) });
const signedView = z.object({ releaseId: z.string().uuid(), manifestSha256: z.string(),
  safetyReportDigest: z.string(), reviewer: z.string(), signedAt: z.string(), recordDigest: z.string() });
const publishedView = z.object({ current: pointer });
const rollbackView = z.object({ current: pointer, previousReleaseId: z.string().uuid().nullable() });
const recoverView = z.object({ pointerRepaired: z.boolean() });
const grantView = z.object({ grantId: z.string().uuid(), releaseId: z.string().uuid(),
  ttlMs: z.number().int().positive() });
const readView = z.union([z.object({ text: z.string() }), z.object({
  material: z.object({ heading: z.string().nullable(), paragraphs: z.array(z.string()) }),
  headingOrigin: z.enum(['markdown', 'first-paragraph', 'none']),
}).refine(({ material, headingOrigin }) => headingOrigin === 'first-paragraph'
  ? material.paragraphs.length > 0 && material.heading === material.paragraphs[0]
  : headingOrigin === 'none' ? material.heading === null && material.paragraphs.length === 0
  : material.heading !== null)]);
const revokeView = z.object({ revoked: z.literal(true) });
const recoveryWarningView = z.object({ warningSha256: z.string(), warningText: z.string(),
  facts: z.array(z.string()).length(5), recordCount: z.number(), valueCount: z.number() });
const recoveryGrantView = z.object({ grantId: z.string(), warningSha256: z.string() });
const recoveryRunView = z.object({ recordCount: z.number(), valueCount: z.number(),
  target: z.string(), operationId: z.string().uuid(), containerSha256: z.string() });
const auditReadView = z.object({ entries: z.array(z.object({ occurredAt: z.string(), actor: z.string(),
  action: z.string(), outcome: z.string(), recordCount: z.number().nullable(), entryDigest: z.string() })),
  total: z.number(), truncated: z.boolean() });
const auditVerifyView = z.object({ ok: z.boolean(), claims: z.object({ tokens: z.boolean().nullable(),
  envelope: z.boolean().nullable(), binding: z.boolean().nullable() }), issues: z.array(z.string()) });
const responseView = z.discriminatedUnion('ok', [
  z.object({ requestId: z.string().uuid(), ok: z.literal(true), result: z.unknown() }),
  z.object({ requestId: z.string().uuid(), ok: z.literal(false),
    operationId:z.string().uuid().optional(),
    error: z.object({ code: z.string(), message: z.string(),
      blockers: z.array(z.string()).optional() }) }),
]);
type Status = z.infer<typeof statusView>;
type Plan = z.infer<typeof planView>;
type Readiness = ReturnType<typeof reviewReadinessSchema.parse>;
type Grant = z.infer<typeof grantView> & { expiresAt: number };
type ReadResult = z.infer<typeof readView>;
type Tab = 'publish' | 'sign' | 'access' | 'recover';

const envelope = (workspaceId: string) => ({ protocolVersion: 1 as const,
  requestId: crypto.randomUUID(), workspaceId });

export async function ask<T>(request: { requestId: string; action: string; [key: string]: unknown },
  schema: { parse(value: unknown): T }): Promise<T> {
  const retryable = request.action === 'release.plan' || request.action === 'release.status';
  for (let attempt = 0; attempt < (retryable ? 4 : 1); attempt += 1) {
    const current = attempt ? { ...request, requestId: crypto.randomUUID() } : request;
    const answer = responseView.parse(await window.caseRelease.request(current));
    if (answer.requestId !== current.requestId)
      throw new Error('应答与请求不一致（INVALID_RESPONSE）');
    if (answer.ok) return schema.parse(answer.result);
    if (!retryable || answer.error.code !== 'BUSY' || attempt === 3)
      throw Object.assign(new Error(`${answer.error.message}（${answer.error.code}）${answer.error.blockers?.length
        ? `；阻断项：${answer.error.blockers.join('、')}` : ''}${answer.operationId?`；操作编号：${answer.operationId}`:''}`), { code: answer.error.code });
    await new Promise((done) => setTimeout(done, 500 * (attempt + 1)));
  }
  throw new Error('不可达的发布读取状态');
}

async function readReadiness(workspaceId: string): Promise<Readiness> {
  const request: CaseRequest = { ...envelope(workspaceId), action: 'review.readiness',
    expectedPreviewDigest: null };
  const answer = await readCaseAction(request, (input) => window.caseActions.request(input));
  if (!answer.ok) throw new Error(`${answer.error.message}（${answer.error.code}）`);
  return reviewReadinessSchema.parse(answer.result);
}

export function ReleasePanel({ workspace, disabled, onBusyChange }: {
  workspace: WorkspaceSummary | null; disabled: boolean; onBusyChange: (busy: boolean) => void;
}): React.JSX.Element {
  const workspaceId = workspace?.workspaceId;
  const current = useRef(workspaceId);
  current.current = workspaceId;
  const running = useRef(false);
  const readEpoch = useRef(0);
  const [busy, setBusy] = useState(false);
  const [mappingBusy, setMappingBusy] = useState(false);
  const [tab, setTab] = useState<Tab>('publish');
  const [status, setStatus] = useState<Status | null>(null);
  const [observation, setObservation] = useState<PublicationObservation>('unread');
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [grant, setGrant] = useState<Grant | null>(null);
  const activeGrant = useRef<string | null>(null);
  activeGrant.current = grant?.grantId ?? null;
  const [materials, setMaterials] = useState<Array<{ materialId: string; name: string; path: string }>>([]);
  const [readPath, setReadPath] = useState('AGENTS.md');
  const [readResult, setReadResult] = useState<ReadResult | null>(null);
  const [selectedVersion, setSelectedVersion] = useState('');
  const [reviewer, setReviewer] = useState('');
  const signIntent = useRef<{ key: string; token: string } | null>(null);
  const [recoveryWarning, setRecoveryWarning] = useState<z.infer<typeof recoveryWarningView> | null>(null);
  const [recoveryGrant, setRecoveryGrant] = useState<z.infer<typeof recoveryGrantView> | null>(null);
  const [warningChecks, setWarningChecks] = useState<boolean[]>([false, false, false, false, false]);
  const recoveryIntent = useRef<{ workspaceId: string; grantId: string; clientToken: string } | null>(null);
  const [auditReading, setAuditReading] = useState<z.infer<typeof auditReadView> | null>(null);
  const [auditVerification, setAuditVerification] = useState<z.infer<typeof auditVerifyView> | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const locked = busy || mappingBusy || disabled || !workspaceId;

  function clearRead() {
    readEpoch.current += 1; setReadResult(null);
  }
  function clearAccess() {
    activeGrant.current = null;
    clearRead(); setGrant(null); setMaterials([]);
  }
  function accessInvalid(cause: unknown) {
    return cause !== null && typeof cause === 'object' && 'code' in cause &&
      ['PATH_EXPIRED', 'PATH_REVOKED', 'PATH_CHANGED', 'PUBLICATION_CHANGED', 'PATH_DENIED'].includes(String(cause.code));
  }

  useEffect(() => () => { current.current = undefined; readEpoch.current += 1; }, []);
  useEffect(() => {
    if (!grant) return;
    const timer = setTimeout(() => {
      activeGrant.current = null;
      readEpoch.current += 1; setGrant(null); setReadResult(null); setMaterials([]);
      setMessage('本次授权已到期，已清除显示内容；请重新授权后读取。');
    }, Math.max(0, grant.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [grant]);

  useEffect(() => {
    readEpoch.current += 1;
    signIntent.current = null;
    recoveryIntent.current = null; setRecoveryWarning(null); setRecoveryGrant(null);
    setAuditReading(null); setAuditVerification(null);
    setWarningChecks([false, false, false, false, false]);
    setStatus(null); setObservation('unread'); setReadiness(null); setPlan(null); setGrant(null);
    setReadResult(null); setMaterials([]); setSelectedVersion(''); setMessage(''); setError('');
  }, [workspaceId]);

  async function perform(work: (id: string) => Promise<void>) {
    if (locked || !workspaceId || running.current) return;
    running.current = true; setBusy(true); onBusyChange(true); setError(''); setMessage('');
    try { await work(workspaceId); }
    catch (cause) { if (current.current === workspaceId)
      setError(cause instanceof Error ? cause.message : '操作失败'); }
    finally { running.current = false; setBusy(false); onBusyChange(false); }
  }

  function beginPointerWrite() {
    setStatus(null); setObservation('uncertain'); setGrant(null);
    setReadResult(null); setMaterials([]);
  }

  const refresh = () => perform(async (id) => {
    const next = await ask({ ...envelope(id), action: 'release.status' }, statusView);
    if (current.current === id) {
      if (grant && grant.releaseId !== next.current?.releaseId) clearAccess();
      setStatus(next); setObservation('observed'); setSelectedVersion(next.unclaimed[0] ?? '');
      setMessage('已读取当前发布状态。');
    }
  });
  const inspectPlan = () => perform(async (id) => {
    setPlan(null);
    const fresh = await readReadiness(id);
    const next = await ask({ ...envelope(id), action: 'release.plan',
      expectedPreviewDigest: fresh.previewDigest }, planView);
    if (current.current === id) {
      setReadiness(fresh); setPlan(next);
      setMessage(next.publishable ? '计划已生成。发布时会重新核验全部输入。' :
        '当前有阻断项，请回到律师复核步骤处理。');
    }
  });
  const publish = () => perform(async (id) => {
    if (!plan?.publishable || !plan.releaseId || !plan.planDigest || !readiness ||
        !reviewer.trim()) return;
    if (!window.confirm('确认发布当前已复核的安全材料？发布后 Agent 可按授权读取。')) return;
    beginPointerWrite();
    const result = await ask({ ...envelope(id), action: 'release.publish',
      releaseId: plan.releaseId, planDigest: plan.planDigest,
      expectedPreviewDigest: readiness.previewDigest, reviewer: reviewer.trim(),
      clientToken: crypto.randomUUID() }, publishedView);
    const next = await ask({ ...envelope(id), action: 'release.status' }, statusView);
    if (current.current === id) {
      setStatus(next); setObservation('observed'); setPlan(null); setGrant(null); setReadResult(null); setMaterials([]);
      setMessage(`已发布版本 ${result.current.releaseId}。`);
    }
  });
  const signRelease = () => perform(async (id) => {
    const binding = status?.signing;
    if (!binding || !reviewer.trim()) return;
    const fields = { ...binding, reviewer: reviewer.trim() };
    const key = JSON.stringify({ workspaceId: id, ...fields });
    if (signIntent.current?.key !== key) signIntent.current = { key, token: crypto.randomUUID() };
    const result = await ask({ ...envelope(id), action: 'release.sign', ...fields,
      clientToken: signIntent.current.token }, signedView);
    if (current.current === id) setMessage(`版本 ${result.releaseId} 已签署；复核人标识 ${result.reviewer}；记录摘要 ${result.recordDigest}。`);
  });
  const rollback = () => perform(async (id) => {
    if (!selectedVersion || selectedVersion === status?.current?.releaseId ||
        status?.unclaimed.includes(selectedVersion)) return;
    if (!window.confirm(`确认回退到已发布版本 ${selectedVersion}？`)) return;
    beginPointerWrite();
    const result = await ask({ ...envelope(id), action: 'release.rollback',
      releaseId: selectedVersion, clientToken: crypto.randomUUID() },
    rollbackView);
    const next = await ask({ ...envelope(id), action: 'release.status' }, statusView);
    if (current.current === id) {
      setStatus(next); setObservation('observed'); setGrant(null); setReadResult(null); setMaterials([]);
      setMessage(`当前版本已切换为 ${result.current.releaseId}。`);
    }
  });
  const recover = (adopt: boolean) => perform(async (id) => {
    if (adopt && !status?.unclaimed.includes(selectedVersion)) return;
    const explanation = adopt ? `认领候选版本 ${selectedVersion} 为当前发布` :
      '清理旧暂存和中断文件；已形成的版本目录仍保留';
    if (!window.confirm(`确认${explanation}？`)) return;
    beginPointerWrite();
    let result: z.infer<typeof recoverView>;
    if (adopt) {
      const fresh = await readReadiness(id);
      result = await ask({ ...envelope(id), action: 'release.recover', adopt: true,
        releaseId: selectedVersion, expectedPreviewDigest: fresh.previewDigest,
        clientToken: crypto.randomUUID() }, recoverView);
    } else {
      result = await ask({ ...envelope(id), action: 'release.recover', adopt: false,
        expectedPreviewDigest: null, clientToken: crypto.randomUUID() },
      recoverView);
    }
    const next = await ask({ ...envelope(id), action: 'release.status' }, statusView);
    if (current.current === id) {
      setStatus(next); setObservation('observed'); setPlan(null); setGrant(null); setReadResult(null); setMaterials([]);
      setMessage(result.pointerRepaired ? '候选版本已认领；当前指针已更新。' :
        '清理完成；当前指针没有改变。');
    }
  });
  const grantAccess = () => perform(async (id) => {
    clearRead();
    const startedAt = Date.now();
    const result = await ask({ ...envelope(id), action: 'access.grant',
      ttlMs: 300_000, clientToken: crypto.randomUUID() }, grantView);
    if (current.current === id) { setGrant({ ...result, expiresAt: startedAt + result.ttlMs }); setReadResult(null);
      setMaterials([]); setReadPath('AGENTS.md');
      setMessage(`已授权读取版本 ${result.releaseId}，有效期 ${Math.ceil(result.ttlMs / 60_000)} 分钟。`); }
  });
  const listMaterials = () => perform(async (id) => {
    if (!grant) return;
    const requestId = crypto.randomUUID();
    const answer = workspaceResponseSchema.parse(await window.caseWorkspace.request({
      protocolVersion: 1, requestId, action: 'list-imports' }));
    if (answer.requestId !== requestId || !answer.ok ||
        answer.workspace?.workspaceId !== id || !answer.imports)
      throw new Error('材料清单当前不可读取，请重新打开工作区。');
    const options = await Promise.all(answer.imports.documents.map(async ({ materialId, name }) =>
      ({ materialId, name, path: await publishedMaterialPath(grant.releaseId, materialId) })));
    if (current.current === id) {
      setMaterials(options);
      setMessage(`已列出 ${answer.imports.documents.length} 份材料。`);
    }
  });
  const readAccess = () => perform(async (id) => {
    if (!grant) return;
    clearRead();
    const epoch = readEpoch.current;
    try {
      const result = await ask({ ...envelope(id), action: 'access.read',
        grantId: grant.grantId, path: readPath }, readView);
      if (current.current === id && readEpoch.current === epoch && Date.now() < grant.expiresAt) {
        setReadResult(result); setMessage('已读取这一版的授权材料。');
      }
    } catch (cause) {
      const currentRead = current.current === id && readEpoch.current === epoch;
      // A late refusal still invalidates its own lease, but never a newer one.
      if (current.current === id && activeGrant.current === grant.grantId && accessInvalid(cause)) clearAccess();
      if (!currentRead) return;
      throw cause;
    }
  });
  const revokeAccess = () => perform(async (id) => {
    if (!grant) return;
    clearRead();
    try {
      await ask({ ...envelope(id), action: 'access.revoke', grantId: grant.grantId,
        clientToken: crypto.randomUUID() }, revokeView);
    } catch (cause) {
      if (current.current === id && accessInvalid(cause)) clearAccess();
      throw cause;
    }
    if (current.current === id) { setGrant(null); setReadResult(null);
      setMaterials([]); setMessage('授权已撤销。'); }
  });

  const candidates = status?.unclaimed ?? [];
  const warnRecovery = () => perform(async id => {
    if (recoveryGrant) return;
    recoveryIntent.current = null; setRecoveryGrant(null); setRecoveryWarning(null);
    setWarningChecks([false, false, false, false, false]);
    const warning = await ask({ ...envelope(id), action: 'recovery.warning' }, recoveryWarningView);
    if (current.current === id) setRecoveryWarning(warning);
  });
  const confirmRecovery = () => perform(async id => {
    if (!recoveryWarning || !warningChecks.every(Boolean)) return;
    const result = await ask({ ...envelope(id), action: 'recovery.confirm', actor: reviewer.trim(),
      warningSha256: recoveryWarning.warningSha256, warningText: recoveryWarning.warningText }, recoveryGrantView);
    if (current.current === id) { setRecoveryGrant(result); setMessage('已确认五项警示，凭证仅可使用一次。'); }
  });
  const runRecovery = () => perform(async id => {
    if (!recoveryIntent.current && recoveryGrant) recoveryIntent.current = {
      workspaceId: id, grantId: recoveryGrant.grantId, clientToken: crypto.randomUUID() };
    const intent = recoveryIntent.current;
    if (!intent || intent.workspaceId !== id) return;
    setRecoveryGrant(null);
    setRecoveryWarning(null); setWarningChecks([false, false, false, false, false]);
    const result = await ask({ ...envelope(id), action: 'recovery.run', ...intent }, recoveryRunView);
    if (current.current === id) setMessage(`恢复完成：${result.recordCount} 条记录、${result.valueCount} 个值；保存至 ${result.target}。`);
  });
  const olderPublished = (status?.versions ?? []).filter((id) =>
    id !== status?.current?.releaseId && !candidates.includes(id));
  const readAudit = () => perform(async id => {
    setAuditReading(null);
    const reading = await ask({ ...envelope(id), action: 'audit.read', limit: 50 }, auditReadView);
    if (current.current === id) setAuditReading(reading);
  });
  const verifyAudit = () => perform(async id => {
    setAuditVerification(null);
    const result = await ask({ ...envelope(id), action: 'audit.verify' }, auditVerifyView);
    if (current.current === id) setAuditVerification(result);
  });
  return <section className="import-card release-panel" data-release-panel aria-label="受控发布">
    <div className="import-card-copy">
      <p className="card-kicker">步骤 04</p><h2>受控发布给 Agent</h2>
      <p>只使用已确认的安全材料。切换标签页不会执行发布或恢复。</p>
    </div>
    <div className="release-workspace">
      <nav className="release-tabs" aria-label="发布操作">
        {([['publish', '发布'], ['sign', '签署'], ['access', '授权读取'],
          ['recover', '恢复']] as const).map(([id, label]) =>
          <button key={id} type="button" aria-current={tab === id ? 'page' : undefined}
            onClick={() => { if (tab !== id) { clearRead(); setMessage(''); } setTab(id); }}>{label}</button>)}
      </nav>
      {!workspaceId ? <p role="status">请先创建或打开工作区。</p> : null}
      {error ? <p className="release-error" role="alert">{error}</p> : null}
      {message ? <p role="status">{message}</p> : null}
      {tab === 'publish' ? <div className="release-tab-panel" data-release-tab="publish">
        <div className="release-actions">
          <button type="button" disabled={locked} onClick={refresh}>读取发布状态</button>
          <button type="button" className={!plan?.publishable ? 'primary-button' : undefined} disabled={locked} onClick={inspectPlan}>检查发布计划</button>
        </div>
        <p>当前版本：{publicationStatusLabel(status, observation)}</p>
        <p>安全检查：{plan ? plan.publishable ? '可发布' : '有阻断项' : '尚未运行'}</p>
        {plan?.blockers.length ? <ul>{plan.blockers.map((item) =>
          <li key={item}>{item}</li>)}</ul> : null}
        {plan?.publishable ? <details className="advanced-tools"><summary>查看待发布版本与计划摘要</summary>
          <p>待发布版本 {plan.releaseId}；计划摘要 {plan.planDigest?.slice(0, 16)}…</p></details> : null}
        <label>复核人标识 <input value={reviewer} maxLength={64} placeholder="lawyer-001" pattern="[A-Za-z0-9._-]{1,64}"
          onChange={(event) => setReviewer(event.target.value)} disabled={locked} /></label>
        <small>仅限 1–64 位英文字母、数字、点、下划线或连字符；请填写实际复核人标识。</small>
        <button type="button" className={plan?.publishable ? 'primary-button' : undefined} disabled={locked || !plan?.publishable || !reviewer.trim()}
          onClick={publish}>发布当前计划</button>
        <details className="release-rollback advanced-tools" data-release-version-tools>
          <summary>版本管理与回退（按需操作）</summary>
          <label>回退到已发布版本 <select value={olderPublished.includes(selectedVersion) ? selectedVersion : ''}
            onChange={(event) => setSelectedVersion(event.target.value)} disabled={locked}>
            <option value="">选择版本</option>{olderPublished.map((id) =>
              <option key={id} value={id}>{id}</option>)}</select></label>
          <button type="button" disabled={locked || !olderPublished.includes(selectedVersion)}
            onClick={rollback}>回退到所选版本</button>
        </details>
      </div> : null}
      {tab === 'sign' ? <div className="release-tab-panel" data-release-tab="sign">
        <p>签署记录绑定当前版本、清单、安全报告与有效复核状态。复核人填写标识，不填写姓名。</p>
        <button type="button" disabled={locked} onClick={refresh}>读取当前版本</button>
        <details className="advanced-tools" data-signature-details><summary>签署版本与校验摘要</summary>
        <dl><dt>发布版本</dt><dd>{status?.signing?.releaseId ?? '尚未读取可签署版本'}</dd>
          <dt>清单摘要</dt><dd>{status?.signing?.manifestSha256 ?? '—'}</dd>
          <dt>安全报告摘要</dt><dd>{status?.signing?.safetyReportDigest ?? '—'}</dd></dl>
        </details>
        <label>复核人标识<input value={reviewer} disabled={locked} maxLength={64} placeholder="lawyer-001" pattern="[A-Za-z0-9._-]{1,64}"
          onChange={(event) => setReviewer(event.target.value)} autoComplete="off" /></label>
        <button type="button" className="primary-button" disabled={locked || !status?.signing || !reviewer.trim()}
          onClick={signRelease}>签署当前版本</button>
      </div> : null}
      {tab === 'access' ? <div className="release-tab-panel" data-release-tab="access">
        <p>授权固定在签发时的当前版本；发布或回退后需重新授权。</p>
        <button type="button" className="primary-button" disabled={locked || !status?.current} onClick={grantAccess}>
          授权读取当前版本</button>
        {grant ? <><p>授权版本：{grant.releaseId}</p>
          <p>本机显示截止：{new Date(grant.expiresAt).toLocaleTimeString()}；实际有效性以读取时校验为准。</p>
          <button type="button" disabled={locked} onClick={listMaterials}>列出已导入材料</button>
          <label>选择要读取的内容 <select value={readPath}
            onChange={(event) => { clearRead(); setMessage(''); setReadPath(event.target.value); }} disabled={locked}>
            <option value="AGENTS.md">Agent 使用说明</option>
            <option value="current.json">当前版本标记</option>
            {materials.map((item) =>
              <option key={item.materialId} value={item.path}>{item.name}</option>)}</select></label>
          <div className="release-actions">
            <button type="button" disabled={locked} onClick={readAccess}>读取授权材料</button>
            <button type="button" disabled={locked} onClick={revokeAccess}>撤销授权</button>
          </div></> : null}
        {readResult ? <pre className="release-read-result" tabIndex={0} aria-label="本次授权读取内容">{'text' in readResult ?
          readResult.text : (readResult.headingOrigin === 'markdown'
            ? [readResult.material.heading, ...readResult.material.paragraphs]
            : readResult.material.paragraphs).join('\n\n')}</pre> : null}
      </div> : null}
      <div className="release-tab-panel" data-release-tab="recover" hidden={tab !== 'recover'}
        style={tab !== 'recover' ? { display: 'none' } : undefined}>
        <MappingVaultPanel workspaceId={workspaceId} disabled={tab !== 'recover' || locked || !!recoveryWarning || !!recoveryGrant}
          onBusyChange={value => {
            setMappingBusy(value);
            if (value) { setError(''); setMessage(''); setAuditVerification(null); }
            onBusyChange(value);
          }} />
        <h3>审计与映射校验</h3>
        <div className="release-actions">
          <button type="button" disabled={locked || !!recoveryWarning || !!recoveryGrant} onClick={readAudit}>读取审计记录</button>
          <button type="button" disabled={locked || !!recoveryWarning || !!recoveryGrant} onClick={verifyAudit}>校验映射三项完整性</button>
        </div>
        {auditReading ? <><p>共 {auditReading.total} 条，当前展示 {auditReading.entries.length} 条{auditReading.truncated ? '最近记录' : ''}。</p>
          <ul>{auditReading.entries.map((entry, index) => <li key={`${entry.entryDigest}-${index}`}>
            {entry.occurredAt} · {entry.actor} · {entry.action} · {entry.outcome}
            {entry.recordCount !== null ? ` · ${entry.recordCount} 条记录` : ''}</li>)}</ul></> : null}
        {auditVerification ? <><dl>{([['tokens', '代称与实体引用'], ['envelope', '加密信封'], ['binding', '案件关联']] as const).map(([claim, label]) =>
          <div key={claim}><dt>{label}</dt><dd>{auditVerification.claims[claim] === null ? '未检查' : auditVerification.claims[claim] ? '通过' : '拒绝'}</dd></div>)}</dl>
          {auditVerification.issues.length ? <ul>{auditVerification.issues.map(issue => <li key={issue}>{issue}</li>)}</ul> : null}
        </> : null}
        <h3>恢复内部映射</h3>
        <p>恢复文件含明文，仅供律师在案件内部使用。</p>
        <button type="button" disabled={locked || !!recoveryGrant} onClick={warnRecovery}>读取恢复警示</button>
        {recoveryWarning ? <>
          {recoveryWarning.warningText.split('\n').map((line, index) => <label key={recoveryWarning.facts[index]}>
            <input type="checkbox" checked={warningChecks[index]} disabled={locked || !!recoveryGrant}
              onChange={event => setWarningChecks(previous => previous.map((checked, at) => at === index ? event.target.checked : checked))} />{line}</label>)}
          <label>操作人标识<input value={reviewer} disabled={locked || !!recoveryGrant} autoComplete="off"
            onChange={event => setReviewer(event.target.value)} /></label>
          <button type="button" disabled={locked || !!recoveryGrant || !warningChecks.every(Boolean) || !reviewer.trim()}
            onClick={confirmRecovery}>确认五项警示</button>
        </> : null}
        <button type="button" disabled={locked || (!recoveryGrant && !recoveryIntent.current)} onClick={runRecovery}>
          {recoveryIntent.current ? '重试同一恢复操作' : '输入口令并恢复映射'}</button>
        <h3>处置发布候选</h3>
        <button type="button" disabled={locked} onClick={refresh}>检查待处置版本</button>
        <p>当前版本：{publicationStatusLabel(status, observation)}；待认领候选：{candidates.length}</p>
        {status?.issues.length ? <ul>{status.issues.map((item) =>
          <li key={item}>{item}</li>)}</ul> : null}
        <label>待处置候选 <select value={candidates.includes(selectedVersion) ? selectedVersion : ''}
          onChange={(event) => setSelectedVersion(event.target.value)} disabled={locked}>
          <option value="">选择候选</option>{candidates.map((id) =>
            <option key={id} value={id}>{id}</option>)}</select></label>
        <div className="release-actions">
          <button type="button" disabled={locked || !candidates.includes(selectedVersion)}
            onClick={() => recover(true)}>认领为当前发布</button>
          <button type="button" disabled={locked || !status}
            onClick={() => recover(false)}>清理中断暂存</button>
        </div>
        <p>清理暂存不会删除已形成的版本目录。认领前会重新检查复核状态和候选内容。</p>
      </div>
      <p className="release-footnote">版本内容不可变；current.json 是唯一当前指针。</p>
    </div>
  </section>;
}
