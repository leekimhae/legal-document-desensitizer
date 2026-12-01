import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { LocalProject } from '../../shared/project-contract.ts';
import { workspaceResponseSchema, type WorkspaceSummary } from '../../shared/workspace-contract.ts';
import { noteWorkspaceRequestFinished, noteWorkspaceRequestStarted } from './workspace-inflight.ts';

const statusLabels: Record<LocalProject['status'], string> = {
  exported: '已导出',
  'in-progress': '进行中',
  'needs-migration': '待迁移',
};

export function TaskBoardProjects({
  activeWorkspaceId,
  refreshKey,
  disabled,
  onBusyChange,
  onWorkspaceChange,
  onProjectsChanged,
}: {
  activeWorkspaceId: string | null;
  refreshKey: string;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  onWorkspaceChange: (workspace: WorkspaceSummary | null) => void;
  onProjectsChanged?: () => void;
}): React.JSX.Element {
  const [projects, setProjects] = useState<LocalProject[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState('');
  const searchId = useId();
  const searchInput = useRef<HTMLInputElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);

  useEffect(() => { if (searchOpen) searchInput.current?.focus(); }, [searchOpen]);

  function closeSearch(): void {
    setSearchOpen(false);
    setSearch('');
    searchButton.current?.focus();
  }
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (copyTimer.current) clearTimeout(copyTimer.current);
      onBusyChange(false);
    };
  }, [onBusyChange]);

  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);

  const loadProjects = useCallback(async () => {
    if (!window.caseProjects) return;
    setLoading(true);
    try {
      const response = await window.caseProjects.request({
        protocolVersion: 1,
        requestId: crypto.randomUUID(),
        action: 'list',
      });
      if (!mounted.current) return;
      if (response.ok && 'projects' in response.result) {
        setProjects(response.result.projects);
        setError('');
      } else if (!response.ok) {
        setError(response.error.message);
      }
    } catch {
      if (mounted.current) setError('无法读取本机项目列表。');
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects, refreshKey]);

  const labelCounts = new Map<string, number>();
  for (const item of projects) {
    labelCounts.set(item.caseLabel, (labelCounts.get(item.caseLabel) ?? 0) + 1);
  }

  function displayProjectLabel(item: LocalProject): string {
    return (labelCounts.get(item.caseLabel) ?? 0) > 1
      ? `${item.caseLabel} (${item.workspaceId.slice(0, 6)})` : item.caseLabel;
  }
  const query = search.trim().toLocaleLowerCase();
  const visibleProjects = query
    ? projects.filter((item) => displayProjectLabel(item).toLocaleLowerCase().includes(query)) : projects;

  async function openProject(item: LocalProject): Promise<void> {
    if (disabled || busy || item.workspaceId === activeWorkspaceId) return;
    const requestId = crypto.randomUUID();
    setBusy(true);
    setError('');
    setFeedback('');
    noteWorkspaceRequestStarted(requestId);
    try {
      const raw = await window.caseWorkspace.request({
        protocolVersion: 1,
        requestId,
        action: 'open-registered',
        workspaceId: item.workspaceId,
      });
      if (!mounted.current) return;
      const parsed = workspaceResponseSchema.safeParse(raw);
      if (parsed.success && parsed.data.ok && parsed.data.workspace) {
        onWorkspaceChange(parsed.data.workspace);
        setFeedback(`已切换到「${item.caseLabel}」`);
      } else if (parsed.success && !parsed.data.ok) {
        setError(`${parsed.data.error.message}（${parsed.data.error.code}）`);
      } else {
        setError('打开项目失败，请稍后重试。');
      }
    } catch {
      if (mounted.current) setError('打开项目失败，请稍后重试。');
    } finally {
      noteWorkspaceRequestFinished(requestId);
      if (mounted.current) setBusy(false);
    }
  }

  async function copyDirectory(item: LocalProject): Promise<void> {
    if (busy || !window.caseProjects) return;
    setError('');
    try {
      const response = await window.caseProjects.request({
        protocolVersion: 1,
        requestId: crypto.randomUUID(),
        action: 'copy-directory',
        workspaceId: item.workspaceId,
      });
      if (!mounted.current) return;
      if (response.ok && 'copied' in response.result) {
        setCopiedId(item.workspaceId);
        setFeedback(`已复制「${item.caseLabel}」发布目录`);
        if (copyTimer.current) clearTimeout(copyTimer.current);
        copyTimer.current = setTimeout(() => {
          if (mounted.current) setCopiedId((prev) => (prev === item.workspaceId ? null : prev));
        }, 2500);
      } else if (!response.ok) {
        setError(response.error.message);
      }
    } catch {
      if (mounted.current) setError('复制目录失败。');
    }
  }

  async function removeProject(item: LocalProject): Promise<void> {
    if (disabled || busy || !window.caseProjects) return;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      const response = await window.caseProjects.request({
        protocolVersion: 1,
        requestId: crypto.randomUUID(),
        action: 'remove',
        workspaceId: item.workspaceId,
      });
      if (!mounted.current) return;
      if (response.ok && 'cancelled' in response.result) {
        setFeedback('已取消移除。');
      } else if (response.ok && 'workspace' in response.result) {
        if (activeWorkspaceId === item.workspaceId) onWorkspaceChange(response.result.workspace);
        setFeedback(`已移除「${item.caseLabel}」`);
        onProjectsChanged?.();
        await loadProjects();
      } else if (!response.ok) {
        setError(`${response.error.message}（${response.error.code}）`);
      }
    } catch {
      if (mounted.current) setError('移除项目失败。');
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <section className="task-projects" aria-label="本机项目" data-task-projects>
      <div className="task-projects-heading">
        <h3>本机项目 <span>{projects.length}</span></h3>
        <button type="button" className="task-project-search-toggle" data-action="toggle-project-search"
          ref={searchButton} aria-label={searchOpen ? '收起项目搜索' : '搜索本机项目'}
          title={searchOpen ? '收起搜索并显示全部项目（Esc）' : '按案件名称搜索本机项目'}
          aria-expanded={searchOpen} aria-controls={searchId}
          onClick={() => { if (searchOpen) closeSearch(); else setSearchOpen(true); }}>
          <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <circle cx="8.5" cy="8.5" r="5.5" /><path d="m12.5 12.5 4 4" />
          </svg>
        </button>
        <button type="button" className="task-project-refresh" data-action="refresh-projects"
          disabled={loading || busy} onClick={() => void loadProjects()}>
          {loading ? '刷新中' : '刷新'}
        </button>
      </div>
      <div id={searchId} className="task-project-search" hidden={!searchOpen}
        onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); closeSearch(); } }}>
        <label htmlFor={`${searchId}-input`}>搜索案件名称</label>
        <div className="task-project-search-field">
          <input id={`${searchId}-input`} ref={searchInput} type="search" value={search}
            placeholder="输入案件名称" data-project-search-input
            onChange={(event) => setSearch(event.target.value)} />
          <button type="button" className="task-project-refresh" data-action="clear-project-search"
            disabled={!search} onClick={() => { setSearch(''); searchInput.current?.focus(); }}>清空</button>
        </div>
      </div>
      {error ? <p role="alert" className="task-projects-error" data-projects-error>{error}</p> : null}
      {feedback ? <p role="status" className="task-projects-feedback" data-projects-feedback>{feedback}</p> : null}
      {projects.length === 0 ? (
        <p className="task-projects-empty">{loading ? '正在读取项目…' : '暂无本机项目'}</p>
      ) : visibleProjects.length === 0 ? (
        <p role="status" className="task-projects-empty" data-project-search-empty>没有匹配的本机项目</p>
      ) : (
        <ul className="task-projects-list" data-projects-list>
          {visibleProjects.map((item) => {
            const isActive = item.workspaceId === activeWorkspaceId;
            const displayLabel = displayProjectLabel(item);
            return (
              <li key={item.workspaceId} className="task-project-item" data-project-id={item.workspaceId}
                data-project-status={item.status} data-active={isActive ? 'true' : undefined}>
                <button type="button" className="task-project-select" data-action="open-project"
                  disabled={disabled || busy || isActive} onClick={() => void openProject(item)}
                  title={isActive ? '当前已打开' : `切换到「${displayLabel}」继续处理`}>
                  <span className="task-project-top">
                    <strong>{displayLabel}</strong>
                    <span className={`project-pill project-pill-${item.status}`}>{statusLabels[item.status]}</span>
                  </span>
                  <small className="task-project-meta">{item.publishRootName}</small>
                </button>
                <div className="task-project-actions">
                  <button type="button" className="task-project-btn" data-action="copy-project-dir"
                    disabled={busy} onClick={() => void copyDirectory(item)}>
                    {copiedId === item.workspaceId ? '已复制' : '复制目录'}
                  </button>
                  <button type="button" className="task-project-btn task-project-remove" data-action="remove-project"
                    disabled={disabled || busy} onClick={() => void removeProject(item)}>
                    移除
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
