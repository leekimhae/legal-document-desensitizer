import { Component, useEffect, useRef, type ReactNode } from 'react';
import { safeError } from './shell-model.ts';

interface ErrorNoticeProps {
  code: unknown;
  title?: string;
  onRetry: () => void;
  retryLabel?: string;
  onDismiss?: () => void;
}

export function ErrorNotice({ code, title, onRetry, retryLabel = '重试检查', onDismiss }: ErrorNoticeProps): React.JSX.Element {
  const error = safeError(code);
  const notice = useRef<HTMLElement>(null);
  useEffect(() => { notice.current?.focus(); }, []);
  return (
    <section className="error-notice" role="alert" tabIndex={-1} ref={notice} aria-label={title ?? error.title}>
      <div>
        <h2>{title ?? error.title}</h2>
        <p>{error.message} {error.advice}</p>
        <details><summary>查看错误编号</summary><code>{error.code}</code></details>
      </div>
      <div className="error-actions">
        <button type="button" className="primary-button" data-action="retry" onClick={onRetry}>{retryLabel}</button>
        {onDismiss ? <button type="button" className="text-button" data-action="dismiss-error" onClick={onDismiss}>收起提示</button> : null}
      </div>
    </section>
  );
}

export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } { return { failed: true }; }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="fatal-error">
        <p className="eyebrow">材料脱敏助手 · 离线工作模式</p>
        <ErrorNotice code="INTERNAL_ERROR" title="页面暂时无法显示" retryLabel="重新打开工作区"
          onRetry={() => this.setState({ failed: false }, () => document.querySelector('main')?.focus())} />
      </main>
    );
  }
}
