import { useEffect, useMemo, useRef, useState } from 'react';
import {
  artifactRestoreMessages, type ArtifactCaseSummary, type ArtifactFileReport,
  type ArtifactOutputFormat, type ArtifactRestoreCode, type ArtifactRestoreResult,
} from '../../shared/artifact-restore-contract.ts';
import { matchesWorkspaceResponse, workspaceResponseSchema, type WorkspaceSummary } from '../../shared/workspace-contract.ts';
import { noteWorkspaceRequestFinished, noteWorkspaceRequestStarted } from './workspace-inflight.ts';

interface Props {
  workspace: WorkspaceSummary | null;
  initialDraft: { text: string; mode: 'text' | 'file' } | null;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  onSelectedCaseChange: (caseLabel: string | null) => void;
  onOpenProject: (workspace: WorkspaceSummary, target: 'unlock' | 'migration', text: string, mode: 'text' | 'file') => void;
}

type RestoreError = { code: ArtifactRestoreCode; message: string };
const statusLabels = { ready: '可复敏', 'needs-unlock': '需解锁映射', 'needs-migration': '旧格式 · 只读', empty: '尚无已确认代称' };
const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' });
const requestBase = () => ({ protocolVersion: 1 as const, requestId: crypto.randomUUID() });

function BatchReport({ files, caseLabel }: { files: ArtifactFileReport[]; caseLabel: string }) {
  const counts = { success: 0, skipped: 0, failed: 0 };
  for (const file of files) counts[file.status]++;
  const detailLabel = (file: ArtifactFileReport) => {
    if (file.status === 'skipped') return '跳过';
    if (file.status === 'failed') return '失败';
    if (file.count === 0) return '无代称';
    return file.unmatchedCount > 0 || file.ambiguousCount > 0 ? '部分还原' : '完整还原';
  };
  return <section className="restore-result" aria-label="逐文件复敏报告">
    <h3>逐文件复敏报告</h3>
    <p role="status">{caseLabel} · 成功 {counts.success} 份，跳过 {counts.skipped} 份，失败 {counts.failed} 份。</p>
    <p className="restore-provenance-note">来源未自动校验：请核对所选项目「{caseLabel}」与导出版本是否匹配，避免跨案同名代称误还原。</p>
    <div className="restore-report-scroll" tabIndex={0} aria-label="可横向滚动查看逐文件报告">
      <table data-restore-report>
        <thead><tr>{['源文件', '输出文件', '还原处数', '歧义种数', '未匹配种数', '状态', '排版说明'].map(title =>
          <th key={title} scope="col">{title}</th>)}</tr></thead>
        <tbody>{files.map((file, index) => <tr key={index} data-source-name={file.sourceName} data-status={file.status}>
          <th scope="row">{file.sourceName}</th>
          <td>{file.outputName ?? '—'}</td>
          <td>{file.count}</td><td>{file.ambiguousCount}</td><td>{file.unmatchedCount}</td>
          <td><strong>{detailLabel(file)}</strong>{file.code && <small>{artifactRestoreMessages[file.code]}</small>}</td>
          <td>{file.formatNote ? { 'word-from-markdown': 'Markdown → 可编辑 Word', 'word-from-text': '普通段落 → Word',
            'word-basic-layout': 'Word 基本正文排版；复杂内容未保留，请核对' }[file.formatNote] : '—'}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </section>;
}

export function ArtifactRestorePanel({ workspace, initialDraft, disabled, onBusyChange, onSelectedCaseChange, onOpenProject }: Props) {
  const workspaceId = workspace?.workspaceId;
  const [mode, setMode] = useState(initialDraft?.mode ?? 'text');
  const [outputFormat, setOutputFormat] = useState<ArtifactOutputFormat>('docx');
  const [text, setText] = useState(initialDraft?.text ?? '');
  const [cases, setCases] = useState<ArtifactCaseSummary[]>([]);
  const [selectedId, setSelectedId] = useState(workspaceId);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<ArtifactRestoreResult | null>(null);
  const [files, setFiles] = useState<ArtifactFileReport[] | null>(null);
  const [error, setError] = useState<RestoreError | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const output = useRef<HTMLTextAreaElement>(null);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);
  const selected = cases.find(item => item.workspaceId === selectedId);
  const duplicateLabels = useMemo(() => {
    const seen = new Set<string>(), duplicates = new Set<string>();
    for (const item of cases) {
      if (seen.has(item.caseLabel)) duplicates.add(item.caseLabel);
      seen.add(item.caseLabel);
    }
    return duplicates;
  }, [cases]);
  const locked = disabled || busy || listLoading || selected?.status !== 'ready';

  useEffect(() => {
    let live = true;
    async function loadCases() {
      try {
        if (!live) return;
        const response = await window.caseRestore.request({ ...requestBase(), action: 'list-cases' });
        if (!live) return;
        if (!response.ok) setListError(response.error.message);
        else if ('cases' in response.result) {
          const listed = response.result.cases;
          const active = listed.find(item => item.workspaceId === workspaceId);
          setCases(active ? [active, ...listed.filter(item => item !== active)] : listed);
        }
        else setListError(artifactRestoreMessages.INVALID_RESPONSE);
      } catch {
        if (live) setListError('未能读取本机项目，请刷新列表重试。');
      } finally {
        if (live) setListLoading(false);
      }
    }
    void Promise.resolve().then(loadCases);
    return () => { live = false; };
  }, [refresh, workspaceId]);
  useEffect(() => {
    onSelectedCaseChange(selected?.caseLabel ?? null);
    return () => onSelectedCaseChange(null);
  }, [selected?.caseLabel, onSelectedCaseChange]);

  function clearResult() {
    setResult(null);
    setFiles(null);
    setError(null);
    setNotice('');
  }

  function refreshCases() {
    clearResult();
    setCases([]);
    setListError('');
    setListLoading(true);
    setRefresh(n => n + 1);
  }

  function changeMode(next: 'text' | 'file') {
    if (mode !== next) {
      clearResult();
      setMode(next);
    }
  }

  async function openProject(target: 'unlock' | 'migration') {
    if (!selected || disabled || busy || pending.current) return;
    const request = { ...requestBase(), action: 'open-registered' as const, workspaceId: selected.workspaceId };
    pending.current = true;
    setBusy(true);
    onBusyChange(true);
    setError(null);
    const switching = workspaceId !== selected.workspaceId;
    if (switching) noteWorkspaceRequestStarted(request.requestId);
    try {
      let opened = workspace;
      if (switching) {
        const reply = workspaceResponseSchema.safeParse(await window.caseWorkspace.request(request));
        if (!reply.success || !matchesWorkspaceResponse(request, reply.data) || !reply.data.ok || reply.data.cancelled)
          throw new Error();
        opened = reply.data.workspace;
      }
      const format = target === 'migration' ? 'legacy-v1' : 'activation-v2';
      if (!opened || opened.workspaceId !== selected.workspaceId || opened.storageFormat !== format) throw new Error();
      onOpenProject(opened, target, text, mode);
    } catch {
      setError({ code: 'CASE_UNAVAILABLE', message: '未能打开所选项目，请刷新列表后重试。' });
    } finally {
      if (switching) noteWorkspaceRequestFinished(request.requestId);
      pending.current = false;
      setBusy(false);
      onBusyChange(false);
    }
  }

  async function restore(action: 'text' | 'save-text' | 'batch-files' | 'batch-folder') {
    if (locked || !selected || pending.current) return;
    pending.current = true;
    setBusy(true);
    onBusyChange(true);
    setError(null);
    setNotice('');
    if (action !== 'save-text') clearResult();
    try {
      const envelope = { ...requestBase(), workspaceId: selected.workspaceId };
      const response = await window.caseRestore.request(action === 'text' || action === 'save-text'
        ? action === 'text' ? { ...envelope, action, text } : { ...envelope, action, text, outputFormat } : { ...envelope, action, outputFormat });
      if (!response.ok) {
        if (response.error.code === 'CANCELLED') setNotice('已取消。');
        else setError(response.error);
        return;
      }
      const restored = response.result;
      if ('files' in restored) setFiles(restored.files);
      else if ('restoredText' in restored) setResult(previous => action === 'save-text'
        ? { ...restored, restoredText: restored.restoredText ?? previous?.restoredText ?? null }
        : restored);
      else setError({ code: 'INVALID_RESPONSE', message: artifactRestoreMessages.INVALID_RESPONSE });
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
    <div className="restore-case-heading"><h2 id="artifact-restore-title">选择脱敏项目</h2>
      <button type="button" className="secondary-button" disabled={disabled || busy || listLoading} onClick={refreshCases}
        data-action="refresh-restore-cases">刷新列表</button></div>
    {listLoading && <p role="status">正在读取本机项目…</p>}
    {listError && <p role="alert">{listError}</p>}
    {!listLoading && !listError && !cases.length && <p role="status">本机尚无可列出的项目，请先完成案件脱敏。</p>}
    {!!cases.length && <div className="restore-case-list" role="radiogroup" aria-labelledby="artifact-restore-title">
      {cases.map(item => <label className="restore-case" key={item.workspaceId}>
        <input type="radio" name="restore-case" value={item.workspaceId} data-restore-case={item.workspaceId}
          checked={selectedId === item.workspaceId} disabled={disabled || busy}
          onChange={() => { clearResult(); setSelectedId(item.workspaceId); }} />
        <span className="restore-case-copy"><strong>{item.caseLabel}</strong>
          <small>更新于 <time dateTime={item.updatedAt}>{dateFormat.format(new Date(item.updatedAt))}</time>
            {duplicateLabels.has(item.caseLabel) && <> · 编号 {item.workspaceId.slice(0, 8)}</>}</small></span>
        <span className="restore-case-state" data-state={item.status}>{statusLabels[item.status]} · {
          item.status === 'needs-unlock' ? '解锁后可用' : item.status === 'needs-migration' ? '需迁移' : `已确认代称 ${item.tokenCount} 种`}</span>
      </label>)}
    </div>}
    {!!cases.length && !selected && <p role="status">请先选中产物对应的项目。</p>}
    {selected?.status === 'empty' && <p role="status">这个项目尚无可用代称，请在步骤 03 确认复核结果。</p>}
    {(selected?.status === 'needs-unlock' || error?.code === 'UNLOCK_REQUIRED') && selected && <div className="restore-unlock">
      <p>请先恢复“{selected.caseLabel}”的内部映射。</p>
      <button type="button" className="secondary-button" disabled={disabled || busy}
        onClick={() => void openProject('unlock')} data-action="open-restore-unlock">前往步骤 04 恢复内部映射</button>
    </div>}
    {selected?.status === 'needs-migration' && <div className="restore-unlock">
      <p>“{selected.caseLabel}”使用旧格式。可在迁移工具中校验来源并创建新版副本。</p>
      <button type="button" className="secondary-button" disabled={disabled || busy}
        onClick={() => void openProject('migration')} data-action="open-restore-migration">打开本案迁移工具</button>
    </div>}
    <label>输出格式<select data-restore-format value={outputFormat} disabled={disabled || busy}
      onChange={event => setOutputFormat(event.target.value as ArtifactOutputFormat)}>
      <option value="docx">Word 文档（.docx）</option>
      <option value="original">文本 / Markdown（原方式）</option>
    </select></label>
    <p className="restore-provenance-note">Word 可编辑，支持标题、段落、常见加粗、列表和表格。粘贴正文按 Markdown 排版；TXT 保留普通段落。输入 Word 尽量保留正文基本排版；不保留图片、页眉页脚、文本框、批注、修订历史、域和嵌入对象等复杂内容，请核对后使用。原方式将 Word 正文和表格另存为 Markdown。</p>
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
      <p>支持 .md、.txt 和 .docx。选好产物后，为整批文件选择一个私有输出目录。将按所选输出格式新建文件，不覆盖原件。</p>
      <div className="restore-actions">
        <button type="button" className="primary-button" disabled={locked} data-action="restore-file"
          onClick={() => void restore('batch-files')}>选择多个文件（可多选）</button>
        <button type="button" className="secondary-button" disabled={locked} data-action="restore-folder"
          onClick={() => void restore('batch-folder')}>选择产物文件夹</button>
      </div>
    </>}
    {busy && <p role="status">正在本机处理…</p>}
    {error && <p role="alert" className="workspace-error" data-restore-error>{error.message}</p>}
    {files && selected && <BatchReport files={files} caseLabel={selected.caseLabel} />}
    {result && <div className="restore-result">
      <p role="status" data-restore-count>已还原 {result.count} 处。</p>
      <p className="restore-provenance-note">来源未自动校验：请核对所选项目{selected ? `「${selected.caseLabel}」` : ''}与导出版本一致后再对外使用。</p>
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
      {result.savedPath && <p role="status" data-restore-saved>已保存文件 <code>{result.savedPath}</code></p>}
    </div>}
    {notice && <p role="status">{notice}</p>}
  </section>;
}
