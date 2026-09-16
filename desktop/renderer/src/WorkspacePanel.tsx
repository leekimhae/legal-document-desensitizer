import { useEffect, useRef, useState } from 'react';
import { workspaceFailure, workspaceResponseSchema, type WorkspaceBridge, type WorkspaceResponse, type WorkspaceSummary } from '../../shared/workspace-contract.ts';

declare global { interface Window { caseWorkspace: WorkspaceBridge } }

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
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);

  function accept(response: WorkspaceResponse, action: string): void {
    if (response.ok) {
      setWorkspace(response.workspace);
      if (response.workspace) setCaseLabel((value) => value || response.workspace!.caseLabel);
      setNotice(response.cancelled ? '已取消，未创建或切换工作区。' : '');
    } else {
      if (action !== 'create') setWorkspace(null);
      setError(`${response.error.message}（${response.error.code}）`);
    }
  }
  useEffect(() => {
    let live = true;
    const id = crypto.randomUUID();
    void Promise.resolve().then(() => window.caseWorkspace.request({ protocolVersion: 1, requestId: id, action: 'status' })).then((raw) => {
      if (!live) return;
      const response = workspaceResponseSchema.safeParse(raw);
      accept(response.success && response.data.requestId === id ? response.data : workspaceFailure(id, 'INVALID_RESPONSE'), 'status');
    }).catch(() => { if (live) accept(workspaceFailure(id, 'WORKSPACE_IO'), 'status'); })
      .finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, []);

  async function run(action: 'create' | 'open'): Promise<void> {
    if (pending.current || disabled) return;
    pending.current = true; setBusy(true); setError(null); setNotice('');
    const id = crypto.randomUUID();
    try {
      const raw = await window.caseWorkspace.request(action === 'create'
        ? { protocolVersion: 1, requestId: id, action, caseLabel: caseLabel.trim() }
        : { protocolVersion: 1, requestId: id, action });
      const response = workspaceResponseSchema.safeParse(raw);
      accept(response.success && response.data.requestId === id ? response.data : workspaceFailure(id, 'INVALID_RESPONSE'), action);
    } catch { accept(workspaceFailure(id, 'WORKSPACE_IO'), action); }
    finally { pending.current = false; setBusy(false); }
  }
  return <section className="workspace-panel" aria-label="本地工作区" data-workspace-state={busy ? 'busy' : workspace ? 'ready' : 'empty'}>
    <div className="workspace-panel-heading"><h2>本地工作区</h2><span className="task-badge">{workspace ? '已创建 · 尚未发布' : '尚未打开'}</span></div>
    <p className="workspace-boundary">内部材料分区保存；Agent 发布区独立创建，仅用于后续通过复核的脱敏成果。</p>
    <form onSubmit={(event) => { event.preventDefault(); void run('create'); }} className="workspace-form">
      <label htmlFor="case-label">案件代号<input id="case-label" value={caseLabel} onChange={(event) => setCaseLabel(event.target.value)} maxLength={80} disabled={busy || disabled} placeholder="建议使用不含身份信息的代号" autoComplete="off" /></label>
      <button className="primary-button" type="submit" data-action="create-workspace" disabled={busy || disabled || !caseLabel.trim()}>创建工作区</button>
      <button className="secondary-button" type="button" data-action="open-workspace" disabled={busy || disabled} onClick={() => void run('open')}>打开已有工作区</button>
    </form>
    <p className="workspace-help">创建时选择发布父目录；打开时选择内部工作区的 UUID 文件夹。</p>
    {workspace ? <div className="workspace-summary" role="status"><strong>{workspace.caseLabel}</strong><span>内部区：6 个固定分区</span><span>发布区：尚未发布</span><span>配置清单：第 {workspace.revision} 版</span><small>工作区编号：{workspace.workspaceId}</small></div> : null}
    {busy ? <p role="status" className="workspace-help">正在处理工作区操作；目录选择可在系统对话框中取消。</p> : null}
    {notice ? <p role="status" className="workspace-help">{notice}</p> : null}
    {error ? <p ref={errorRef} role="alert" tabIndex={-1} className="workspace-error" data-workspace-error>{error}</p> : null}
  </section>;
}
