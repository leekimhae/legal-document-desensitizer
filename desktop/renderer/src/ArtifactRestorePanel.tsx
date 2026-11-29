import { useRef, useState } from 'react';
import type { ArtifactRestoreCode, ArtifactRestoreResult } from '../../shared/artifact-restore-contract.ts';

interface Props {
  workspaceId?: string;
  initialDraft: { text: string; mode: 'text' | 'file' } | null;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  onOpenRecovery: (text: string, mode: 'text' | 'file') => void;
}

export function ArtifactRestorePanel({ workspaceId, initialDraft, disabled, onBusyChange, onOpenRecovery }: Props) {
  const [mode, setMode] = useState(initialDraft?.mode ?? 'text');
  const [text, setText] = useState(initialDraft?.text ?? '');
  const [result, setResult] = useState<ArtifactRestoreResult | null>(null);
  const [error, setError] = useState<{ code: ArtifactRestoreCode; message: string } | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const output = useRef<HTMLTextAreaElement>(null);
  const locked = disabled || busy || !workspaceId;

  function clearResult() {
    setResult(null);
    setError(null);
    setNotice('');
  }

  function changeMode(next: 'text' | 'file') {
    if (mode !== next) {
      clearResult();
      setMode(next);
    }
  }

  async function restore(action: 'text' | 'save-text' | 'file') {
    if (locked || !workspaceId || pending.current) return;
    pending.current = true;
    setBusy(true);
    onBusyChange(true);
    setError(null);
    setNotice('');
    if (action !== 'save-text') setResult(null);
    try {
      const envelope = { protocolVersion: 1 as const, requestId: crypto.randomUUID(), workspaceId };
      const response = await window.caseRestore.request(action === 'file'
        ? { ...envelope, action } : { ...envelope, action, text });
      if (!response.ok) {
        if (response.error.code === 'CANCELLED') setNotice('已取消。');
        else setError(response.error);
        return;
      }
      const restored = response.result;
      setResult(previous => action === 'save-text'
        ? { ...restored, restoredText: restored.restoredText ?? previous?.restoredText ?? null }
        : restored);
    } catch {
      setError({ code: 'INVALID_RESPONSE', message: '本机复敏服务未能完成操作，请重试。' });
    } finally {
      pending.current = false;
      setBusy(false);
      onBusyChange(false);
    }
  }

  function copy() {
    if (!output.current) return;
    // A user-initiated selection copy works with the renderer's general clipboard permissions denied.
    output.current.select();
    setNotice(document.execCommand('copy') ? '已复制还原后的正文。' : '已选中正文，按 Ctrl+C 复制。');
  }

  return <section className="import-card artifact-restore" data-artifact-restore aria-labelledby="artifact-restore-title">
    <h2 id="artifact-restore-title">产物复敏（还原真实信息）</h2>
    <p>把 Agent 写好的内容放回本机，按本案已确认的代称还原。</p>
    {!workspaceId && <p role="status">请先打开这份产物对应的案件。</p>}
    <div className="restore-modes" role="group" aria-label="复敏输入方式">
      <button type="button" aria-pressed={mode === 'text'} disabled={busy} onClick={() => changeMode('text')}
        data-action="restore-text-mode">粘贴文本</button>
      <button type="button" aria-pressed={mode === 'file'} disabled={busy} onClick={() => changeMode('file')}
        data-action="restore-file-mode">导入文件</button>
    </div>
    {mode === 'text' ? <>
      <label>含代称的正文<textarea data-restore-input rows={4} spellCheck={false} value={text}
        placeholder="在此粘贴含有【人名1】、【企业1】等代称的正文。" disabled={locked}
        onChange={event => { setText(event.target.value); clearResult(); }} /></label>
      <button type="button" className="primary-button" disabled={locked || !text.trim()}
        data-action="restore-text" onClick={() => void restore('text')}>本机还原真实信息</button>
    </> : <>
      <p>可从 02_Agent脱敏材料 选择 .md、.txt 或 .docx 文件。Word 正文和表格将另存为 Markdown。复敏结果含真实信息，请保存在 Agent 目录外的私有目录。</p>
      <button type="button" className="primary-button" disabled={locked} data-action="restore-file"
        onClick={() => void restore('file')}>选择文件并本机还原</button>
    </>}
    {busy && <p role="status">正在本机处理…</p>}
    {error && <p role="alert" className="workspace-error" data-restore-error>{error.message}</p>}
    {error?.code === 'UNLOCK_REQUIRED' && <button type="button" className="secondary-button" disabled={locked}
      onClick={() => onOpenRecovery(text, mode)} data-action="open-restore-unlock">前往步骤 04 恢复内部映射</button>}
    {result && <div className="restore-result">
      <p role="status" data-restore-count>已还原 {result.count} 处。</p>
      {result.unmatched.length > 0 && <p data-restore-unmatched>未匹配，已保留原样：{result.unmatched.join('、')}</p>}
      {result.ambiguous.length > 0 && <p data-restore-ambiguous>以下代称对应多个原文，已保留代称，请人工核对：{result.ambiguous.join('、')}</p>}
      {result.restoredText !== null && mode === 'text' && <>
        <label>还原后的正文<textarea ref={output} data-restore-output rows={5} readOnly spellCheck={false} value={result.restoredText} /></label>
        <div className="restore-actions">
          <button type="button" className="secondary-button" disabled={locked} onClick={copy} data-action="copy-restored-text">一键复制</button>
          <button type="button" className="secondary-button" disabled={locked} onClick={() => void restore('save-text')}
            data-action="save-restored-text">另存为文件</button>
        </div>
      </>}
      {result.savedPath && <p role="status" data-restore-saved>已保存到 <code>{result.savedPath}</code></p>}
    </div>}
    {notice && <p role="status">{notice}</p>}
  </section>;
}
