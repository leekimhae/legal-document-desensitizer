import { useEffect, useRef, useState } from 'react';
import { workspaceFailure, workspaceResponseSchema, type WorkspaceBridge, type WorkspaceResponse, type WorkspaceSummary } from '../../shared/workspace-contract.ts';
import { noteWorkspaceRequestFinished, noteWorkspaceRequestStarted } from './workspace-inflight.ts';

declare global { interface Window { caseWorkspace: WorkspaceBridge } }

/** WB-03.  What this panel *sent*, and what came back.
 *
 *  Read-only, and deliberately not state: the acceptance board has to be able to tell "the button
 *  was clicked and a request really went out" from "the click was swallowed by `pending`/`disabled`",
 *  and those two look identical from outside - the panel draws the same "busy" either way.  The
 *  same reason applies to the answer: the panel's own error text is a *derived* reading (it is what
 *  the panel decided to say), while the response is what the product actually answered.
 *
 *  No behavioural effect anywhere: nothing reads this back, and nothing below branches on it.  It
 *  carries only what a `WorkspaceResponse` already carries - the case id, its label, the revision
 *  and the refusal's code - never a message body, and never anything from a material. */
export interface WorkspacePanelTrace {
  requestId: string; action: 'create' | 'open' | 'status'; sentAt: number; settledAt: number | null;
  response: { ok: boolean; code: string | null; workspaceId: string | null; caseLabel: string | null;
    cancelled: boolean | null } | null;
  /** True when `run` returned before sending because `pending.current` or `disabled` was set. */
  suppressed: boolean;
}
declare global { interface Window { __wb02WorkspaceTrace?: WorkspacePanelTrace[] } }
const trace = (entry: WorkspacePanelTrace): void => {
  try { (window.__wb02WorkspaceTrace ??= []).push(entry); } catch { /* observe only */ }
};

export function WorkspacePanel({ workspace, onWorkspaceChange: setWorkspace, onBusyChange, disabled }: {
  workspace: WorkspaceSummary | null; onWorkspaceChange: (value: WorkspaceSummary | null) => void;
  onBusyChange: (value: boolean) => void; disabled: boolean;
}): React.JSX.Element {
  const [caseLabel, setCaseLabel] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const pending = useRef(false);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const focusError = useRef(false);
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  useEffect(() => { if (error && focusError.current) errorRef.current?.focus(); }, [error]);

  function accept(response: WorkspaceResponse, action: string): void {
    if (response.ok) {
      setWorkspace(response.workspace);
      if (response.workspace) setCaseLabel((value) => value || response.workspace!.caseLabel);
      setNotice(response.cancelled ? '已取消，未创建或切换工作区。' : '');
    } else {
      if (action !== 'create') setWorkspace(null);
      // A background mount/status refusal must not steal focus from stage navigation.
      focusError.current = action !== 'status';
      setError(`${response.error.message}（${response.error.code}）`);
    }
  }
  useEffect(() => {
    let live = true;
    const id = crypto.randomUUID();
    // The mount `status` request is a real workspace request - it takes the controller's own
    // single-flight guard - so it is traced too: without it, a click that arrives while `status` is
    // still in flight would be refused `BUSY` by Main with nothing on the page to say why.
    const entry: WorkspacePanelTrace = { requestId: id, action: 'status', sentAt: Date.now(),
      settledAt: null, response: null, suppressed: false };
    trace(entry);
    void Promise.resolve().then(() => window.caseWorkspace.request({ protocolVersion: 1, requestId: id, action: 'status' })).then((raw) => {
      if (!live) return;
      const response = workspaceResponseSchema.safeParse(raw);
      const accepted = response.success && response.data.requestId === id
        ? response.data : workspaceFailure(id, 'INVALID_RESPONSE');
      entry.response = { ok: accepted.ok, code: accepted.ok ? null : accepted.error.code,
        workspaceId: accepted.ok ? (accepted.workspace?.workspaceId ?? null) : null,
        caseLabel: accepted.ok ? (accepted.workspace?.caseLabel ?? null) : null, cancelled: null };
      accept(accepted, 'status');
    }).catch(() => { if (live) accept(workspaceFailure(id, 'WORKSPACE_IO'), 'status'); })
      .finally(() => { entry.settledAt = Date.now(); if (live) setBusy(false); });
    return () => { live = false; };
  }, []);

  async function run(action: 'create' | 'open'): Promise<void> {
    // The request id is minted **before** the early return, and the suppression is recorded with
    // it: a click that never became a request has to be a reading, not an absence.
    const id = crypto.randomUUID();
    if (pending.current || disabled) {
      trace({ requestId: id, action, sentAt: Date.now(), settledAt: Date.now(),
        response: null, suppressed: true });
      return;
    }
    pending.current = true; setBusy(true); setError(null); setNotice('');
    // Counted beside the panel's own flag: this panel's `busy` is enough for itself, but the count is
    // what lets `App` keep *its* buttons honest in one place.  The mount `status` request is not
    // counted because this panel starts `busy` at `true` and only clears it when that answer lands.
    noteWorkspaceRequestStarted(id);
    const entry: WorkspacePanelTrace = { requestId: id, action, sentAt: Date.now(), settledAt: null,
      response: null, suppressed: false };
    trace(entry);
    try {
      const raw = await window.caseWorkspace.request(action === 'create'
        ? { protocolVersion: 1, requestId: id, action, caseLabel: caseLabel.trim() }
        : { protocolVersion: 1, requestId: id, action });
      const response = workspaceResponseSchema.safeParse(raw);
      const accepted = response.success && response.data.requestId === id
        ? response.data : workspaceFailure(id, 'INVALID_RESPONSE');
      // Recorded from the **raw** response, so a parses-failed answer is still visible as itself.
      entry.response = raw && typeof raw === 'object'
        ? { ok: accepted.ok, code: accepted.ok ? null : accepted.error.code,
          workspaceId: accepted.ok ? (accepted.workspace?.workspaceId ?? null) : null,
          caseLabel: accepted.ok ? (accepted.workspace?.caseLabel ?? null) : null,
          cancelled: accepted.ok ? accepted.cancelled : null }
        : null;
      accept(accepted, action);
    } catch { accept(workspaceFailure(id, 'WORKSPACE_IO'), action); }
    finally { entry.settledAt = Date.now(); pending.current = false; noteWorkspaceRequestFinished(id); setBusy(false); }
  }
  return <section className="workspace-panel" aria-label="本地工作区" data-workspace-state={busy ? 'busy' : workspace ? 'ready' : 'empty'}>
    <div className="workspace-panel-heading"><h2>本地工作区</h2><span className="task-badge">{workspace ? '工作区已创建' : '尚未打开'}</span></div>
    <p className="workspace-boundary">内部材料分区保存；Agent 发布区独立创建，仅用于后续通过复核的脱敏成果。</p>
    <form onSubmit={(event) => { event.preventDefault(); void run('create'); }} className="workspace-form">
      <label htmlFor="case-label">案件代号<input id="case-label" value={caseLabel} onChange={(event) => setCaseLabel(event.target.value)} maxLength={80} disabled={busy || disabled} placeholder="建议使用不含身份信息的代号" autoComplete="off" /></label>
      <button className="primary-button" type="submit" data-action="create-workspace" disabled={busy || disabled || !caseLabel.trim()}>创建工作区</button>
      <button className="secondary-button" type="button" data-action="open-workspace" disabled={busy || disabled} onClick={() => void run('open')}>打开已有工作区</button>
    </form>
    <p className="workspace-help">创建时选择发布父目录；打开时选择内部工作区的 UUID 文件夹。</p>
    {workspace ? <div className="workspace-summary" role="status"><strong>{workspace.caseLabel}</strong><span>内部区：6 个固定分区</span><span>发布状态：请在“发布给 Agent”查看</span><span>配置清单：第 {workspace.revision} 版</span><small>工作区编号：{workspace.workspaceId}</small></div> : null}
    {busy ? <p role="status" className="workspace-help">正在处理工作区操作；目录选择可在系统对话框中取消。</p> : null}
    {notice ? <p role="status" className="workspace-help">{notice}</p> : null}
    {error ? <p ref={errorRef} role="alert" tabIndex={-1} className="workspace-error" data-workspace-error>{error}</p> : null}
  </section>;
}
