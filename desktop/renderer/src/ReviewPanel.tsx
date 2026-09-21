// 只读复核面板。
//
// 面向律师的文字只用业务语言：不说设计节号，不说实现过程，也不分析缺陷。
//
// **本页不作任何放行表述。** `readyToPublish` 是**这一次复核计算**的局部读数，
// 不代表发布许可——发布许可要经过签署与发布入口的阻断项，那些不在本页手里。
//
// **两个回报不合成一张表。** 决定状态与复核清单是**两次读取、两次取锁**，
// 之间可能发生过一次重新分组或一次决定写入。跨回报的字段比对**只能叫局部筛查**：
// 它看得见的差异是"两次读的不像同一版本"，它**看不见**的至少有三类——
// ① 分组成员变了而 `entityId` 不变；② 代称变了而 `rowId`／`entityId`／`risk` 都没变；
// ③ 决定变了而这三者也没变。**所以筛查通过不等于版本证明**。
// 真正的办法是让 Main 在**同一案件锁内**取到同一快照（方案见 `docs/WB-03-交接清单.md`
// 的"同一快照"一节）；在它落地之前，本页的表格**只取一个来源**（决定状态自己的
// `entries`），清单只作**另一条独立读数**单独列出，并标明筛查的性质。

import { useEffect, useRef, useState } from 'react';
import { caseFailure, matchesCaseResponse, type CaseBridge, type CaseRequest, type CaseResponse } from '../../shared/case-contract.ts';
import { sensitiveDecisionViewSchema, type SensitiveDecisionView } from '../../shared/decision-contract.ts';
import { sensitiveReviewViewSchema, type SensitiveReviewView } from '../../shared/review-contract.ts';
import type { WorkspaceSummary } from '../../shared/workspace-contract.ts';

declare global { interface Window { caseActions: CaseBridge } }

/** 页面上唯一那句结论性说明。**它是受限的**：只说能做什么，不说能发布什么。 */
export const VIEW_ONLY_NOTICE =
  '当前仅供查看：复核有效性校验尚未完成，暂不能据此发布。';

export const DECISION_COLUMN_LABEL = '当前记录的决定（效力待校验）';

export const READ_BLOCKED_BY_BUSY = '其他步骤正在运行，本页暂停读取；等它结束后再回来查看。';
export const READ_BLOCKED_NO_CASE = '尚未打开案件，本页没有可读取的内容。';

/** 筛查通过时也要说的话：**局部**，不是版本证明。 */
export const SCREENING_AGREES =
  '另一次读取的行集合与实体、风险读数没有差异。**这只是局部筛查**：它证明不了两次读取来自同一版本。';
export const SCREENING_DIFFERS =
  '两次读取之间案件发生了变化，本页不显示任何结论，请重新读取。';
export const SCREENING_FILTERED =
  '另一次读取带了筛选条件，与全案读数不可比，本页不显示结论，请重新读取。';

/** 是否发起读取。抽成纯函数，是为了让"忙碌真的挡住读取"可以被判红。 */
export function reviewReadGate({ workspace, disabled }: { workspace: WorkspaceSummary | null; disabled: boolean }):
{ read: boolean; reason: string } {
  if (!workspace) return { read: false, reason: READ_BLOCKED_NO_CASE };
  if (disabled) return { read: false, reason: READ_BLOCKED_BY_BUSY };
  return { read: true, reason: '' };
}

/** 局部筛查。返回一句给人看的话，**通过也只是筛查**。
 *  它看得见的差异：读取带了筛选（不可比）；行集合不同；逐行 `entityId` 或 `risk` 不同。
 *  它**看不见**的：成员变化而 `entityId` 不变、代称变化、决定变化。
 *  ⇒ 调用方**不得**把它当作"两次读取已核实一致"。 */
export function screeningNote(view: SensitiveDecisionView, listing: SensitiveReviewView): string {
  // 带选择器的那一次是**局部视图**，与全案读数不可比：不可比就不下结论。
  if (!listing.unconstrained) return SCREENING_FILTERED;
  const entryOf = new Map(view.entries.map((entry) => [entry.rowId, entry]));
  if (entryOf.size !== listing.rows.length) return SCREENING_DIFFERS;
  for (const row of listing.rows) {
    const entry = entryOf.get(row.rowId);
    if (!entry || entry.entityId !== row.entityId || entry.risk !== row.risk) return SCREENING_DIFFERS;
  }
  return SCREENING_AGREES;
}

export type ReviewRead =
  | { kind: 'blocked'; reason: string }
  | { kind: 'refused'; message: string }
  | { kind: 'abandoned' }
  | { kind: 'read'; view: SensitiveDecisionView; listing: SensitiveReviewView; screening: string };

/** **实际异步读取流程**，从组件里抽出来，好让它在测试里被真的驱动一次
 *  （而不是只测一个纯函数）。三条规则：
 *   * 每一次等待之后都问一次"这还是当前案件吗"——`isCurrent()` 为假就**丢弃全部**，
 *     不返回任何一半结果（读取期间切换案件）；
 *   * 任一回报不成功 ⇒ 具名拒绝，不把另一次的成功读数拼上来；
 *   * 两个回报都按共享契约**解析**过才算读到。 */
export async function readReview(input: {
  request: (request: CaseRequest) => Promise<CaseResponse>;
  workspaceId: string;
  isCurrent: () => boolean;
}): Promise<ReviewRead> {
  const ask = (action: 'decisions.state' | 'review.list') => input.request({
    protocolVersion: 1, requestId: crypto.randomUUID(), workspaceId: input.workspaceId, action,
  });
  const decisions = await ask('decisions.state');
  if (!input.isCurrent()) return { kind: 'abandoned' };
  if (!decisions.ok) { return { kind: 'refused', message: `${decisions.error.message}（${decisions.error.code}）` }; }
  const listed = await ask('review.list');
  if (!input.isCurrent()) return { kind: 'abandoned' };
  if (!listed.ok) { return { kind: 'refused', message: `${listed.error.message}（${listed.error.code}）` }; }
  const view = sensitiveDecisionViewSchema.safeParse(decisions.result);
  const listing = sensitiveReviewViewSchema.safeParse(listed.result);
  if (!view.success || !listing.success) return { kind: 'refused', message: '本次读取的应答不符合约定（INVALID_RESPONSE）' };
  return { kind: 'read', view: view.data, listing: listing.data, screening: screeningNote(view.data, listing.data) };
}

const stateLabels: Record<string, string> = {
  undecided: '待复核', confirm: '已确认', keep: '保留原文', edit: '改为指定代称', revoke: '已撤销',
};

export function ReviewView({ read, blocked, notice = VIEW_ONLY_NOTICE }: {
  read: ReviewRead | null;
  /** 读取被挡下时的说明；非空即表示"这一轮没有发起读取"。 */
  blocked: string;
  notice?: string;
}): React.JSX.Element {
  const frame = (heading: string, body: React.JSX.Element) => <section className="import-card" aria-labelledby="review-title">
    <div className="import-card-copy">
      <p className="card-kicker">律师复核</p>
      <h2 id="review-title">{heading}</h2>
      {body}
    </div>
    <p className="review-note">{notice}</p>
  </section>;

  if (blocked) return frame('本页暂停读取', <p role="status">{blocked}</p>);
  if (!read) return frame('正在读取本案件的复核状态', <p>读取不会改动任何内容。</p>);
  if (read.kind === 'abandoned') return frame('本页暂停读取', <p role="status">{READ_BLOCKED_BY_BUSY}</p>);
  if (read.kind === 'blocked') return frame('本页暂停读取', <p role="status">{read.reason}</p>);
  if (read.kind === 'refused') {
    // 读不出来就报出来，**不显示成"还没有内容"**：两者要律师做的事不同。
    return frame('这一步读不出结果', <p className="workspace-error" role="alert">{read.message}</p>);
  }

  if (read.screening !== SCREENING_AGREES) {
    // 筛查发现差异 ⇒ 不给任何结论：不画表、不报计数。
    return frame('需要重新读取', <p role="alert">{read.screening}</p>);
  }

  return frame('逐行查看', <>
    <p>
      共 {read.view.stats.rowCount} 处发现、已作决定 {read.view.stats.recordCount} 条、仍未决 {read.view.stats.undecidedCount} 处。
      本页只呈现当前记录的内容，不判断这些记录是否仍然适用。
    </p>
    {/* 另一条独立读数**单独列出**，不与上表合成。 */}
    <p className="review-screening" role="note">
      另一次独立读取报告 {read.listing.stats.rowCount} 处发现。{read.screening}
    </p>
    <table aria-label="逐行复核状态">
      <caption>每一行是一处发现。"{DECISION_COLUMN_LABEL}"是该处目前记着的决定，是否仍然适用尚未校验。</caption>
      <thead><tr><th scope="col">行</th><th scope="col">类别</th><th scope="col">{DECISION_COLUMN_LABEL}</th><th scope="col">记录的代称</th></tr></thead>
      <tbody>
        {read.view.entries.map((entry) => <tr key={entry.rowId} data-row={entry.rowId} data-state={entry.state}>
          <td>{entry.rowId}</td>
          <td>{entry.categoryId}</td>
          <td>{stateLabels[entry.state] ?? entry.state}</td>
          <td>{entry.token ?? '—'}</td>
        </tr>)}
      </tbody>
    </table>
  </>);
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

  return <div data-panel="review" data-read-only="true" data-busy={busy ? 'true' : 'false'}>
    <ReviewView read={read} blocked={gate.read ? '' : gate.reason} />
  </div>;
}
