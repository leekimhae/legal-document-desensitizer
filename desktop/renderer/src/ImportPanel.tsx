import { useEffect, useRef, useState } from 'react';
import { workspaceFailure, workspaceResponseSchema, type WorkspaceSummary } from '../../shared/workspace-contract.ts';
import { importLimits, importMessages, type ImportView } from '../../shared/import-contract.ts';
import { noteWorkspaceRequestFinished, noteWorkspaceRequestStarted } from './workspace-inflight.ts';

const empty: ImportView = { documents: [], lastBatch: null };
function size(bytes: number): string { return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KiB` : bytes < 1024 ** 3 ? `${(bytes / 1024 ** 2).toFixed(1)} MiB` : `${(bytes / 1024 ** 3).toFixed(1)} GiB`; }

/** WB-03.  What this panel *sent*, and what came back.
 *
 *  `ImportPanel` is mounted on `#workspace` and fires `list-imports` whenever `workspace` changes
 *  (`useEffect` on `[workspace]` below).  It takes the controller's same single-flight guard, so a
 *  switch refused `BUSY` from the `#workspace` route has to be readable against this panel's requests
 *  too - not only `WorkspacePanel`'s.  Without this the holder of the guard is unknowable from the
 *  page's side, which is exactly the gap the 15e reading had.
 *
 *  Same discipline as `WorkspacePanel`'s trace: observation only, nothing reads it back, no branch
 *  depends on it, and it carries only what a `WorkspaceResponse` already carries - never a message
 *  body, never a path, and nothing from a material. */
export interface ImportPanelTrace {
  requestId: string; action: 'list-imports' | 'import-files' | 'import-folder';
  sentAt: number; settledAt: number | null;
  response: { ok: boolean; code: string | null } | null;
  /** True when `request` returned before sending because `pending.current` was set or there was no
   *  workspace - so "the click became a request" and "the click was swallowed" stay distinct. */
  suppressed: boolean;
}
declare global { interface Window { __wb02ImportTrace?: ImportPanelTrace[] } }
const trace = (entry: ImportPanelTrace): void => {
  try { (window.__wb02ImportTrace ??= []).push(entry); } catch { /* observe only */ }
};

export function ImportPanel({ workspace, onWorkspaceChange, onBusyChange, disabled, hidden }: {
  workspace: WorkspaceSummary | null; onWorkspaceChange: (value: WorkspaceSummary | null) => void;
  onBusyChange: (value: boolean) => void; disabled: boolean; hidden: boolean;
}): React.JSX.Element {
  const [view, setView] = useState<ImportView>(empty);
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const pending = useRef(false);
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);
  useEffect(() => { if (error && !hidden) errorRef.current?.focus(); }, [error, hidden]);

  async function request(action: 'list-imports' | 'import-files' | 'import-folder', live = () => true): Promise<void> {
    const id = crypto.randomUUID();
    if (!workspace || pending.current) {
      trace({ requestId: id, action, sentAt: Date.now(), settledAt: Date.now(), response: null,
        suppressed: true });
      return;
    }
    pending.current = true; setBusy(true); setError(null); setNotice('');
    // Taken **after** the guard above: this counts what Main was asked to run, and it is released in
    // the `finally` below rather than by this panel's `busy` state.  Leaving `#workspace` unmounts
    // the panel while this request is still running, and this panel's own flag would then say "not
    // busy" while the request still holds the controller's single-flight guard.
    noteWorkspaceRequestStarted(id);
    const entry: ImportPanelTrace = { requestId: id, action, sentAt: Date.now(), settledAt: null,
      response: null, suppressed: false };
    trace(entry);
    try {
      const raw = await window.caseWorkspace.request({ protocolVersion: 1, requestId: id, action });
      const parsed = workspaceResponseSchema.safeParse(raw);
      const response = parsed.success && parsed.data.requestId === id ? parsed.data : workspaceFailure(id, 'INVALID_RESPONSE');
      entry.response = { ok: response.ok, code: response.ok ? null : response.error.code };
      if (!live()) return;
      if (response.ok && response.imports) {
        setView(response.imports); setVerified(true);
        setNotice(response.cancelled ? '已取消选择，材料记录未改变。' : action === 'list-imports' ? '' : '本批结果已保存，原件保持不变。');
      } else if (!response.ok) {
        setError(`${response.error.message}（${response.error.code}）`);
        if (response.error.code === 'BUSY') setVerified(false);
        else if (action === 'list-imports' || response.error.code === 'IMPORT_INTEGRITY' || response.error.code.startsWith('WORKSPACE_')) {
          setView(empty); onWorkspaceChange(null);
        }
      } else { setError('材料记录响应不完整，请重新打开工作区。'); setView(empty); onWorkspaceChange(null); }
    } catch {
      // A throw is not "no answer at all": recording it as `WORKSPACE_IO` keeps "the bridge raised"
      // and "the request never came back" as two different readings of the same null response.
      entry.response = { ok: false, code: 'WORKSPACE_IO' };
      if (live()) { setError('本地导入连接中断，请重新打开工作区核对结果。'); setView(empty); onWorkspaceChange(null); }
    }
    // Released unconditionally, outside `live()`: this instance's `live` is false the moment the
    // panel unmounts or `workspace` changes, and the request it left behind is exactly the one that
    // still holds the guard.  Tying the release to `live()` would lose it and leave the buttons
    // usable while Main is still busy - which is the reading this module exists to remove.
    finally { entry.settledAt = Date.now(); pending.current = false; noteWorkspaceRequestFinished(id); if (live()) setBusy(false); }
  }
  useEffect(() => {
    let live = true;
    setView(empty); setVerified(false); setNotice('');
    if (workspace) { setError(null); void request('list-imports', () => live); }
    else setBusy(false);
    return () => { live = false; };
  }, [workspace]);

  const locked = disabled || busy || !workspace || !verified;
  const totalBytes = view.documents.reduce((total, document) => total + document.bytes, 0);
  return <section hidden={hidden} className="import-card materials-panel" aria-labelledby="import-title"
    data-stage={hidden ? undefined : 'import'} data-import-state={busy ? 'busy' : workspace ? 'ready' : 'empty'}>
    <div className="intro-grid">
      <div className="case-intro soft-inner-card">
        <p className="card-kicker">步骤 01</p>
        <h2 id="import-title">导入案件材料</h2>
        <p>原件保持不变，仅在本机创建只读工作副本。</p>
        <div className="case-facts material-summary" role="status">
          <span><strong data-material-count>已导入 {view.documents.length} 份</strong>案件材料</span>
          <span><strong>{size(totalBytes)}</strong>/ {size(importLimits.workspaceBytes)}</span>
          <span><strong>{view.lastBatch ? `${view.lastBatch.accepted} 份成功` : '待导入'}</strong>{view.lastBatch ? `未导入 ${view.lastBatch.rejected.length} 项` : '尚未导入'}</span>
        </div>
      </div>
      <div className="material-collector soft-inner-card">
        <div className="collector-top"><span className="folder-icon" aria-hidden="true">▱</span><span className="card-kicker">添加文件</span></div>
        <h3>选择待处理材料</h3>
        <p id={hidden ? undefined : 'stage-prerequisite'}>{workspace ? '支持 PDF / DOCX / TXT / HTML' : '请先在上方创建或打开工作区'}</p>
        <p className="workspace-help">导入单份最多 {size(importLimits.fileBytes)}，每批最多 {importLimits.batchFiles} 份、{size(importLimits.batchBytes)}，每案最多 {importLimits.workspaceFiles} 份、{size(importLimits.workspaceBytes)}。</p>
        <p className="workspace-help">解析 DOCX / TXT / HTML 时，单份须在 32 MiB 以内。识别与归并每案最多处理 64 份材料，超过时请拆分案件。</p>
        <div className="material-actions collector-actions">
          <button className="primary-button" type="button" data-action="select-files" disabled={locked} onClick={() => void request('import-files')}>＋ 选择文件</button>
          <button className="secondary-button" type="button" data-action="select-folder" disabled={locked} onClick={() => void request('import-folder')}>选择文件夹</button>
          {workspace && error ? <button className="secondary-button" type="button" data-action="refresh-imports" disabled={disabled || busy} onClick={() => void request('list-imports')}>重新校验</button> : null}
        </div>
        {busy ? <p role="status" className="workspace-help">正在导入…</p> : null}
        {notice ? <p role="status" className="workspace-help" data-import-notice>{notice}</p> : null}
        {error ? <p ref={errorRef} tabIndex={-1} role="alert" className="workspace-error" data-import-error>{error}</p> : null}
      </div>
    </div>
    {view.lastBatch?.rejected.length ? <details className="import-rejections" open><summary>查看未导入原因（{view.lastBatch.rejected.length} 项）</summary><ul>
      {view.lastBatch.rejected.map((item, index) => <li key={index}><strong>{item.name}</strong><span>{importMessages[item.code]}</span><small>{item.code}</small></li>)}
    </ul></details> : null}
    {view.documents.length ? <ul className="material-list soft-material-list" aria-label="已导入材料">{view.documents.map((doc) => <li key={doc.materialId} data-material-id={doc.materialId}>
      <span className="file-type" aria-hidden="true">{doc.extension.slice(1).toUpperCase() || 'FILE'}</span>
      <div className="material-meta"><strong>{doc.name}</strong><span className="file-description">{size(doc.bytes)}</span>
        <details><summary>校验值</summary><code>{doc.sha256}</code><small>编号：{doc.materialId}</small></details>
      </div>
      <span className="file-check">已就绪</span>
    </li>)}</ul> : <div className="material-empty"><strong>尚未导入材料</strong><p>选择案件文件后，将在此显示清单。</p></div>}
  </section>;
}
