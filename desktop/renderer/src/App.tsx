import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { networkSignal, stageFromHash, stages } from './shell-model.ts';
import { StatusPanel } from './StatusPanel';
import { WorkspacePanel } from './WorkspacePanel';
import { ImportPanel } from './ImportPanel';
import { RecognitionPanel } from './RecognitionPanel';
import { CaseRecognitionPanel } from './CaseRecognitionPanel';
import { ReviewPanel } from './ReviewPanel';
import { CaseReviewActionsPanel } from './CaseReviewActionsPanel';
import { ManualWorkbenchPanel } from './ManualWorkbenchPanel';
import { RegionPlanPanel } from './RegionPlanPanel';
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
  const [importBusy, setImportBusy] = useState(false);
  const [recognitionBusy, setRecognitionBusy] = useState(false);
  const [caseRecognitionBusy, setCaseRecognitionBusy] = useState(false);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewActionsBusy, setReviewActionsBusy] = useState(false);
  const [manualBusy, setManualBusy] = useState(false);
  const [regionBusy, setRegionBusy] = useState(false);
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
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStage = useRef(stage);
  useEffect(() => {
    if (previousStage.current !== stage) heading.current?.focus();
    previousStage.current = stage;
  }, [stage]);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#workspace-main" onClick={(event) => {
        event.preventDefault(); document.getElementById('workspace-main')?.focus();
      }}>跳到主要内容</a>
      <header className="titlebar">
        <div className="brand-lockup" aria-label="卷宗工作台">
          <span className="brand-mark" aria-hidden="true">卷</span>
          <div><strong>卷宗工作台</strong><span>案件材料脱敏工作区</span></div>
        </div>
        <div className="connection-state">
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
          {import.meta.env.DEV ? <small className="development-badge">开发模式</small> : null}
        </div>
      </aside>
      <main id="workspace-main" className="workspace" tabIndex={-1}>
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">案件材料 / {String(index + 1).padStart(2, '0')}</p>
            <h1 ref={heading} tabIndex={-1}>{stage.heading}</h1>
            <p className="heading-copy">{stage.description}</p>
          </div>
          <p className="runtime-status" role="status"><span aria-hidden="true" />核心运行时：尚未连接</p>
        </div>
        <WorkspacePanel workspace={workspace} onWorkspaceChange={setWorkspace} onBusyChange={setWorkspaceBusy} disabled={importBusy || recognitionBusy || caseRecognitionBusy || reviewBusy || reviewActionsBusy || manualBusy || regionBusy || workspaceChannelBusy} />
        {stage.id === 'import' ? <ImportPanel workspace={workspace} onWorkspaceChange={setWorkspace} onBusyChange={setImportBusy} disabled={workspaceBusy} hidden={false} /> : null}
        {stage.id === 'recognize' && !workspaceBusy ? <RecognitionPanel workspace={workspace} onBusyChange={setRecognitionBusy} disabled={importBusy || caseRecognitionBusy} /> : null}
        {stage.id === 'recognize' && !workspaceBusy ? <CaseRecognitionPanel workspace={workspace}
          onBusyChange={setCaseRecognitionBusy} disabled={importBusy || recognitionBusy} /> : null}
        {stage.id === 'review' && !workspaceBusy ? <ReviewPanel workspace={workspace} onBusyChange={setReviewBusy} disabled={importBusy || recognitionBusy || caseRecognitionBusy || reviewActionsBusy || manualBusy || regionBusy} /> : null}
        {stage.id === 'review' && !workspaceBusy ? <CaseReviewActionsPanel workspace={workspace}
          onBusyChange={setReviewActionsBusy} disabled={importBusy || recognitionBusy || caseRecognitionBusy || reviewBusy || manualBusy || regionBusy} /> : null}
        {stage.id === 'review' && !workspaceBusy ? <ManualWorkbenchPanel workspace={workspace}
          onBusyChange={setManualBusy} disabled={importBusy || recognitionBusy || caseRecognitionBusy || reviewBusy || reviewActionsBusy || regionBusy} /> : null}
        {stage.id === 'review' && !workspaceBusy ? <RegionPlanPanel workspace={workspace}
          onBusyChange={setRegionBusy} disabled={importBusy || recognitionBusy || caseRecognitionBusy || reviewBusy || reviewActionsBusy || manualBusy} /> : null}
        {stage.id !== 'import' && stage.id !== 'recognize' && stage.id !== 'review' ? <section className="import-card" aria-labelledby="stage-title" data-stage={stage.id}>
          <div className="import-card-copy">
            <p className="card-kicker">步骤 {String(index + 1).padStart(2, '0')}</p>
            <h2 id="stage-title">{stage.title}</h2><p>{stage.detail}</p>
          </div>
          <div className="drop-panel">
            <div className="document-preview" aria-hidden="true"><span /><span /><span /></div>
            <div className="drop-copy"><strong>{stage.empty}</strong><p>{stage.hint}</p></div>
            <button type="button" disabled={!stage.available} aria-describedby="stage-prerequisite"
              data-action="stage-action">{stage.action}</button>
            <span id="stage-prerequisite">{stage.prerequisite}</span>
          </div>
        </section> : null}
        <div className="stage-navigation" aria-label="步骤切换">
          <span>浏览步骤不会执行材料处理</span>
          <div>
            {index > 0 ? <a href={`#${stages[index - 1].id}`} className="text-link" data-action="previous-stage">← 上一步</a> : null}
            {index < stages.length - 1 ? <a href={`#${stages[index + 1].id}`} className="text-link" data-action="next-stage">查看下一步 →</a> : null}
          </div>
        </div>
        <StatusPanel />
        <section className="assurance-strip" aria-label="处理原则">
          <div><span>01</span><p><strong>本机处理</strong><small>材料不上传互联网</small></p></div>
          <div><span>02</span><p><strong>律师复核</strong><small>替换结果逐项确认</small></p></div>
          <div><span>03</span><p><strong>受控发布</strong><small>仅输出已确认材料</small></p></div>
        </section>
      </main>
    </div>
  );
}
