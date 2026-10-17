import { useEffect, useMemo, useRef, useState } from 'react';
import './preview.css';
import { sensitiveCategoryCatalog } from '../../shared/sensitive-contract.ts';
import { unicodeCodePoints } from '../../shared/unicode-text.ts';
import {
  buildSensitivePreview, SensitivePreviewError, sensitivePreviewMessages,
  SENSITIVE_PREVIEW_AGENT_PANE, SENSITIVE_PREVIEW_DEFAULT_LAYOUT, SENSITIVE_PREVIEW_LAYOUT_NAMES,
  type SensitivePreview, type SensitivePreviewCode, type SensitivePreviewDocument,
  type SensitivePreviewLayout, type SensitivePreviewPane,
} from '../../shared/preview-contract.ts';

// ---------------------------------------------------------------------------
// T06.2 - the side-by-side preview, as the lawyer's screen.
//
// The screen exists to answer one question the list cannot: *what, of all I am
// looking at, would the Agent actually be given.*  Everything below follows from
// how that is answered.
//
//   * The two text panes are the **same document**, twice.  One document is on
//     screen at a time, and the middle pane is the file as it arrived while the
//     right pane is the draft the engine would publish; the occurrences are
//     located in both by the contract, not by a search.  So selecting an
//     occurrence is one action that highlights and scrolls both panes - done
//     here, in one place, rather than by two panes that each decided to follow,
//     because "synchronised" has to be a property of this component.
//   * The panes are drawn from `buildSensitivePreview`'s output and nothing
//     else.  The panel does not slice the draft, does not guess an offset and
//     does not filter: if the contract refuses, the panel renders the refusal
//     and no screen at all.  The refusal it can reach by itself is an unreadable
//     receipt; the rest are reachable from the bridge and are covered there.
//   * The boundary between internal and Agent content is *shown*, and it is
//     shown as the thing it is: the right-hand pane is labelled with the engine's
//     own pane title and its audience, the Agent pane is styled differently, and
//     the legend above the grid says which columns leave the machine.  What the
//     pane *contains* is not this component's to decide - the record it renders
//     has no field able to hold a raw value - so the labelling is a description
//     of the shape, not a promise about a stylesheet.
//   * An unfinished case does not get a draft with a hole in it.  Where one
//     occurrence has no entity the Agent pane refuses, names the rows that block
//     it, and the source pane keeps rendering: the lawyer loses one answer, not
//     the document.  The refusal names the blocking occurrences by row id and
//     never repeats their text - a refused pane that quoted what it refuses to
//     publish would publish it.
//
// What this panel deliberately does not do is decide.  Confirming, keeping,
// editing or revoking an occurrence is T06.3; bulk review with an impact preview
// is T06.4.  The index on the left is a *locator*, not the filterable findings
// list - that is T06.1 - and the footer says so rather than leaving the lawyer to
// guess whether a button is missing or merely elsewhere.
const categoryLabels: Record<string, string> = Object.fromEntries(
  sensitiveCategoryCatalog.categories.map((entry) => [entry.id, entry.label]));
const riskShort: Record<string, string> = {
  'pending-decision': '待确认', unverified: '未验证', verified: '已验证',
};
const layoutLabels: Record<SensitivePreviewLayout, string> = {
  full: '三栏：清单 · 原文 · 脱敏稿',
  focused: '双栏：原文 · 脱敏稿',
};
const paneBadges: Record<string, string> = {
  findings: '内部', source: '内部 · 全文保留原值', redacted: 'Agent · 仅含代称',
};
function codeOf(error: unknown): SensitivePreviewCode {
  return error instanceof SensitivePreviewError ? error.code : 'SENSITIVE_PREVIEW_INPUT_INVALID';
}

// A mark is always the text it spans, taken from the pane's own string.  That is
// what keeps `textContent` of the pane equal to the document: the runs are cut
// out of the text rather than rendered beside it.
function runs(text: string, spans: readonly { rowId: string; start: number; end: number }[],
  selected: string | null, audience: 'internal' | 'agent'): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const points = unicodeCodePoints(text);
  let cursor = 0;
  for (const span of spans) {
    if (span.start > cursor) nodes.push(points.slice(cursor, span.start).join(''));
    nodes.push(<mark key={span.rowId} data-row-id={span.rowId} data-start={span.start} data-end={span.end}
      data-audience={audience} data-selected={selected === span.rowId ? 'true' : 'false'}>
      {points.slice(span.start, span.end).join('')}
    </mark>);
    cursor = span.end;
  }
  if (cursor < points.length) nodes.push(points.slice(cursor).join(''));
  return nodes;
}

export function PreviewPanel({ documents, receipt, documentLabels, layout: initialLayout, disabled }: {
  documents: unknown; receipt: unknown; documentLabels?: Record<string, string>;
  layout?: SensitivePreviewLayout; disabled?: boolean;
}): React.JSX.Element {
  const [layout, setLayout] = useState<SensitivePreviewLayout>(initialLayout ?? SENSITIVE_PREVIEW_DEFAULT_LAYOUT);
  const [selected, setSelected] = useState<string | null>(null);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const refusal = useRef<HTMLParagraphElement>(null);

  // A preview that cannot be produced produces no screen at all - never a
  // partial one.  The four refusal codes are the layer's, not this panel's.
  const built = useMemo(() => {
    try {
      return { preview: buildSensitivePreview(documents, receipt, layout), code: null as SensitivePreviewCode | null };
    } catch (error) { return { preview: null, code: codeOf(error) }; }
  }, [documents, receipt, layout]);

  const preview: SensitivePreview | null = built.preview;
  // One document at a time: the two text panes are only "the same document" if
  // there is one document on screen.  The caller's choice holds while it is
  // still a document of this preview; otherwise the first one with something to
  // locate - a preview that opened on an empty file would look broken.
  const shownId = useMemo(() => {
    if (!preview) return null;
    if (chosenId && preview.documents.some((entry) => entry.documentId === chosenId)) return chosenId;
    const first = preview.documents.find((entry) => entry.source.occurrences.length) ?? preview.documents[0];
    return first ? first.documentId : null;
  }, [preview, chosenId]);
  const shown: SensitivePreviewDocument | null =
    preview?.documents.find((entry) => entry.documentId === shownId) ?? null;

  const code = built.code;
  useEffect(() => { if (code) refusal.current?.focus(); }, [code]);

  // Both panes move together, from one place.  Two panes that each scrolled
  // themselves would agree only until one of them was changed.
  useEffect(() => {
    const root = grid.current;
    if (!root || !selected) return;
    for (const pane of root.querySelectorAll<HTMLElement>('.preview-text')) {
      const mark = pane.querySelector<HTMLElement>(`[data-row-id="${selected}"]`);
      if (!mark) { pane.scrollTop = 0; continue; }
      const paneRect = pane.getBoundingClientRect(), markRect = mark.getBoundingClientRect();
      const offset = pane.scrollTop + (markRect.top - paneRect.top) - pane.clientHeight / 2;
      pane.scrollTop = Math.max(0, offset);
    }
  }, [selected, shownId, layout, built.preview]);

  const agentPane: SensitivePreviewPane | undefined =
    preview?.panes.find((pane) => pane.paneId === SENSITIVE_PREVIEW_AGENT_PANE);
  const agentRefused = agentPane?.state === 'refused';
  const tokens = shown?.source.occurrences ?? [];

  return <section className="import-card preview-panel" data-stage="preview" data-preview-panel
    aria-labelledby="preview-title">
    <div className="import-card-copy">
      <p className="card-kicker">步骤 04</p>
      <h2 id="preview-title">原文与脱敏稿</h2>
      <p>同一份文书的两套坐标：左栏是收到的原文，右栏是引擎会交给 Agent 的脱敏稿。点选任一发现，两栏一起定位到同一处。productionReady:false。</p>
      <p>本层只做预览与定位，不做决定：确认、保留、修改与撤销属后续步骤；批量复核与影响范围预览亦尚未开放。</p>
    </div>
    {code ? <p role="alert" className="workspace-error" tabIndex={-1} ref={refusal}
      data-preview-refusal data-refusal-code={code}>{sensitivePreviewMessages[code]}（{code}）</p> : null}
    {preview && shown ? <>
      <div className="preview-controls" aria-label="预览控制">
        <fieldset data-preview-layouts>
          <legend>版式</legend>
          <ul>{SENSITIVE_PREVIEW_LAYOUT_NAMES.map((name) => <li key={name}>
            <label>
              <input type="radio" name="preview-layout" data-layout-option={name}
                checked={layout === name} disabled={disabled} onChange={() => setLayout(name)} />
              <span>{layoutLabels[name]}</span>
            </label>
          </li>)}</ul>
        </fieldset>
        <fieldset data-preview-documents>
          <legend>文书</legend>
          <ul>{preview.documents.map((entry) => <li key={entry.documentId}>
            <label>
              <input type="radio" name="preview-document" data-document-option={entry.documentId}
                checked={entry.documentId === shownId} disabled={disabled}
                onChange={() => { setChosenId(entry.documentId); setSelected(null); }} />
              <span>{documentLabels?.[entry.documentId] ?? entry.documentId}</span>
              <small data-document-occurrences={entry.source.occurrences.length}>{entry.source.occurrences.length} 处</small>
            </label>
          </li>)}</ul>
        </fieldset>
      </div>
      {/* The boundary, said in words as well as drawn: the reader has to know
          which half of this screen leaves the machine without inferring it from
          a colour, and a screen that only coloured it would be describing the
          shapes rather than the truth about them. */}
      <p className="preview-legend" data-boundary-legend>
        左栏与清单栏属<strong>内部</strong>：含原文、类别与风险等级，不离开本机。右栏属 <strong>Agent</strong>：
        只含代称与偏移，是 Agent 会收到的全部内容。
        {agentRefused ? '本案未定论，右栏已具名拒绝，不产出带洞的草稿。' : ''}
      </p>
      <ul className="preview-stats" aria-live="polite" data-preview-stats
        data-layout={preview.layout} data-columns={preview.columns}
        data-publishable={preview.publishable ? 'true' : 'false'}
        data-documents={preview.stats.documentCount}
        data-occurrences={preview.stats.occurrenceCount}
        data-blocking={preview.stats.blockingCount}
        data-substituted={preview.stats.substitutedCharacterCount}
        data-agent-documents={preview.stats.agentDocumentCount}>
        <li>文书 <strong>{preview.stats.documentCount}</strong></li>
        <li>发现 <strong>{preview.stats.occurrenceCount}</strong></li>
        <li>已替换字符 <strong>{preview.stats.substitutedCharacterCount}</strong></li>
        <li>脱敏侧文书 <strong>{preview.stats.agentDocumentCount}</strong></li>
        {preview.stats.blockingCount
          ? <li data-blocking-tally>待决定 <strong>{preview.stats.blockingCount}</strong> 处，脱敏稿暂不产出</li> : null}
      </ul>
      <div className="preview-grid" data-preview-grid data-layout={preview.layout}
        data-columns={preview.columns} ref={grid}>
        {preview.panes.map((pane) => {
          if (pane.paneId === 'findings') return <section key={pane.paneId} className="preview-pane"
            data-pane-id={pane.paneId} data-pane-audience={pane.audience} data-pane-state={pane.state}>
            <header className="preview-pane-head">
              <h3>{pane.title}</h3>
              <span className="preview-badge internal" data-pane-badge>{paneBadges[pane.paneId]}</span>
            </header>
            <ul className="preview-index" aria-label="定位索引">
              {tokens.length ? tokens.map((occurrence) => <li key={occurrence.rowId}>
                <button type="button" data-index-row data-row-id={occurrence.rowId}
                  data-risk={occurrence.risk} data-category-id={occurrence.categoryId}
                  data-selected={selected === occurrence.rowId ? 'true' : 'false'}
                  disabled={disabled} onClick={() => setSelected(occurrence.rowId)}>
                  <span className={`preview-risk ${occurrence.risk}`} data-risk-badge>{riskShort[occurrence.risk]}</span>
                  <span className="preview-index-text">{occurrence.text}</span>
                  <span className="preview-index-where">{categoryLabels[occurrence.categoryId] ?? occurrence.categoryId}</span>
                  <span className="preview-index-token">
                    {occurrence.token ? `→ ${occurrence.token}` : '→ 无代称（未定论）'}
                  </span>
                </button>
              </li>) : <li className="preview-index-empty" data-index-empty>这份文书没有发现。</li>}
            </ul>
          </section>;
          // One document is on screen, so each pane of the reading pair is drawn
          // exactly once.  The draft pane is still one pane for the case rather
          // than one per file: a refused draft is refused for the whole case, and
          // drawing three refusals would suggest three separate problems.  One
          // element per pane is what keeps `columns` equal to the number of
          // children of the grid, which is the identity the bench measures.
          const perDocument = pane.paneId === 'source' || !agentRefused ? [shown] : [null];
          return perDocument.map((entry, index) => {
            const key = `${pane.paneId}-${entry ? entry.documentId : 'case'}-${index}`;
            const label = entry ? (documentLabels?.[entry.documentId] ?? entry.documentId) : null;
            if (pane.paneId === 'source' && entry) {
              return <section key={key} className="preview-pane" data-pane-id={pane.paneId}
                data-pane-audience={pane.audience} data-pane-state={pane.state} data-document-id={entry.documentId}>
                <header className="preview-pane-head">
                  <h3>{pane.title}</h3>
                  <span className="preview-badge internal" data-pane-badge>{paneBadges[pane.paneId]}</span>
                  {label ? <span className="preview-pane-where">{label}</span> : null}
                </header>
                <div className="preview-text" data-pane-text
                  data-length={entry.source.length}>
                  {runs(entry.source.text, entry.source.occurrences, selected, 'internal')}
                </div>
                <p className="preview-pane-foot">共 {entry.source.occurrences.length} 处发现，均在文内标出。</p>
              </section>;
            }
            return <section key={key} className="preview-pane agent" data-pane-id={pane.paneId}
              data-pane-audience={pane.audience} data-pane-state={pane.state}
              data-document-id={entry ? entry.documentId : ''}
              data-refusal-code={pane.refusalCode ?? ''} data-blocking-count={pane.blockingRowIds.length}>
              <header className="preview-pane-head">
                <h3>{pane.title}</h3>
                <span className="preview-badge agent" data-pane-badge>{paneBadges[pane.paneId]}</span>
              </header>
              {entry && entry.agent ? <>
                <div className="preview-text" data-pane-text
                  data-length={entry.agent.length}>
                  {runs(entry.agent.text, entry.agent.spans, selected, 'agent')}
                </div>
                <p className="preview-pane-foot">
                  这份文书 {entry.agent.spans.length} 处代称，原文 {entry.source.length} 字 → 脱敏稿 {entry.agent.length} 字。
                </p>
              </> : <div className="preview-refused" data-agent-refusal>
                <p><strong>脱敏稿暂不产出。</strong>{sensitivePreviewMessages.SENSITIVE_PREVIEW_AGENT_UNPUBLISHABLE}</p>
                <p className="preview-refused-why">阻塞的发现（仅列标识，不复述其内容）：</p>
                <ul>{pane.blockingRowIds.map((rowId) => <li key={rowId} data-blocking-row={rowId}>{rowId}</li>)}</ul>
              </div>}
            </section>;
          });
        })}
      </div>
    </> : null}
  </section>;
}
