import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { networkSignal, recoveryHash, stageFromHash, stages } from './shell-model.ts';
import { StatusPanel } from './StatusPanel';
import { WorkspacePanel } from './WorkspacePanel';
import { MigrationPanel } from './MigrationPanel';
import { ImportPanel } from './ImportPanel';
import { RecognitionPanel } from './RecognitionPanel';
import { clearRecognitionCache } from './recognition-cache.ts';
import { CaseRecognitionPanel } from './CaseRecognitionPanel';
import { CaseReviewActionsPanel } from './CaseReviewActionsPanel';
import { ManualWorkbenchPanel } from './ManualWorkbenchPanel';
import { RegionPlanPanel } from './RegionPlanPanel';
import { ReleasePanel } from './ReleasePanel';
import { ArtifactRestorePanel } from './ArtifactRestorePanel';
import { StepGuide } from './StepGuide';
import { TaskBoardProjects } from './TaskBoardProjects';
import type { WorkspaceSummary } from '../../shared/workspace-contract.ts';
import { subscribeWorkspaceRequests, workspaceRequestsInFlight } from './workspace-inflight.ts';

function subscribeRoute(listener: () => void): () => void {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}
const routeSnapshot = () => window.location.hash;
const stepNumber = (number: number) => String(number).padStart(2, '0');
const wideGuideQuery = '(min-width: 1200px)';
const wideGuideSnapshot = () => window.matchMedia(wideGuideQuery).matches;
function subscribeGuideLayout(listener: () => void): () => void {
  const media = window.matchMedia(wideGuideQuery);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}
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
  const [reviewActionsBusy, setReviewActionsBusy] = useState(false);
  const [manualBusy, setManualBusy] = useState(false);
  const [reviewVersion, setReviewVersion] = useState(0);
  const [manualVersion, setManualVersion] = useState(0);
  const [advancedHost, setAdvancedHost] = useState<HTMLDivElement | null>(null);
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
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [projectsBusy, setProjectsBusy] = useState(false);
  const [projectsVersion, setProjectsVersion] = useState(0);
  const [restoreCaseLabel, setRestoreCaseLabel] = useState<string | null>(null);
  const unlockDraft = useRef<{ workspaceId: string; text: string; mode: 'file' | 'text' } | null>(null);
  const [workspaceToolsOpen, setWorkspaceToolsOpen] = useState(true);
  const workspaceId = workspace?.workspaceId;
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
  const hash = useSyncExternalStore(subscribeRoute, routeSnapshot);
  const stage = stageFromHash(hash);
  const showWorkspaceSetup = (!workspaceId && stage.id !== 'restore') || workspace?.storageFormat === 'legacy-v1';
  useEffect(() => { setWorkspaceToolsOpen(showWorkspaceSetup); }, [workspaceId, showWorkspaceSetup]);
  useEffect(() => {
    if ((hash !== recoveryHash && hash !== '#restore') || unlockDraft.current?.workspaceId !== workspaceId) unlockDraft.current = null;
  }, [hash, workspaceId]);
  const wideGuide = useSyncExternalStore(subscribeGuideLayout, wideGuideSnapshot);
  const network = useSyncExternalStore(subscribeNetwork, networkSnapshot);
  const index = stages.indexOf(stage);
  const operationBusy = workspaceBusy || migrationBusy || importBusy || recognitionBusy ||
    caseRecognitionBusy || reviewActionsBusy || manualBusy || regionBusy ||
    releaseBusy || restoreBusy || projectsBusy || workspaceChannelBusy;
  const caseLabel = stage.id === 'restore' ? restoreCaseLabel ?? '尚未选择' : workspace?.caseLabel ?? '未打开案件';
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
          <div className="offline-state" role="status" data-network={network}
            title={`${networkLabels[network]} · 无需联网`}><span aria-hidden="true" />离线工作模式</div>
        </div>
      </header>
      <aside className="workflow-rail" aria-label="案件处理流程">
        <div className="rail-heading"><p>处理流程</p><span>{stages.length} 个步骤</span></div>
        <nav aria-label="五步导航">
          <ol>
            {stages.map((item, itemIndex) => (
              <li key={item.id}>
                <a href={`#${item.id}`} aria-current={item === stage ? 'step' : undefined}>
                  <span className="stage-index" aria-hidden="true">{stepNumber(itemIndex + 1)}</span>
                  <span className="stage-copy"><strong>{item.label}</strong><small>{item.note}</small></span>
                </a>
              </li>
            ))}
          </ol>
        </nav>
      </aside>
      <div className="main-row">
        <aside className="task-board" aria-label="当前任务看板">
          <div className="task-board-heading"><h2>任务看板</h2></div>
          <div className="board-cards">
            <div className="stat-card">
              <span className="stat-icon" aria-hidden="true" />
              <div><small>{stage.id === 'restore' ? '复敏项目' : '当前案件'}</small><strong data-board-case title={caseLabel}>{caseLabel}</strong></div>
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
          <TaskBoardProjects
            activeWorkspaceId={workspaceId ?? null}
            refreshKey={`${workspaceId ?? ''}:${workspace?.revision ?? 0}:${stage.id}:${releaseBusy ? '1' : '0'}:${projectsVersion}`}
            disabled={operationBusy}
            onBusyChange={setProjectsBusy}
            onWorkspaceChange={setWorkspace}
            onProjectsChanged={() => { clearRecognitionCache(); setProjectsVersion((v) => v + 1); }}
          />
        </aside>
        <main id="workspace-main" className="workspace" data-stage={stage.id} tabIndex={-1}>
          <div className="workspace-heading">
            <div>
              <p className="eyebrow">步骤 {stepNumber(index + 1)} / {stepNumber(stages.length)}</p>
              <h1 ref={heading} tabIndex={-1}>{stage.heading}</h1>
              <p className="heading-copy">{stage.description}</p>
            </div>
          </div>
          {!wideGuide && <StepGuide stage={stage.id} compact />}
          <details className="workspace-tools" open={workspaceToolsOpen || workspaceBusy || migrationBusy}
            onToggle={(event) => setWorkspaceToolsOpen(event.currentTarget.open)}>
            <summary><strong>案件与工作区</strong>
              <span>{workspace?.caseLabel ?? '创建或打开本地案件'}</span>
              {workspaceId ? <code title={workspaceId} aria-label={`工作区编号：${workspaceId}`}>{workspaceId.slice(0, 8)}</code> : null}
              {workspaceBusy || migrationBusy ? <small role="status">正在处理工作区操作…</small> : null}
            </summary>
            <WorkspacePanel workspace={workspace} onWorkspaceChange={setWorkspace} onBusyChange={setWorkspaceBusy} disabled={migrationBusy||importBusy || recognitionBusy || caseRecognitionBusy || reviewActionsBusy || manualBusy || regionBusy || releaseBusy || restoreBusy || workspaceChannelBusy} />
            <MigrationPanel workspace={workspace} onWorkspaceChange={setWorkspace} onBusyChange={setMigrationBusy}
              disabled={workspaceBusy||importBusy||recognitionBusy||caseRecognitionBusy||reviewActionsBusy||manualBusy||regionBusy||releaseBusy||restoreBusy||workspaceChannelBusy}/>
          </details>
          {workspace?.storageFormat!=='legacy-v1'&&!migrationBusy?<>
          {stage.id === 'import' ? <ImportPanel workspace={workspace} onWorkspaceChange={setWorkspace} onBusyChange={setImportBusy} disabled={workspaceBusy || workspaceChannelBusy} hidden={false} /> : null}
          {stage.id === 'recognize' && !workspaceBusy ? <RecognitionPanel workspace={workspace} onBusyChange={setRecognitionBusy} disabled={importBusy || caseRecognitionBusy} /> : null}
          {stage.id === 'recognize' && !workspaceBusy ? <CaseRecognitionPanel workspace={workspace}
            onBusyChange={setCaseRecognitionBusy} disabled={importBusy || recognitionBusy || workspaceChannelBusy} /> : null}
          {stage.id === 'review' && !workspaceBusy ? <CaseReviewActionsPanel key={workspaceId} workspace={workspace}
            onManualChanged={() => setManualVersion(version => version + 1)}
            onBusyChange={setReviewActionsBusy} refreshVersion={reviewVersion}
            disabled={workspaceChannelBusy || importBusy || recognitionBusy || caseRecognitionBusy || manualBusy || regionBusy}
            renderConfirmation={displayedReview => <RegionPlanPanel workspace={workspace}
              displayedReview={displayedReview} advancedHost={advancedHost} onBusyChange={setRegionBusy}
              disabled={workspaceChannelBusy || importBusy || recognitionBusy || caseRecognitionBusy || reviewActionsBusy || manualBusy} />}
            advancedTools={<>
              <details className="advanced-tools" data-manual-tools open={manualToolsOpen || manualBusy}
                onToggle={(event) => {
                  if (manualBusy && !event.currentTarget.open) event.currentTarget.open = true;
                  setManualToolsOpen(event.currentTarget.open);
                }}>
                <summary>补充遗漏内容（人工选词与规则）</summary>
                <ManualWorkbenchPanel key={manualVersion} workspace={workspace}
                  onChanged={() => setReviewVersion(version => version + 1)}
                  onBusyChange={setManualBusy}
                  disabled={workspaceChannelBusy || importBusy || recognitionBusy || caseRecognitionBusy || reviewActionsBusy || regionBusy} />
              </details>
              <div ref={setAdvancedHost} />
            </>} /> : null}
          {stage.id === 'publish' && !workspaceBusy ? <ReleasePanel key={workspaceId} workspace={workspace}
            openRecovery={hash === recoveryHash} onBusyChange={setReleaseBusy} disabled={operationBusy} /> : null}
          </>:null}
          {stage.id === 'restore' && !workspaceBusy && !migrationBusy ? <ArtifactRestorePanel key={`${workspaceId ?? ''}:${projectsVersion}`}
            workspace={workspace} onSelectedCaseChange={setRestoreCaseLabel}
            initialDraft={workspaceId && unlockDraft.current?.workspaceId === workspaceId ? unlockDraft.current : null}
            onBusyChange={setRestoreBusy} disabled={operationBusy} onOpenProject={(opened, target, text, mode) => {
              setWorkspace(opened);
              if (window.location.hash !== '#restore') return;
              if (target === 'unlock') {
                unlockDraft.current = { workspaceId: opened.workspaceId, text, mode };
                window.location.hash = recoveryHash;
              } else {
                setWorkspaceToolsOpen(true);
                window.location.hash = '#import';
              }
            }} /> : null}
          <nav className="stage-navigation step-footer" aria-label="步骤切换" data-step-footer>
            {index > 0 ? <a href={`#${stages[index - 1].id}`} className="secondary-button step-footer-link" data-action="previous-stage">← {stepNumber(index)} {stages[index - 1].label}</a> : <span />}
            {index < stages.length - 1 ? <a href={`#${stages[index + 1].id}`} className="primary-button step-footer-link" data-action="next-stage">下一步：{stepNumber(index + 2)} {stages[index + 1].label} →</a> : <span />}
          </nav>
          <StatusPanel />

        </main>
        {wideGuide && <StepGuide stage={stage.id} />}
      </div>
      <footer className="app-statusbar">
        <span className="local-mode">本机离线处理 · 律师逐项复核 · 受控发布</span>
      </footer>
    </div>
  );
}
