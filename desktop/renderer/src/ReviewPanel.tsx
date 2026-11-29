// 只读复核面板。
//
// **一次读取。** 它只用 `review.snapshot`：那个动作在同一次取锁内取到决定状态与复核清单，
// 所以页面拿到的是**一个时刻**的两个读数，不需要、也不应该再比较它们。两次读取是**证明不了**
// 一致的（行号、实体号、风险都可能不动而替换结果或决定已经变了），所以这里不再有比较，
// 也就没有比较的话要说。
//
// **本页不作任何放行表述。** `readyToPublish` 是**这一次复核计算**的局部读数，不代表发布许可——
// 许可要经过签署与发布入口的阻断项，那些不在本页手里。
//
// 面向律师的文字只保留两句限制：一句说现在只能看、效力的校验还没做完、不能据此发布；
// 一句说栏里那条决定"是否仍然适用尚未校验"。设计节号、筛查性质、实现过程一律不上页面。

import { useEffect, useRef, useState } from 'react';
import { caseFailure, caseReviewSnapshotSchema, matchesCaseResponse,
  type CaseBridge, type CaseRequest, type CaseResponse } from '../../shared/case-contract.ts';
import type { SensitiveDecisionView } from '../../shared/decision-contract.ts';
import type { SensitiveReviewView } from '../../shared/review-contract.ts';
import type { WorkspaceSummary } from '../../shared/workspace-contract.ts';
import { sensitiveCategoryCatalog } from '../../shared/sensitive-contract.ts';

declare global { interface Window { caseActions: CaseBridge } }

/** 页面上唯一那句结论性说明。**它是受限的**：只说能做什么，不说能发布什么。 */
export const VIEW_ONLY_NOTICE =
  '当前仅供查看：复核有效性校验尚未完成，暂不能据此发布。';

// A busy workspace is a refusal the reader can simply meet again, so the panel does - up to
// REVIEW_BUSY_RETRIES times, spaced by REVIEW_BUSY_RETRY_MS.  Exported so the marker test can
// pin the bound rather than restate it.
export const REVIEW_BUSY_RETRIES = 3;
export const REVIEW_BUSY_RETRY_MS = 250;

export const DECISION_COLUMN_LABEL = '当前记录的决定（效力待校验）';

export const READ_BLOCKED_BY_BUSY = '其他步骤正在运行，本页暂停读取；等它结束后再回来查看。';
export const READ_BLOCKED_NO_CASE = '尚未打开案件，本页没有可读取的内容。';

/** 是否发起读取。抽成纯函数，是为了让"忙碌真的挡住读取"可以被判红。 */
export function reviewReadGate({ workspace, disabled }: { workspace: WorkspaceSummary | null; disabled: boolean }):
{ read: boolean; reason: string } {
  if (!workspace) return { read: false, reason: READ_BLOCKED_NO_CASE };
  if (disabled) return { read: false, reason: READ_BLOCKED_BY_BUSY };
  return { read: true, reason: '' };
}

export type ReviewRead =
  | { kind: 'refused'; message: string }
  | { kind: 'abandoned' }
  | { kind: 'read'; view: SensitiveDecisionView; listing: SensitiveReviewView };

/** **实际异步读取流程**：一次请求，一次解析，一次问"这还是当前案件吗"。
 *  抽出来是为了让它在测试里被真的驱动一次，而不是只测一个纯函数。
 *  规则：切案件 ⇒ **丢弃全部**（不返回半个结果）；不成功 ⇒ 具名拒绝；能解析才算读到。 */
export async function readReview(input: {
  request: (request: CaseRequest) => Promise<CaseResponse>;
  workspaceId: string;
  isCurrent: () => boolean;
  retryMs?: number;
}): Promise<ReviewRead> {
  // WB-03.  A busy workspace is a refusal the reader can simply meet again, so the read meets it
  // again - here, in the function the page actually calls, so that one implementation carries the
  // policy and a test can drive it.  The shape is deliberate:
  //   * `REVIEW_BUSY_RETRIES` is the number of **extra** attempts, so a persistently busy
  //     workspace costs `1 + REVIEW_BUSY_RETRIES` reads (four by default) and then says it is
  //     busy - it is never drawn as an empty case and never as a stale table;
  //   * every attempt carries its **own** request id, and the request stays a *read*: the action
  //     and the workspace id, no client token;
  //   * only `BUSY` is retried; any other refusal is returned as it came;
  //   * `isCurrent()` is asked before the first attempt, after every answer and before every wait,
  //     so a case switch or an unmount stops the sequence and a result from a case the reader has
  //     left is never returned.
  const interval = input.retryMs ?? REVIEW_BUSY_RETRY_MS;
  let extra = 0;
  for (;;) {
    if (!input.isCurrent()) return { kind: 'abandoned' };
    const answer = await input.request({
      protocolVersion: 1, requestId: crypto.randomUUID(), workspaceId: input.workspaceId,
      action: 'review.snapshot',
    });
    if (!input.isCurrent()) return { kind: 'abandoned' };
    if (answer.ok) {
      const snapshot = caseReviewSnapshotSchema.safeParse(answer.result);
      if (!snapshot.success) return { kind: 'refused', message: '本次读取的应答不符合约定（INVALID_RESPONSE）' };
      return { kind: 'read', view: snapshot.data.decision, listing: snapshot.data.listing };
    }
    const refusal = { kind: 'refused' as const, message: `${answer.error.message}（${answer.error.code}）` };
    if (!refusal.message.includes('BUSY') || extra >= REVIEW_BUSY_RETRIES) return refusal;
    extra += 1;
    if (!input.isCurrent()) return { kind: 'abandoned' };
    await new Promise((done) => setTimeout(done, interval));
  }
}

const stateLabels: Record<string, string> = {
  undecided: '待复核', confirm: '已确认', keep: '保留原文', edit: '改为指定代称', revoke: '已撤销',
};

export function ReviewHistory({ view, notice = VIEW_ONLY_NOTICE }: {
  view: SensitiveDecisionView; notice?: string;
}): React.JSX.Element {
  return <details className="advanced-tools" data-review-history data-read-only="true">
    <summary>查看逐项记录（只读）</summary>
    <p>{notice}</p>
    <table aria-label="逐行复核状态">
      <caption>记录的决定是否仍然适用尚未校验。</caption>
      <thead><tr><th scope="col">行</th><th scope="col">类别</th><th scope="col">{DECISION_COLUMN_LABEL}</th><th scope="col">记录的代称</th></tr></thead>
      <tbody>
        {view.entries.map((entry, index) => <tr key={entry.rowId} data-row={entry.rowId} data-state={entry.state}>
          <td title={entry.rowId}>第 {index + 1} 处</td>
          <td>{sensitiveCategoryCatalog.categories.find((category) => category.id === entry.categoryId)?.label ?? entry.categoryId}</td>
          <td>{stateLabels[entry.state] ?? entry.state}</td>
          <td>{entry.token ?? '—'}</td>
        </tr>)}
      </tbody>
    </table>
  </details>;
}

export function ReviewView({ read, blocked, notice = VIEW_ONLY_NOTICE, summaryOnly = false }: {
  read: ReviewRead | null;
  /** 读取被挡下时的说明；非空即表示"这一轮没有发起读取"。 */
  blocked: string;
  notice?: string;
  summaryOnly?: boolean;
}): React.JSX.Element {
  const frame = (heading: string, body: React.ReactNode) => <div className="review-progress"
    aria-labelledby="review-title" data-panel={summaryOnly ? undefined : 'review'} data-read-only="true" data-busy={!blocked && !read}>
    <strong id="review-title">{heading}</strong>{body}
  </div>;

  if (blocked) return frame('本页暂停读取', <p role="status">{blocked}</p>);
  if (!read) return frame('正在读取复核结果…', null);
  if (read.kind === 'abandoned') return frame('本页暂停读取', <p role="status">{READ_BLOCKED_BY_BUSY}</p>);
  if (read.kind === 'refused') {
    // 读不出来就报出来，**不显示成"还没有内容"**：两者要律师做的事不同。
    return frame('这一步读不出结果', <p className="workspace-error" role="alert">{read.message}</p>);
  }

  const { rowCount, undecidedCount } = read.view.stats;
  return <>
    {frame('复核进度', <span role="status">共 {rowCount} 处 · 已复核 {rowCount - undecidedCount} 处 · 待复核 {undecidedCount} 处</span>)}
    {!summaryOnly && <ReviewHistory view={read.view} notice={notice} />}
  </>;
}

export function ReviewPanel({ workspace, disabled, onBusyChange }: {
  workspace: WorkspaceSummary | null; disabled: boolean; onBusyChange: (busy: boolean) => void;
}): React.JSX.Element {
  const [read, setRead] = useState<ReviewRead | null>(null);
  const [busy, setBusy] = useState(false);
  const lifecycle = useRef({ live: false });
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  const gate = reviewReadGate({ workspace, disabled });
  useEffect(() => {
    const token = { live: true };
    lifecycle.current = token;
    setRead(null);
    // 被挡下就**不发起读取**：`disabled` 在这里是行为，不是属性。
    if (!gate.read || !workspace) { setBusy(false); return () => { token.live = false; }; }
    const workspaceId = workspace.workspaceId;
    setBusy(true);
    // The retry lives in `readReview` (one implementation, driven by the tests); the effect only
    // wires the page to it, so there is no second retry layer here.
    void readReview({
      request: async (input) => {
        try {
          const answer = await window.caseActions.request(input);
          return matchesCaseResponse(input, answer) ? answer : caseFailure(input.requestId, 'INVALID_RESPONSE');
        } catch { return caseFailure(input.requestId, 'INTERNAL_ERROR'); }
      },
      workspaceId,
      isCurrent: () => token.live && lifecycle.current === token,
    }).then((result) => { if (token.live) setRead(result); })
      .finally(() => { if (token.live) setBusy(false); });
    return () => { token.live = false; };
  }, [workspace?.workspaceId, disabled]);

  return <ReviewView read={read} blocked={gate.read ? '' : gate.reason} />;
}
