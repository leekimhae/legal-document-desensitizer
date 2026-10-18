import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { applicationIpc } from './ipc.ts';
import { createStatusTask, type TaskPhase } from './status-task.ts';
import { ErrorNotice } from './ErrorNotice';

const labels: Record<TaskPhase, string> = {
  idle: '待检查', running: '检查中', succeeded: '检查完成', cancelled: '已取消', 'timed-out': '已超时', failed: '检查失败',
};
const descriptions: Record<TaskPhase, string> = {
  idle: '检查桌面通信连接，不读取案件材料。', running: '正在等待应用响应，最长 5 秒；可随时取消。',
  succeeded: '桌面 IPC 连接正常；未执行材料处理。', cancelled: '已停止本次状态检查，可重新检查。',
  'timed-out': '未在时限内收到响应，可重试检查。', failed: '本次检查未成功，可查看提示后重试。',
};

export function StatusPanel(): React.JSX.Element {
  const [task] = useState(() => createStatusTask((options) => applicationIpc.getStatus(options)));
  const snapshot = useSyncExternalStore(task.subscribe, task.getSnapshot);
  const [dismissed, setDismissed] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const action = useRef<HTMLButtonElement>(null);
  useEffect(() => () => { task.dispose(); }, [task]);
  const start = () => {
    setDismissed(false);
    void task.start();
    // The error's retry button is about to unmount; retain keyboard access to cancellation.
    action.current?.focus();
  };
  const showError = (snapshot.phase === 'failed' || snapshot.phase === 'timed-out') && !dismissed;
  return (
    <details className="task-section advanced-tools" data-status-tools
      open={toolsOpen || snapshot.phase === 'running' || showError}
      onToggle={(event) => {
        if ((snapshot.phase === 'running' || showError) && !event.currentTarget.open) event.currentTarget.open = true;
        setToolsOpen(event.currentTarget.open);
      }}>
      <summary>应用状态与诊断 <small>{labels[snapshot.phase]}</small></summary>
      <div className="task-panel" data-task-phase={snapshot.phase}>
        <div className="task-copy">
          <div className="task-title"><h2>应用状态检查</h2><span className={`task-badge ${snapshot.phase}`} role="status" aria-live="polite">{labels[snapshot.phase]}</span></div>
          <p>{descriptions[snapshot.phase]}</p>
        </div>
        <button type="button" className="secondary-button" ref={action}
          data-action={snapshot.phase === 'running' ? 'cancel-check' : 'check-status'}
          onClick={snapshot.phase === 'running' ? () => task.cancel() : start}>
          {snapshot.phase === 'running' ? '取消检查' : snapshot.phase === 'idle' ? '检查应用状态' : '重新检查'}
        </button>
      </div>
      {showError ? <ErrorNotice code={snapshot.errorCode} onRetry={start} onDismiss={() => {
        setDismissed(true); action.current?.focus();
      }} /> : null}
    </details>
  );
}
