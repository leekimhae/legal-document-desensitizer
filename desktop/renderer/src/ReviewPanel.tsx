// 只读复核面板：把案件通道里**已经接通且只读**的两个动作呈现出来。
//
// **它是只读的，而且这一点是产品约束，不是本轮的取舍。** `review.decide` 与
// `batch.apply` 的入口**不在这里**，页面上也写明为什么：重新分组的绑定问题
// （WB-01 §4.9.9）尚未实施——按已裁定的规则，一件案子里实体关系或替换结果变化后，
// 旧决定**不得自动批准新结果**，而当前实现会沿用。把写入接成一条"看起来可用"的流程，
// 等于把已知缺陷接成功能，所以本页只呈现，不提供任何按钮或表单。
//
// 覆盖 `decisions.state`（在效决定、未决计数、`readyToPublish`）与 `review.list`（逐行状态）。
// **未覆盖**：`review.preview` 的两栏对照，以及 `FindingsPanel`／`PreviewPanel` 的挂载——
// 那两块要的材料与回执形状这一轮没有接，属未完成，不在本文件的声称范围内。
//
// `ReviewView` 与容器分开导出，是为了让**呈现**能被静态评分：既有面板的验收台是
// "把面板按应用的 JSX 变换编译，再按它产出的标记判"，而容器要等异步读回，
// 静态渲染只会拿到加载态。分开之后，测的是**它放什么、写什么**，不是它怎么取数。

import { useEffect, useRef, useState } from 'react';
import { caseFailure, matchesCaseResponse, type CaseBridge, type CaseRequest, type CaseResponse } from '../../shared/case-contract.ts';
import { sensitiveDecisionViewSchema, type SensitiveDecisionView } from '../../shared/decision-contract.ts';
import { sensitiveReviewListSchema, type SensitiveReviewRow } from '../../shared/review-contract.ts';
import type { WorkspaceSummary } from '../../shared/workspace-contract.ts';

declare global { interface Window { caseActions: CaseBridge } }

/** 写入不可用的原文。**它必须与 `docs/WB-03-交接清单.md` 的结论一致**：
 *  只要 §4.9.9 还没落地，这句话就还是对的。 */
const WRITE_UNAVAILABLE =
  '本页只读：决定与批量的写入入口暂不可用。原因不是"还没做界面"，而是重新分组的绑定规则尚未实施——'
  + '按已裁定的业务规则，实体关系或替换结果变化后旧决定不得自动批准新结果，而当前实现会沿用。'
  + '在它修好之前把写入接出来，等于把一个已知缺陷接成可用流程。';

const stateLabels: Record<string, string> = {
  undecided: '待复核', confirm: '已确认', keep: '保留原文', edit: '改为指定代称', revoke: '已撤销',
};

export function ReviewView({ state, rows, error, notice = WRITE_UNAVAILABLE }: {
  state: SensitiveDecisionView | null;
  rows: readonly SensitiveReviewRow[] | null;
  error: string;
  /** 默认就是本模块那句原文：调用方不传时，页面上的理由仍是组件自己的话，
   *  这样"理由里有没有那条业务规则"就成了一件**可以按标记判**的事。 */
  notice?: string;
}): React.JSX.Element {
  if (error) {
    return <section className="import-card" aria-labelledby="review-error">
      <div className="import-card-copy">
        <p className="card-kicker">律师复核</p>
        <h2 id="review-error">这一步读不出结果</h2>
        {/* 读不出来就报出来，不显示成"还没有内容"：两者要律师做的事不同。 */}
        <p className="workspace-error" role="alert">{error}</p>
      </div>
      <p className="review-note">{notice}</p>
    </section>;
  }
  if (!state || !rows) {
    return <section className="import-card" aria-labelledby="review-loading">
      <div className="import-card-copy">
        <p className="card-kicker">律师复核</p>
        <h2 id="review-loading">正在读取本案件的复核状态</h2>
        <p>读取不写入任何内容。</p>
      </div>
    </section>;
  }
  const byRow = new Map(state.entries.map((entry) => [entry.rowId, entry]));
  return <section className="import-card" aria-labelledby="review-title">
    <div className="import-card-copy">
      <p className="card-kicker">律师复核</p>
      <h2 id="review-title">逐行状态与在效决定</h2>
      <p>
        共 {state.stats.rowCount} 处待定、已作决定 {state.stats.recordCount} 条、仍未决 {state.stats.undecidedCount} 处。
        {state.stats.readyToPublish ? '当前没有未决项，具备进入发布的条件。' : '当前仍有未决项，不能进入发布。'}
      </p>
    </div>
    <table aria-label="逐行复核状态">
      <caption>每一行是一处发现；"在效决定"是当下生效的那一个，"代称"是它会被替换成什么。</caption>
      <thead><tr><th scope="col">行</th><th scope="col">类别</th><th scope="col">在效决定</th><th scope="col">代称</th></tr></thead>
      <tbody>
        {rows.map((row) => {
          const entry = byRow.get(row.rowId);
          return <tr key={row.rowId} data-row={row.rowId} data-state={entry?.state ?? 'unknown'}>
            <td>{row.rowId}</td>
            <td>{row.categoryId}</td>
            <td>{entry ? stateLabels[entry.state] ?? entry.state : '与状态不一致'}</td>
            <td>{entry?.token ?? '—'}</td>
          </tr>;
        })}
      </tbody>
    </table>
    <p className="review-note">{notice}</p>
  </section>;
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

  useEffect(() => {
    const token = { live: true };
    lifecycle.current = token;
    setState(null); setRows(null); setError('');
    if (!workspace) { setBusy(false); return () => { token.live = false; }; }
    setBusy(true);
    const ask = (action: 'decisions.state' | 'review.list'): Promise<CaseResponse> => request({
      protocolVersion: 1, requestId: crypto.randomUUID(), workspaceId: workspace.workspaceId, action,
    });
    void (async () => {
      const decisions = await ask('decisions.state');
      if (!token.live) return;
      if (!decisions.ok) {
        setError(`${decisions.error.message}（${decisions.error.code}）`);
        return;
      }
      const listed = await ask('review.list');
      if (!token.live) return;
      if (!listed.ok) { setError(`${listed.error.message}（${listed.error.code}）`); return; }
      // 按共享契约解析，而不是断言转型：能转型只说明形状"看起来像"，能解析才说明它是这一问的答案。
      const view = sensitiveDecisionViewSchema.safeParse(decisions.result);
      const list = sensitiveReviewListSchema.safeParse(listed.result);
      if (!view.success || !list.success) { setError('本次读取的应答不符合契约（INVALID_RESPONSE）'); return; }
      setState(view.data);
      setRows(list.data.rows);
    })().finally(() => { if (token.live) setBusy(false); });
    return () => { token.live = false; };
  }, [workspace?.workspaceId]);

  return <div data-panel="review" data-read-only="true" data-disabled={disabled ? 'true' : 'false'}>
    <ReviewView state={state} rows={rows} error={error} />
  </div>;
}
