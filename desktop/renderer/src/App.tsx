import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { networkSignal, stageFromHash, stages } from './shell-model.ts';
import { StatusPanel } from './StatusPanel';
import { WorkspacePanel } from './WorkspacePanel';
import { MigrationPanel } from './MigrationPanel';
import { ImportPanel } from './ImportPanel';
import { RecognitionPanel } from './RecognitionPanel';
import { CaseRecognitionPanel } from './CaseRecognitionPanel';
import { ReviewPanel } from './ReviewPanel';
import { CaseReviewActionsPanel } from './CaseReviewActionsPanel';
import { ManualWorkbenchPanel } from './ManualWorkbenchPanel';
import { RegionPlanPanel } from './RegionPlanPanel';
import { ReleasePanel } from './ReleasePanel';
import type { WorkspaceSummary } from '../../shared/workspace-contract.ts';
import { subscribeWorkspaceRequests, workspaceRequestsInFlight } from './workspace-inflight.ts';

function subscribeRoute(listener: () => void): () => void {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}
const routeSnapshot = () => stageFromHash(window.location.hash);
function subscribeNetwork(listener: () => void): () => void {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}
const networkSnapshot = () => networkSignal(navigator.onLine);
const networkLabels = { online: '系统网络可用', offline: '系统网络已断开', unknown: '系统网络状态未知' };

export function App(): React.JSX.Element {
  const [workspace, setWorkspace] = useState<WorkspaceSummary | null>(null);
  const [workspaceBusy, setWorkspaceBusy] = useState(true);
  const [migrationBusy,setMigrationBusy]=useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [recognitionBusy, setRecognitionBusy] = useState(false);
  const [caseRecognitionBusy, setCaseRecognitionBusy] = useState(false);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewActionsBusy, setReviewActionsBusy] = useState(false);
  const [manualBusy, setManualBusy] = useState(false);
  const [manualToolsOpen, setManualToolsOpen] = useState(false);
  useEffect(() => { if (manualBusy) setManualToolsOpen(true); }, [manualBusy]);
  const [fontScale, setFontScale] = useState<'standard' | 'large' | 'largest'>(() => {
    try {
      const saved = globalThis.localStorage?.getItem('case-redactor:font-scale');
      return saved === 'large' || saved === 'largest' ? saved : 'standard';
    } catch { return 'standard'; }
  });
  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);
  const updateFontScale = (next: 'standard' | 'large' | 'largest') => {
    setFontScale(next);
    try { globalThis.localStorage?.setItem('case-redactor:font-scale', next); } catch { /* ignore */ }
  };
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  };
  const [regionBusy, setRegionBusy] = useState(false);
  const [releaseBusy, setReleaseBusy] = useState(false);
  const [workspaceToolsOpen, setWorkspaceToolsOpen] = useState(true);
  const workspaceId = workspace?.workspaceId;
  useEffect(() => { setWorkspaceToolsOpen(!workspaceId); }, [workspaceId]);
  useEffect(() => {
    // Keep failures and cancellation feedback visible after an operation finishes.
    if (workspaceBusy || migrationBusy) setWorkspaceToolsOpen(true);
  }, [workspaceBusy, migrationBusy]);
  // The workspace controller is single-flight, so "is the channel busy" is part of the same decision
  // as the panels' own claims - and it is the only term that survives a panel which unmounted while
  // its request was still running.  Without it the buttons stay usable while Main would refuse the
  // click: the 15e reading of 2026-09-23 is exactly that (`打开已有工作区` clicked with `disabled`
  // false, refused `BUSY` by a `list-imports` the page itself had left in flight).  See
  // `workspace-inflight.ts`.
  const workspaceChannelBusy = useSyncExternalStore(subscribeWorkspaceRequests, workspaceRequestsInFlight) > 0;
  const stage = useSyncExternalStore(subscribeRoute, routeSnapshot);
  const network = useSyncExternalStore(subscribeNetwork, networkSnapshot);
  const index = stages.indexOf(stage);
  const operationBusy = workspaceBusy || migrationBusy || importBusy || recognitionBusy ||
    caseRecognitionBusy || reviewBusy || reviewActionsBusy || manualBusy || regionBusy ||
    releaseBusy || workspaceChannelBusy;
  const caseLabel = workspace?.caseLabel ?? '未打开案件';
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStage = useRef(stage);
  useEffect(() => {
    if (previousStage.current !== stage) heading.current?.focus();
    previousStage.current = stage;
  }, [stage]);

  return (
    <div className="app-shell soft-cards-shell" data-font={fontScale}>
      <a className="skip-link" href="#workspace-main" onClick={(event) => {
        event.preventDefault(); document.getElementById('workspace-main')?.focus();
      }}>跳到主要内容</a>
      <header className="titlebar">
        <div className="brand-lockup" aria-label="卷宗工作台">
          <span className="brand-mark" aria-hidden="true">卷</span>
          <div><strong>卷宗工作台</strong><span>案件材料脱敏工作区</span></div>
        </div>
        <div className="connection-state">
          <div className="global-tools" aria-label="界面工具">
            <label className="font-control">字号 <select aria-label="字号" data-action="font-scale" value={fontScale} onChange={(e) => updateFontScale(e.target.value as 'standard' | 'large' | 'largest')}>
              <option value="standard">标准</option>
              <option value="large">放大</option>
              <option value="largest">特大</option>
            </select></label>
            <button type="button" className="header-button" data-action="toggle-fullscreen" aria-pressed={isFullscreen} onClick={toggleFullscreen}>{isFullscreen ? '退出全屏' : '全屏'}</button>
          </div>
          {import.meta.env.DEV ? <small className="development-badge">开发模式</small> : null}
          <div className="offline-state"><span aria-hidden="true" />离线工作模式</div>
          <small className="network-signal" role="status" data-network={network}
            title="仅为系统连接信号，未探测互联网；不影响本机功能。">{networkLabels[network]} · 无需联网</small>
        </div>
      </header>
      <aside className="workflow-rail" aria-label="案件处理流程">
        <div className="rail-heading"><p>处理流程</p><span>4 个步骤</span></div>
        <nav aria-label="四步导航">
          <ol>
            {stages.map((item, itemIndex) => (
              <li key={item.id}>
                <a href={`#${item.id}`} aria-current={item === stage ? 'step' : undefined}>
                  <span className="stage-index" aria-hidden="true">{String(itemIndex + 1).padStart(2, '0')}</span>
                  <span className="stage-copy"><strong>{item.label}</strong><small>{item.note}</small></span>
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <div className="rail-footnote">
          <strong>隐私边界</strong><p>原始材料不会离开本机，发布前须经律师确认。</p>
        </div>
      </aside>
      <div className="main-row">
        <aside className="task-board" aria-label="当前任务看板">
          <div className="task-board-heading"><h2>任务看板</h2><span>当前案件</span></div>
          <div className="board-cards">
            <div className="stat-card">
              <span className="stat-icon" aria-hidden="true" />
              <div><small>当前案件</small><strong data-board-case title={caseLabel}>{caseLabel}</strong></div>
            </div>
            <div className="stat-card">
              <span className="stat-icon" aria-hidden="true" />
              <div><small>正在浏览</small><strong data-board-stage>{stage.label}</strong></div>
            </div>
            <div className="stat-card" data-busy={operationBusy}>
              <span className="stat-icon" aria-hidden="true" />
              <div><small>当前操作</small><strong data-board-state role="status">{operationBusy ? '处理中' : '等待操作'}</strong></div>
            </div>
          </div>
          <p className="board-note">按上方步骤处理案件。材料数量、处理结果与错误详情可在右侧对应板块查看。</p>
          <div className="board-principles"><strong>发布前请复核</strong><p>确认脱敏结果后，再进入导出与受控发布。</p></div>
        </aside>
        <main id="workspace-main" className="workspace" tabIndex={-1}>
          <div className="workspace-heading">
            <div>
              <p className="eyebrow">案件材料 / {String(index + 1).padStart(2, '0')}</p>
              <h1 ref={heading} tabIndex={-1}>{stage.heading}</h1>
              <p className="heading-copy">{stage.description}</p>
            </div>
            <p className="runtime-status"><span aria-hidden="true" />核心运行时：可在状态检查中查看</p>
          </div>
          <details className="workspace-tools" open={workspaceToolsOpen || workspaceBusy || migrationBusy}
            onToggle={(event) => setWorkspaceToolsOpen(event.currentTarget.open)}>
            <summary><strong>案件与工作区</strong>
              <span>{workspace?.caseLabel ?? '创建或打开本地案件'}</span>
              {workspaceId ? <code title={workspaceId} aria-label={`工作区编号：${workspaceId}`}>{workspaceId.slice(0, 8)}</code> : null}
              {workspaceBusy || migrationBusy ? <small role="status">正在处理工作区操作…</small> : null}
            </summary>
            <WorkspacePanel workspace={workspace} onWorkspaceChange={setWorkspace} onBusyChange={setWorkspaceBusy} disabled={migrationBusy||importBusy || recognitionBusy || caseRecognitionBusy || reviewBusy || reviewActionsBusy || manualBusy || regionBusy || releaseBusy || workspaceChannelBusy} />
            <MigrationPanel workspace={workspace} onWorkspaceChange={setWorkspace} onBusyChange={setMigrationBusy}
              disabled={workspaceBusy||importBusy||recognitionBusy||caseRecognitionBusy||reviewBusy||reviewActionsBusy||manualBusy||regionBusy||releaseBusy||workspaceChannelBusy}/>
          </details>
          {workspace?.storageFormat!=='legacy-v1'&&!migrationBusy?<>
          {stage.id === 'import' ? <ImportPanel workspace={workspace} onWorkspaceChange={setWorkspace} onBusyChange={setImportBusy} disabled={workspaceBusy || workspaceChannelBusy} hidden={false} /> : null}
          {stage.id === 'recognize' && !workspaceBusy ? <RecognitionPanel workspace={workspace} onBusyChange={setRecognitionBusy} disabled={importBusy || caseRecognitionBusy} /> : null}
          {stage.id === 'recognize' && !workspaceBusy ? <CaseRecognitionPanel workspace={workspace}
            onBusyChange={setCaseRecognitionBusy} disabled={importBusy || recognitionBusy || workspaceChannelBusy} /> : null}
          {stage.id === 'review' && !workspaceBusy ? <ReviewPanel workspace={workspace} onBusyChange={setReviewBusy} disabled={workspaceChannelBusy || importBusy || recognitionBusy || caseRecognitionBusy || reviewActionsBusy || manualBusy || regionBusy} /> : null}
          {stage.id === 'review' && !workspaceBusy ? <CaseReviewActionsPanel workspace={workspace}
            onBusyChange={setReviewActionsBusy} disabled={workspaceChannelBusy || importBusy || recognitionBusy || caseRecognitionBusy || reviewBusy || manualBusy || regionBusy} /> : null}
          {stage.id === 'review' && !workspaceBusy ? <details className="advanced-tools" data-manual-tools
            open={manualToolsOpen || manualBusy} onToggle={(event) => {
              if (manualBusy && !event.currentTarget.open) event.currentTarget.open = true;
              setManualToolsOpen(event.currentTarget.open);
            }}>
            <summary>补充遗漏内容（人工选词与规则）</summary>
            <ManualWorkbenchPanel workspace={workspace}
            onBusyChange={setManualBusy} disabled={workspaceChannelBusy || importBusy || recognitionBusy || caseRecognitionBusy || reviewBusy || reviewActionsBusy || regionBusy} />
            </details> : null}
          {stage.id === 'review' && !workspaceBusy ? <RegionPlanPanel workspace={workspace}
            onBusyChange={setRegionBusy} disabled={workspaceChannelBusy || importBusy || recognitionBusy || caseRecognitionBusy || reviewBusy || reviewActionsBusy || manualBusy} /> : null}
          {stage.id === 'publish' && !workspaceBusy ? <ReleasePanel workspace={workspace}
            onBusyChange={setReleaseBusy} disabled={workspaceChannelBusy || importBusy || recognitionBusy || caseRecognitionBusy || reviewBusy || reviewActionsBusy || manualBusy || regionBusy || releaseBusy} /> : null}
          </>:null}
          <div className="step-footer" data-step-footer>
            {index > 0 ? <a href={`#${stages[index - 1].id}`} className="secondary-button step-footer-link">← 返回{stages[index - 1].label}</a> : <p>保留案件事实，控制身份信息。</p>}
            {index < stages.length - 1 ? <a href={`#${stages[index + 1].id}`} className="primary-button step-footer-link">下一步：{stages[index + 1].label} →</a> : <p>最终决定，始终由律师作出。</p>}
          </div>
          <StatusPanel />

        </main>
        <nav className="stage-navigation" aria-label="步骤切换">
          <span className="nav-hint">浏览步骤不会执行材料处理</span>
          <div>
            {index > 0 ? <a href={`#${stages[index - 1].id}`} className="text-link" data-action="previous-stage">← 上一步</a> : null}
            {index < stages.length - 1 ? <a href={`#${stages[index + 1].id}`} className="text-link" data-action="next-stage">查看下一步 →</a> : null}
          </div>
        </nav>
      </div>
      <footer className="app-statusbar">
        <span className="local-mode">材料仅在本机处理</span>
        <section className="assurance-strip" aria-label="处理原则">
          <div><span>01</span><p><strong>本机处理</strong><small>材料不上传互联网</small></p></div>
          <div><span>02</span><p><strong>律师复核</strong><small>替换结果逐项确认</small></p></div>
          <div><span>03</span><p><strong>受控发布</strong><small>仅输出已确认材料</small></p></div>
        </section>
      </footer>
    </div>
  );
}
