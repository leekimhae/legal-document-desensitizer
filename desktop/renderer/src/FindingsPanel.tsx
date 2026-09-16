import { useEffect, useMemo, useRef, useState } from 'react';
import './findings.css';
import { sensitiveCategoryCatalog } from '../../shared/sensitive-contract.ts';
import {
  applySensitiveReviewFilter, buildSensitiveReviewList, SensitiveReviewError, sensitiveReviewMessages,
  sensitiveReviewRowMatches, SENSITIVE_REVIEW_RISKS, type SensitiveReviewCode,
  type SensitiveReviewList, type SensitiveReviewRisk, type SensitiveReviewSelector,
  type SensitiveReviewView,
} from '../../shared/review-contract.ts';

// ---------------------------------------------------------------------------
// T06.1 - the findings list, as the lawyer's screen.
//
// The whole point of this panel is the one thing it must not do: a filter here
// may shorten the list, but it may never take away an item that still waits for
// a human.  Everything below follows from that.
//
//   * The rows on screen are the view's own rows, not a second filter written
//     here.  The panel builds the list (`buildSensitiveReviewList`) and applies
//     the selector (`applySensitiveReviewFilter`), so the identity that the
//     contract enforces - visible = matched ∪ awaiting - is the identity the
//     lawyer is looking at, rather than a promise made in a comment.
//   * A row that the selector did not match but that awaits confirmation is
//     *marked* as such (`data-pinned`), because a list that silently shows extra
//     items would be as confusing as one that hides them: the lawyer needs to
//     know whether "13 items" means "13 matched" or "11 matched and 2 held
//     back".  That marking uses the shared predicate and is then checked
//     against the engine's own `pinnedBySelectorCount`; if the two ever
//     disagree the panel refuses to render a list instead of showing a marked
//     list that lies.
//   * The three axes are offered as checkboxes, and every transition produces a
//     legal selector.  Unchecking the last value of an axis returns that axis to
//     unconstrained and says so - the alternative would be an empty axis, which
//     the contract refuses by name, and a screen that reaches a refused state by
//     following its own controls is a screen that lies about what it can do.
//     Consequently the only refusal reachable from the interface is an
//     unreadable receipt; the target-unknown refusals are reachable from the
//     bridge and are covered there.
//
// What this panel deliberately does not do is decide.  Confirming, keeping,
// editing or revoking an occurrence is T06.3, and bulk review with an impact
// preview is T06.4.  The footer says so rather than leaving the lawyer to guess
// whether a button is missing or merely elsewhere.
const riskLabels: Record<SensitiveReviewRisk, string> = {
  'pending-decision': '待确认：引擎未定，须律师决定',
  unverified: '未验证：完整性检查未通过，须律师核对',
  verified: '已验证',
};
const riskShort: Record<SensitiveReviewRisk, string> = {
  'pending-decision': '待确认',
  unverified: '未验证',
  verified: '已验证',
};
const axisLabels = { risk: '风险', document: '文件', category: '实体类型' } as const;
type Axis = keyof typeof axisLabels;
const categoryLabels: Record<string, string> = Object.fromEntries(
  sensitiveCategoryCatalog.categories.map((entry) => [entry.id, entry.label]));
const confidence = (permille: number) => `${(permille / 10).toFixed(1)}%`;

// `undefined` is unconstrained, `[]` never occurs: the interface has no way to
// express "this axis selects nothing", because the contract refuses it.
type Selection = Partial<Record<Axis, string[]>>;

function codeOf(error: unknown): SensitiveReviewCode {
  return error instanceof SensitiveReviewError ? error.code : 'SENSITIVE_REVIEW_INPUT_INVALID';
}

function toSelector(selection: Selection): SensitiveReviewSelector {
  const selector: SensitiveReviewSelector = {};
  if (selection.risk) selector.risks = selection.risk as SensitiveReviewRisk[];
  if (selection.document) selector.documentIds = selection.document;
  if (selection.category) selector.categoryIds = selection.category as SensitiveReviewSelector['categoryIds'];
  return selector;
}

// The options a case actually offers: the risk vocabulary is fixed by the
// contract, while documents and categories come from the rows, so the panel can
// only ever name a target the scan really produced.
function axisValues(axis: Axis, list: SensitiveReviewList): string[] {
  if (axis === 'risk') return [...SENSITIVE_REVIEW_RISKS];
  const seen: string[] = [];
  for (const row of list.rows) {
    const value = axis === 'document' ? row.documentId : row.categoryId;
    if (!seen.includes(value)) seen.push(value);
  }
  return seen;
}

function axisCount(axis: Axis, list: SensitiveReviewList, value: string): number {
  // Three differently-keyed partial records (risk levels, document ids, category
  // ids); the axis decides which one, and a value the axis did not put there is
  // simply absent rather than zero.
  const tally = (axis === 'risk' ? list.stats.riskCounts
    : axis === 'document' ? list.stats.byDocument : list.stats.byCategory) as Record<string, number | undefined>;
  return tally[value] ?? 0;
}

function axisLabel(axis: Axis, value: string, documentLabels?: Record<string, string>): string {
  if (axis === 'risk') return riskLabels[value as SensitiveReviewRisk] ?? value;
  if (axis === 'document') return documentLabels?.[value] ?? value;
  return `${categoryLabels[value] ?? value}`;
}

export function FindingsPanel({ receipt, documentLabels, disabled }: {
  receipt: unknown; documentLabels?: Record<string, string>; disabled?: boolean;
}): React.JSX.Element {
  const [selection, setSelection] = useState<Selection>({});
  const [reset, setReset] = useState<Axis | null>(null);
  const refusal = useRef<HTMLParagraphElement>(null);

  // A receipt that cannot be read produces no list at all - never a partial one.
  const built = useMemo(() => {
    try { return { list: buildSensitiveReviewList(receipt), code: null as SensitiveReviewCode | null }; }
    catch (error) { return { list: null, code: codeOf(error) }; }
  }, [receipt]);

  const derived = useMemo(() => {
    if (!built.list) return { view: null, matched: null, code: null as SensitiveReviewCode | null };
    const selector = toSelector(selection);
    let view: SensitiveReviewView;
    try { view = applySensitiveReviewFilter(built.list, selector); }
    catch (error) { return { view: null, matched: null, code: codeOf(error) }; }
    const matched = new Set(view.rows
      .filter((row) => sensitiveReviewRowMatches(row, view.selector)).map((row) => row.rowId));
    // The marker on a held-back row is only allowed to claim what the engine
    // counted; a disagreement means one of the two is wrong about the list, and
    // that is not something to render as if it were a list.
    if (matched.size !== view.stats.matchedCount) return { view: null, matched: null, code: 'SENSITIVE_REVIEW_INPUT_INVALID' as const };
    const awaiting = view.rows.filter((row) => row.risk !== 'verified').length;
    if (awaiting !== view.stats.pendingVisibleCount) return { view: null, matched: null, code: 'SENSITIVE_REVIEW_INPUT_INVALID' as const };
    return { view, matched, code: null as SensitiveReviewCode | null };
  }, [built, selection]);

  // A refusal is announced and focused: it replaces the list, so leaving focus
  // on a checkbox that no longer exists would strand a keyboard user.
  const code = built.code ?? derived.code;
  useEffect(() => {
    if (code) refusal.current?.focus();
  }, [code]);

  function choose(axis: Axis, values: string[] | undefined, cleared: boolean): void {
    setSelection((previous) => {
      const next: Selection = { ...previous };
      if (values === undefined) delete next[axis]; else next[axis] = values;
      return next;
    });
    setReset(cleared ? axis : null);
  }

  function toggle(axis: Axis, value: string): void {
    const values = selection[axis];
    if (!values) return choose(axis, [value], false);
    if (!values.includes(value)) return choose(axis, [...values, value], false);
    const remaining = values.filter((entry) => entry !== value);
    // The last value cannot leave the axis empty: that selector is refused, so
    // the axis goes back to unconstrained and the change is announced.
    return remaining.length ? choose(axis, remaining, false) : choose(axis, undefined, true);
  }

  const view = derived.view;
  const pendingHidden = view?.stats.pendingHiddenCount ?? 0;
  return <section className="import-card findings-panel" data-stage="review" data-findings-panel
    aria-labelledby="findings-title">
    <div className="import-card-copy">
      <p className="card-kicker">步骤 03</p>
      <h2 id="findings-title">发现清单</h2>
      <p>按风险、文件、实体类型筛选。待确认的发现不参与筛除：无论怎么筛，它们都会留在清单里并标明原因。productionReady:false。</p>
      <p>本层只做投影与筛选，不做决定：确认、保留、修改与撤销属后续步骤；批量复核与影响范围预览亦尚未开放。</p>
    </div>
    {code ? <p role="alert" className="workspace-error" tabIndex={-1} ref={refusal}
      data-findings-refusal data-refusal-code={code}>{sensitiveReviewMessages[code]}（{code}）</p> : null}
    {built.list && view ? <>
      {!built.list.resolved ? <p className="findings-unresolved" data-unresolved>
        本案仍有未定论事项（{built.list.stats.conflictRowCount} 处发现等待律师分组）：未定论期间如何筛选，这些发现都会留在清单里。
      </p> : null}
      <div className="findings-filters" aria-label="筛选条件">
        {(Object.keys(axisLabels) as Axis[]).map((axis) => {
          const values = axisValues(axis, built.list);
          const chosen = selection[axis];
          const fieldsetId = `findings-axis-${axis}`;
          return <fieldset key={axis} data-axis={axis} aria-labelledby={fieldsetId}>
            <legend id={fieldsetId}>{axisLabels[axis]}</legend>
            <label className="findings-axis-any">
              <input type="checkbox" data-filter-any={axis} checked={chosen === undefined} disabled={disabled}
                onChange={() => choose(axis, undefined, false)} />
              <span>不限（共 {built.list.rows.length} 项）</span>
            </label>
            <ul>{values.map((value) => <li key={value}>
              <label>
                <input type="checkbox" data-filter-value={value} data-filter-axis={axis}
                  checked={chosen?.includes(value) ?? false} disabled={disabled || values.length === 0}
                  onChange={() => toggle(axis, value)} />
                <span>{axisLabel(axis, value, documentLabels)}</span>
                <small>{axisCount(axis, built.list, value)} 项</small>
              </label>
            </li>)}</ul>
          </fieldset>;
        })}
      </div>
      {reset ? <p className="findings-notice" role="status" data-axis-reset={reset}>
        「{axisLabels[reset]}」维度已恢复为不限：取消该维度最后一个取值不会变成空筛选，而空筛选会被拒绝。
      </p> : null}
      <ul className="findings-stats" aria-live="polite" data-findings-stats
        data-row-count={view.stats.rowCount} data-matched={view.stats.matchedCount}
        data-visible={view.stats.visibleCount} data-hidden={view.stats.hiddenCount}
        data-pending={view.stats.pendingCount} data-pending-visible={view.stats.pendingVisibleCount}
        data-pending-hidden={view.stats.pendingHiddenCount} data-pinned={view.stats.pinnedBySelectorCount}>
        <li>全部发现 <strong>{view.stats.rowCount}</strong></li>
        <li>命中筛选 <strong>{view.stats.matchedCount}</strong></li>
        <li>当前显示 <strong>{view.stats.visibleCount}</strong></li>
        <li>已折叠 <strong>{view.stats.hiddenCount}</strong></li>
        <li>待确认 <strong>{view.stats.pendingVisibleCount}/{view.stats.pendingCount}</strong> 全部可见</li>
        {view.stats.pinnedBySelectorCount ? <li>其中未命中筛选仍显示 <strong>{view.stats.pinnedBySelectorCount}</strong></li> : null}
      </ul>
      {view.unconstrained ? <p className="findings-notice" data-unconstrained>当前未施加任何筛选。</p> : null}
      {pendingHidden > 0 ? <p role="alert" className="workspace-error" data-pending-hidden-alert>
        待确认发现有 {pendingHidden} 项被筛掉，清单已停止显示。这是界面缺陷，不是筛选结果。
      </p> : null}
      {view.rows.length ? <ul className="findings-list" aria-label="发现清单">{view.rows.map((row) => {
        const awaiting = row.risk !== 'verified';
        const pinned = awaiting && !derived.matched?.has(row.rowId);
        return <li key={row.rowId} data-finding-row data-row-id={row.rowId} data-risk={row.risk}
          data-document-id={row.documentId} data-category-id={row.categoryId}
          data-pinned={pinned ? 'true' : 'false'}>
          <div className="finding-head">
            <span className={`finding-risk ${row.risk}`} data-risk-badge>{riskShort[row.risk]}</span>
            <span className="finding-where">{documentLabels?.[row.documentId] ?? row.documentId} · {categoryLabels[row.categoryId] ?? row.categoryId}</span>
            {awaiting ? <span className="finding-awaiting" data-awaiting-badge>待确认项 · 不参与筛除</span> : null}
            {pinned ? <span className="finding-pinned" data-pinned-badge>本次筛选未命中，仍保留显示</span> : null}
          </div>
          <p className="finding-text">{row.contextBefore}<mark>{row.text}</mark>{row.contextAfter}</p>
          <p className="finding-meta">规则 {row.ruleId} · 变体 {row.variant} · 位置 {row.start}–{row.end} · 置信度 {confidence(row.confidencePermille)}
            {' · '}{row.suggestedToken ? `代称 ${row.suggestedToken}` : '未分配代称'}{row.entityId ? ` · 实体 ${row.entityId}` : ' · 实体未归属'}</p>
          {row.conflictIds.length ? <p className="finding-meta" data-conflict>待律师分组：{row.conflictIds.join('、')}</p> : null}
        </li>;
      })}</ul> : <p className="material-empty" data-findings-empty>
        <strong>当前筛选下没有需要显示的发现。</strong>
        <span>{view.stats.pendingCount ? '待确认项仍会显示，因此这里为空不代表本案还有待确认的发现。' : '本案没有待确认项，筛选结果确实为空。'}</span>
      </p>}
    </> : null}
  </section>;
}
