// 只读复核面板：把案件通道里**已经接通且只读**的两个动作呈现出来。
//
// 面向律师的文字只用业务语言：不说设计节号，不说实现过程，也不分析缺陷。
// 技术理由写在本文件与 `docs/WB-03-交接清单.md` 里，不写在界面上。
//
// **本页不作任何放行表述。** `readyToPublish` 是**这一次复核计算**的局部读数，
// 它只说明"按当前记录没有未决行"，**不代表发布许可**——发布许可要经过签署与发布入口的
// 阻断项，那些不在本页手里。所以页面上只有一句统一的话（`VIEW_ONLY_NOTICE`），
// 并且**不出现**"可以发布""具备发布条件"这类措辞。
//
// **两次读取必须一致才展示结论。** 决定状态与复核清单是**两次**读取，各自解析成功
// 只说明"形状对"，不说明"来自同一版本"：中间可能发生过一次重新分组。可用的判据是
// 两个回报都带的、且会随重新分组变化的读数——`rowId` 集合、以及逐行的 `entityId` 与 `risk`
// （`resolutionVersion` 是两边都有的常量，拿它比对等于没比；会话 epoch 不在回报里）。
// 对不上时**只显示"需要重新读取"**，不展示任何肯定性结论，也不把两次的读数拼在一张表里。

import { useEffect, useRef, useState } from 'react';
import { caseFailure, matchesCaseResponse, type CaseBridge, type CaseRequest, type CaseResponse } from '../../shared/case-contract.ts';
import { sensitiveDecisionViewSchema, type SensitiveDecisionView } from '../../shared/decision-contract.ts';
import { sensitiveReviewListSchema, type SensitiveReviewRow } from '../../shared/review-contract.ts';
import type { WorkspaceSummary } from '../../shared/workspace-contract.ts';

declare global { interface Window { caseActions: CaseBridge } }

/** 页面上唯一那句结论性说明。**它是受限的**：只说能做什么，不说能发布什么。 */
export const VIEW_ONLY_NOTICE =
  '当前仅供查看：复核有效性校验尚未完成，暂不能据此发布。';

/** 决定栏的题头。**不写"当下生效"**：一条记录可能已经不再适用于当前的分组或替换结果，
 *  而校验那件事正好还没做。 */
export const DECISION_COLUMN_LABEL = '当前记录的决定（效力待校验）';

/** 读取被挡下时的说明。`disabled` 不是装饰：被挡下就**不发起读取**。 */
export const READ_BLOCKED_BY_BUSY = '其他步骤正在运行，本页暂停读取；等它结束后再回来查看。';
export const READ_BLOCKED_NO_CASE = '尚未打开案件，本页没有可读取的内容。';

/** 是否发起读取。抽成纯函数，是为了让"忙碌真的挡住读取"这件事**可以被判红**，
 *  而不是只写在 `data-disabled` 属性里。 */
export function reviewReadGate({ workspace, disabled }: { workspace: WorkspaceSummary | null; disabled: boolean }):
{ read: boolean; reason: string } {
  if (!workspace) return { read: false, reason: READ_BLOCKED_NO_CASE };
  if (disabled) return { read: false, reason: READ_BLOCKED_BY_BUSY };
  return { read: true, reason: '' };
}

/** 两次读取是否来自同一版本。返回 `null` 表示一致；否则返回一句给人看的话。 */
export function consistencyProblem(state: SensitiveDecisionView, rows: readonly SensitiveReviewRow[]): string | null {
  const entryOf = new Map(state.entries.map((entry) => [entry.rowId, entry]));
  if (entryOf.size !== rows.length) return '两次读取的条目数不同，需要重新读取。';
  for (const row of rows) {
    const entry = entryOf.get(row.rowId);
    // 行本身不在，或**实体**、**风险**这两个随重新分组变化的读数对不上：
    // 这两种都说明两份读数是不同时候的，不能拼在一张表里。
    if (!entry) return '两次读取的行不一致，需要重新读取。';
    if (entry.entityId !== row.entityId) return '两次读取的实体归属不一致，需要重新读取。';
    if (entry.risk !== row.risk) return '两次读取的风险标记不一致，需要重新读取。';
  }
  return null;
}

const stateLabels: Record<string, string> = {
  undecided: '待复核', confirm: '已确认', keep: '保留原文', edit: '改为指定代称', revoke: '已撤销',
};

export function ReviewView({ state, rows, error, blocked, notice = VIEW_ONLY_NOTICE }: {
  state: SensitiveDecisionView | null;
  rows: readonly SensitiveReviewRow[] | null;
  error: string;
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
  if (error) {
    // 读不出来就报出来，**不显示成"还没有内容"**：两者要律师做的事不同。
    return frame('这一步读不出结果', <p className="workspace-error" role="alert">{error}</p>);
  }
  if (!state || !rows) return frame('正在读取本案件的复核状态', <p>读取不会改动任何内容。</p>);

  const inconsistent = consistencyProblem(state, rows);
  if (inconsistent) {
    // 不一致时**不给任何结论**：不画表、不报计数，只说需要重新读取。
    return frame('需要重新读取', <p role="alert">{inconsistent}</p>);
  }

  const byRow = new Map(state.entries.map((entry) => [entry.rowId, entry]));
  return frame('逐行查看', <>
    <p>
      共 {state.stats.rowCount} 处发现、已作决定 {state.stats.recordCount} 条、仍未决 {state.stats.undecidedCount} 处。
      本页只呈现当前记录的内容，不判断这些记录是否仍然适用。
    </p>
    <table aria-label="逐行复核状态">
      <caption>每一行是一处发现。"{DECISION_COLUMN_LABEL}"是该处目前记着的决定，是否仍然适用尚未校验。</caption>
      <thead><tr><th scope="col">行</th><th scope="col">类别</th><th scope="col">{DECISION_COLUMN_LABEL}</th><th scope="col">记录的代称</th></tr></thead>
      <tbody>
        {rows.map((row) => {
          const entry = byRow.get(row.rowId);
          return <tr key={row.rowId} data-row={row.rowId} data-state={entry?.state ?? 'unknown'}>
            <td>{row.rowId}</td>
            <td>{row.categoryId}</td>
            <td>{entry ? stateLabels[entry.state] ?? entry.state : '读取不完整'}</td>
            <td>{entry?.token ?? '—'}</td>
          </tr>;
        })}
      </tbody>
    </table>
  </>);
}

export function ReviewPanel({ workspace, disabled, onBusyChange }: {
  workspace: WorkspaceSummary | null; disabled: boolean; onBusyChange: (busy: boolean) => void;
}): React.JSX.Element {
  const [state, setState] = useState<SensitiveDecisionView | null>(null);
  const [rows, setRows] = useState<SensitiveReviewRow[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lifecycle = useRef({ live: false });
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  async function request(input: CaseRequest): Promise<CaseResponse> {
    try {
      const answer = await window.caseActions.request(input);
      // 桥自己已经校验过一次；这里再按同一对判据比一遍，是因为"能解析"与"答的是这一问"是两件事。
      return matchesCaseResponse(input, answer) ? answer : caseFailure(input.requestId, 'INVALID_RESPONSE');
    } catch {
      return caseFailure(input.requestId, 'INTERNAL_ERROR');
    }
  }

  const gate = reviewReadGate({ workspace, disabled });
  useEffect(() => {
    const token = { live: true };
    lifecycle.current = token;
    setState(null); setRows(null); setError('');
    // 被挡下就**不发起读取**：`disabled` 在这里是行为，不是属性。
    if (!gate.read || !workspace) { setBusy(false); return () => { token.live = false; }; }
    setBusy(true);
    const ask = (action: 'decisions.state' | 'review.list'): Promise<CaseResponse> => request({
      protocolVersion: 1, requestId: crypto.randomUUID(), workspaceId: workspace.workspaceId, action,
    });
    void (async () => {
      const decisions = await ask('decisions.state');
      if (!token.live) return;
      if (!decisions.ok) { setError(`${decisions.error.message}（${decisions.error.code}）`); return; }
      const listed = await ask('review.list');
      if (!token.live) return;
      if (!listed.ok) { setError(`${listed.error.message}（${listed.error.code}）`); return; }
      // 按共享契约解析，而不是断言转型：能转型只说明形状"看起来像"，能解析才说明它是这一问的答案。
      const view = sensitiveDecisionViewSchema.safeParse(decisions.result);
      const list = sensitiveReviewListSchema.safeParse(listed.result);
      if (!view.success || !list.success) { setError('本次读取的应答不符合约定（INVALID_RESPONSE）'); return; }
      setState(view.data);
      setRows(list.data.rows);
    })().finally(() => { if (token.live) setBusy(false); });
    return () => { token.live = false; };
  }, [workspace?.workspaceId, disabled]);

  return <div data-panel="review" data-read-only="true" data-busy={busy ? 'true' : 'false'}>
    <ReviewView state={state} rows={rows} error={error} blocked={gate.read ? '' : gate.reason} />
  </div>;
}
