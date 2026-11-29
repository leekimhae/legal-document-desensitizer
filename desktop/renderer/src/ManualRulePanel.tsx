import { useEffect, useMemo, useRef } from 'react';
import './manual.css';
import { sensitiveCategoryCatalog } from '../../shared/sensitive-contract.ts';
import { unicodeCodePointLength, unicodeCodePoints } from '../../shared/unicode-text.ts';
import {
  manualHitSegments, manualReachOf, sensitiveManualDraftSchema, sensitiveManualMessages,
  sensitiveManualPlanSchema, SENSITIVE_MANUAL_SCOPES, SENSITIVE_MANUAL_SCOPE_LABELS,
  type SensitiveManualCode, type SensitiveManualDraft, type SensitiveManualDraftDocument,
  type SensitiveManualParagraph, type SensitiveManualPlan,
} from '../../shared/manual-contract.ts';

// ---------------------------------------------------------------------------
// T06.6 - the hand-written word rules, as the lawyer's screen.
//
// This is the one board where the lawyer, not a rule, says what an occurrence is.
// They select words the engine never named, choose what to call them, and choose
// how far the rule reaches.  The screen therefore has to answer four questions the
// text panes cannot, and everything below follows from how:
//
//   * *Which words did I select, in the material's own coordinates?*  The
//     selection travels as `documentId` + `[start, end)`, and the screen prints
//     both the coordinates and the paragraph map they land in.  The map is drawn
//     from `paragraphs` - the text split on its newlines in one pass, empty
//     paragraphs included - and the selection's pieces are cut out of the material
//     text at their **own** offsets, so the highlight is a span of the paragraph it
//     says it is in.  Searching the paragraph for the words instead would put a
//     repeated line's selection on the wrong copy while every offset on screen
//     still looked right; that is the failure this pane exists to make visible, so
//     it never searches.
//   * *What will this be called, and where did that name come from?*  A selection
//     whose words already carry a token in this case is offered **that** token
//     (`suggestedFrom: 'existing'`); otherwise one is minted from the category's
//     label and the lowest free ordinal.  The screen prints the suggestion, the
//     reason, the token that would actually be used, and whether the lawyer typed
//     over it - three different facts that a single "代称" field would collapse.
//   * *How far does it reach, and how many words is that, across materials?*  The
//     three scopes are three enumerations, not three settings, so all three are on
//     screen with the one in force marked, and the reach is *counted from the
//     enumeration itself* (`manualReachOf`) rather than taken from a tally kept
//     beside it - with the engine's own statistic printed next to it, so the two
//     agreeing is something the reader can see rather than assume.
//   * *What does the case look like once every rule in force has run?*  The draft
//     is shown piece by piece: plain stretches and the tokens that replaced the
//     hits, each token naming the rule that produced it.  The panel never composes
//     the draft itself - it draws the one it was handed - because the draft is
//     rebuilt from the original text and the rules in force, and a screen that
//     spliced a copy would be a second, quieter implementation of the rules.
//
// The screen holds no state of its own (`useState` is deliberately absent): every
// fact on it comes from the plan and the draft it was handed, both already
// recomposed from the source.  That is what makes switching steps and coming back
// a non-event - there is nothing here to lose.
//
// Nothing here decides anything either.  Whether an occurrence stays is T06.3 and
// the bulk reach is T06.4; the one action this board has is "withdraw this rule",
// which it hands to the caller as an intent rather than performing.  And a
// withdrawal is a new record, never an erasure: the rule list shows both the rules
// in force and the ones that are not, so "who withdrew what" is on screen instead
// of being implied by an absence.
// ---------------------------------------------------------------------------
const categoryLabels: Record<string, string> = Object.fromEntries(
  sensitiveCategoryCatalog.categories.map((entry) => [entry.id, entry.label]));
const scopeHints: Record<string, string> = {
  'this-occurrence': '只改选中的这一处。',
  'from-here-on': '这份材料里，从选区起点起的每一处同文都改；选区之前的同文不动。',
  'every-material': '每一份材料里的全部同文都改，包括选区之前的。',
  'every-unmarked': '替换全案材料中漏识的同词，已识别处沿用复核决定。',
};
// A run of the material's text that something claims: the selection itself, or one
// of a hit's pieces.  `start`/`end` are the material's own coordinates - the same
// pair the engine measured - so the text under the mark can be compared with the
// material rather than with the paragraph.  `span` is the whole thing's span, which
// for a hit that crosses a paragraph is wider than the piece drawn here: printing
// both is what lets a reader see that one hit became two marks and not two hits.
type Mark = {
  readonly key: string;
  readonly start: number;
  readonly end: number;
  readonly kind: 'selection' | 'hit';
  readonly ruleId: string | null;
  readonly span: string;
};

const scopeLabelOf = (scope: string) =>
  SENSITIVE_MANUAL_SCOPE_LABELS[scope as keyof typeof SENSITIVE_MANUAL_SCOPE_LABELS] ?? scope;
const categoryLabelOf = (categoryId: string) => categoryLabels[categoryId] ?? categoryId;
// Which claim is drawn outside which, when two cover exactly the same characters.
// The selection is the lawyer's act and the hit is what the rules did with it, so the
// selection is the outer mark: reading outwards from the words gives "these words are
// a hit of this rule, and the rule came from this selection".
const rank: Record<string, number> = { selection: 0, hit: 1 };

// ---------------------------------------------------------------------------
// The paragraph map
// ---------------------------------------------------------------------------
// Every paragraph is drawn, empty ones included, because the paragraph list *is*
// the text: losing a blank line would move every paragraph after it.  A mark is
// clamped to the paragraph it is drawn in, which turns a hit that crosses a paragraph
// into the pieces the engine's own `segments` describe - and each mark carries the
// pair of numbers it was cut at, so a reader can check the highlight against the
// coordinates printed beside it.
//
// Marks are drawn **nested, never dropped**, and that is load-bearing rather than
// pretty.  The selection and a hit routinely cover the same characters: with the
// "this occurrence" scope the hit *is* the selection, and with the reaching scopes
// the selection sits on top of its own first hit.  A first version skipped any mark
// whose range had already been drawn, which silently threw the second claim away
// while the paragraph went on printing the number of marks it was supposed to have -
// a screen that contradicted its own count.  Here a mark that begins inside the one
// being drawn is drawn inside it, so every claim reaches the page and the counts on
// screen are the counts of shapes that exist.
function drawRuns(text: string, from: number, to: number, marks: readonly Mark[],
  paragraphIndex: number, keyBase: string, points = unicodeCodePoints(text)): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let cursor = from;
  let index = 0;
  while (index < marks.length) {
    const mark = marks[index];
    index += 1;
    if (mark.start >= to) break;
    const start = Math.max(mark.start, from);
    const end = Math.min(mark.end, to);
    // Already drawn: this mark sits inside one drawn before it, which happens when
    // two claims cover exactly the same characters.
    if (end <= cursor) continue;
    if (start > cursor) nodes.push(points.slice(cursor, start).join(''));
    const inside = marks.filter((other) => other !== mark
      && other.start >= mark.start && other.end <= mark.end);
    nodes.push(
      <mark key={`${keyBase}:${mark.key}`} data-mark-kind={mark.kind}
        data-mark-rule={mark.ruleId ?? ''} data-mark-span={mark.span}
        data-segment-paragraph={paragraphIndex} data-segment-span={`${start}-${end}`}>
        {drawRuns(text, start, end, inside, paragraphIndex, `${keyBase}:${mark.key}`, points)}
      </mark>,
    );
    cursor = end;
  }
  if (cursor < to) nodes.push(points.slice(cursor, to).join(''));
  return nodes;
}

function ParagraphPane({ text, paragraphs, marks, label }: {
  text: string; paragraphs: ReadonlyArray<SensitiveManualParagraph>;
  marks: readonly Mark[]; label: string;
}) {
  const points = unicodeCodePoints(text);
  return (
    <div className="manual-text" data-manual-text={label}>
      {paragraphs.map((paragraph) => {
        const low = paragraph.textStart;
        const high = paragraph.textStart + paragraph.length;
        const mine = marks.filter((mark) => mark.start < high && low < mark.end)
          .sort((left, right) => left.start - right.start
            || right.end - left.end || rank[left.kind] - rank[right.kind]);
        return (
          <p key={paragraph.index} className="manual-paragraph" data-paragraph={paragraph.index}
            data-paragraph-span={`${low}-${high}`} data-paragraph-length={paragraph.length}
            data-paragraph-marks={mine.length}>
            {paragraph.length === 0
              ? <span className="manual-empty" data-paragraph-empty="true">（空段落）</span>
              : drawRuns(text, low, high, mine, paragraph.index, `p${paragraph.index}`, points)}
          </p>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The selection
// ---------------------------------------------------------------------------
function SelectionBlock({ plan }: { plan: SensitiveManualPlan }) {
  const selection = plan.selection;
  return (
    <dl className="manual-selection" data-manual-selection
      data-selection-document={selection.documentId}
      data-selection-span={`${selection.start}-${selection.end}`}
      data-selection-length={selection.length}
      data-selection-paragraphs={selection.paragraphCount}
      data-selection-pages={selection.pages.join(',')}>
      <div><dt>材料</dt><dd>{selection.documentId}</dd></div>
      <div><dt>坐标</dt>
        <dd data-selection-coordinates>{`[${selection.start}, ${selection.end})`}</dd></div>
      <div><dt>长度</dt><dd>{`${selection.length} 字`}</dd></div>
      <div><dt>落在</dt>
        <dd data-selection-lands>{`${selection.paragraphCount} 个段落`
          + (selection.pages.length ? `、第 ${selection.pages.join('、')} 页` : '、未声明页码')}</dd></div>
      <div><dt>选中的字</dt>
        <dd className="manual-selection-text" data-selection-text>{selection.text}</dd></div>
    </dl>
  );
}

// ---------------------------------------------------------------------------
// The plan: what the current selection would do, before it is committed
// ---------------------------------------------------------------------------
function PlanBlock({ plan, labels }: { plan: SensitiveManualPlan; labels?: Record<string, string> }) {
  const selection = plan.selection;
  const anchor = plan.materials.find((material) => material.documentId === selection.documentId);
  const segments = anchor === undefined
    ? [] : manualHitSegments(anchor.paragraphs, selection.start, selection.end);
  // The selection's own pieces, marked in the material's text.  The segments are
  // re-derived from the coordinates here rather than read off the document, so a
  // plan whose `paragraphCount` disagreed with its offsets would show a map that
  // does not match its own count - on screen, next to the count.
  const marks: Mark[] = segments.map((segment) => ({ key: `selection:${segment.start}`,
    start: segment.start, end: segment.end, kind: 'selection', ruleId: null,
    span: `${selection.start}-${selection.end}` }));
  const reach = manualReachOf(plan);
  return (
    <section className="manual-plan" data-manual-plan="selection"
      data-plan-scope={plan.scope} data-plan-scope-label={plan.scopeLabel}
      data-plan-digest={plan.planDigest}
      data-plan-hits={plan.hitCount} data-plan-materials={plan.affectedMaterialCount}
      data-plan-cross-material={plan.stats.crossMaterial ? 'true' : 'false'}
      data-plan-cross-material-hits={plan.crossMaterialHitCount}>
      <h3>这一次选词会做什么</h3>
      <SelectionBlock plan={plan} />
      {/* The three scopes are one enumeration each, so all three are named and the
          one in force is the one marked - a screen that printed only the chosen
          scope could not show what the other two would have reached. */}
      <ul className="manual-scopes" data-manual-scopes={plan.scope}>
        {SENSITIVE_MANUAL_SCOPES.map((scope) => (
          <li key={scope} data-scope-option={scope}
            data-scope-active={scope === plan.scope ? 'true' : 'false'}>
            <span className="manual-scope-name">{SENSITIVE_MANUAL_SCOPE_LABELS[scope]}</span>
            <span className="manual-scope-hint">{scopeHints[scope]}</span>
          </li>
        ))}
      </ul>
      <p className="manual-token" data-manual-token
        data-token-suggested={plan.token.suggested} data-token-from={plan.token.suggestedFrom}
        data-token-effective={plan.token.effective} data-token-source={plan.token.source}
        data-token-category={plan.token.categoryId}>
        {`代称 ${plan.token.effective}（${categoryLabelOf(plan.token.categoryId)}）：`
          + (plan.token.suggestedFrom === 'existing'
            ? `这些字在本案已有代称，沿用它而不是另起一个名字；`
            : `本案没有同文的代称，按类别标签铸造了最低未占用的序号；`)}
        {plan.token.source === 'lawyer'
          ? `当前用的是律师填写的代称 ${plan.token.effective}（建议值 ${plan.token.suggested}）。`
          : '律师没有改动建议，用的就是建议本身。'}
      </p>
      {/* The reach, counted from the enumeration, with the engine's own statistic
          beside it: two numbers that must agree, printed where they can disagree. */}
      <p className="manual-reach" data-manual-reach
        data-reach-hits={plan.hitCount} data-reach-materials={plan.affectedMaterialCount}
        data-reach-characters={reach.total}
        data-reach-characters-engine={plan.stats.redactedCharacterCount}>
        {`影响 ${plan.affectedMaterialCount} 份材料、${plan.hitCount} 处、共 ${reach.total} 字`
          + (plan.stats.crossMaterial
            ? `——跨材料命中 ${plan.crossMaterialHitCount} 处，所以这一条规则会同时改动别份材料。`
            : '——只落在一份材料里。')
          + `（枚举自身求和 ${reach.total} 字，引擎统计 ${plan.stats.redactedCharacterCount} 字。）`}
      </p>
      <ul className="manual-by-material" data-manual-by-material>
        {plan.byMaterial.map((entry) => (
          <li key={entry.documentId} data-plan-material={entry.documentId}
            data-plan-material-hits={entry.hitCount}
            data-plan-material-characters={entry.redactedCharacterCount}>
            {`${labels?.[entry.documentId] ?? entry.documentId}：${entry.hitCount} 处、`
              + `${entry.redactedCharacterCount} 字`}
          </li>
        ))}
      </ul>
      {plan.subsumed.length ? (
        <div className="manual-subsumed" data-manual-subsumed={plan.subsumed.length}>
          <h4>被整段盖住的既有实体（{plan.subsumed.length}）</h4>
          <p>
            这些是引擎已经找到的值，整段落在命中里。只盖住一半的不在这个名单上——
            那样的选区会被拒掉，因为剩下的半截还是那个值。
          </p>
          <ul>
            {plan.subsumed.map((entry) => (
              <li key={`${entry.rowId}:${entry.start}`} data-subsumed-row={entry.rowId}
                data-subsumed-document={entry.documentId}
                data-subsumed-span={`${entry.start}-${entry.end}`}>
                {`${entry.rowId} · ${entry.documentId} [${entry.start}, ${entry.end})`}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {/* Every material in the list is one the rule reached - the contract says so,
          and it is why there is no "was not reached" row here: a material with no
          hit is not in the plan at all, and a screen that drew one would be drawing
          a material the enumeration does not contain. */}
      {plan.materials.map((material) => {
        const materialMarks: Mark[] = (material.documentId === selection.documentId ? marks : [])
          .concat(material.hits.map((hit) => ({ key: `hit:${hit.start}`,
            start: hit.start, end: hit.end, kind: 'hit', ruleId: null,
            span: `${hit.start}-${hit.end}` })));
        return (
          <article key={material.documentId} className="manual-material"
            data-plan-material-block={material.documentId}
            data-material-text-length={unicodeCodePointLength(material.text)}
            data-material-paragraphs={material.paragraphs.length}
            data-material-pages={material.pages === null ? '' : material.pages.length}
            data-material-hits={material.hits.length}>
            <h4>
              <span>{labels?.[material.documentId] ?? material.documentId}</span>
              <span className="manual-material-facts">
                {`原文 ${unicodeCodePointLength(material.text)} 字 · ${material.paragraphs.length} 个段落 · `
                  + (material.pages === null ? '未声明页码' : `${material.pages.length} 页`)}
              </span>
            </h4>
            <ParagraphPane text={material.text} paragraphs={material.paragraphs}
              marks={materialMarks} label={material.documentId} />
            <ul className="manual-hits" data-hits-of={material.documentId}>
              {material.hits.map((hit) => (
                <li key={`${hit.documentId}:${hit.start}`} data-hit-document={hit.documentId}
                  data-hit-span={`${hit.start}-${hit.end}`}
                  data-hit-paragraphs={`${hit.firstParagraph}-${hit.lastParagraph}`}
                  data-hit-segments={hit.segments.length}
                  data-hit-pages={hit.pages.join(',')}>
                  <span className="manual-hit-span">{`[${hit.start}, ${hit.end})`}</span>
                  <span className="manual-hit-word">{hit.text}</span>
                  <span className="manual-hit-where">
                    {`第 ${hit.firstParagraph}–${hit.lastParagraph} 段 · `
                      + `${hit.segments.length} 个分段`
                      + (hit.pages.length ? ` · 第 ${hit.pages.join('、')} 页` : ' · 未声明页码')}
                  </span>
                </li>
              ))}
            </ul>
          </article>
        );
      })}
    </section>
  );
}

// ---------------------------------------------------------------------------
// The rules, and the draft they compose
// ---------------------------------------------------------------------------
function RulesBlock({ draft, keptRules, onRevoke, disabled }: {
  draft: SensitiveManualDraft; keptRules: Set<string>; onRevoke?: (ruleId: string) => void; disabled?: boolean;
}) {
  const ordered = [...draft.rules].sort((left, right) => left.seq - right.seq);
  return (
    <section className="manual-rules" data-manual-rules={ordered.length}>
      <h3>规则（{ordered.length} 条，在效 {draft.stats.inForceCount} 条）</h3>
      <p className="manual-rules-note" data-manual-rules-note>
        规则清单里只有坐标与摘要：被选中的字不进日记，值的身份由摘要具名。
        撤销是追加一条记录，不是删掉一条——所以已撤销的规则仍然列在这里。
      </p>
      <ul>
        {ordered.map((rule) => (
          <li key={rule.ruleId} className="manual-rule" data-manual-rule={rule.ruleId}
            data-rule-seq={rule.seq} data-rule-in-force={rule.inForce ? 'true' : 'false'}
            data-rule-revoked-by={rule.revokedBy ?? ''} data-rule-scope={rule.scope}
            data-rule-token={rule.token} data-rule-category={rule.categoryId}
            data-rule-hits={rule.hitCount} data-rule-document={rule.documentId}
            data-rule-span={`${rule.start}-${rule.end}`} data-rule-value-digest={rule.valueDigest}>
            <span className="manual-rule-id">{rule.ruleId}</span>
            <span className="manual-rule-facts">
              {`${scopeLabelOf(rule.scope)} · ${rule.documentId} [${rule.start}, ${rule.end}) · `
                + `${rule.hitCount} 处 · 代称 ${rule.token}`}
            </span>
            <span className="manual-rule-digest" data-rule-digest-short={rule.valueDigest.slice(0, 12)}>
              {`摘要 ${rule.valueDigest.slice(0, 12)}…`}
            </span>
            {rule.inForce ? (
              <button type="button" className="manual-revoke" data-revoke-rule={rule.ruleId}
                disabled={disabled}
                onClick={() => onRevoke?.(rule.ruleId)}>
                撤销这一条
              </button>
            ) : keptRules.has(rule.ruleId) ? (
              <span data-rule-kept={rule.ruleId}>保留原文</span>
            ) : (
              <span className="manual-revoked" data-rule-withdrawn={rule.ruleId}>
                {`已撤销（第 ${rule.revokedBy} 条记录）`}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function DraftDocument({ document, labels }: {
  document: SensitiveManualDraftDocument; labels?: Record<string, string>;
}) {
  let index = 0;
  return (
    <article className="manual-draft-document" data-draft-document={document.documentId}
      data-draft-length={document.length} data-draft-hits={document.replacedHitCount}
      data-draft-redacted={document.redactedCharacterCount}
      data-draft-plain={document.plainCharacterCount}
      data-draft-token={document.tokenCharacterCount}
      data-draft-pieces={document.pieces.length}>
      <h4>
        <span>{labels?.[document.documentId] ?? document.documentId}</span>
        <span className="manual-material-facts">
          {`草稿 ${document.length} 字 · ${document.replacedHitCount} 处被替换、共 ${document.redactedCharacterCount} 字`
            + ` · 未动的 ${document.plainCharacterCount} 字 + 代称 ${document.tokenCharacterCount} 字`}
        </span>
      </h4>
      <p className="manual-draft-text" data-draft-text={document.documentId}>
        {document.pieces.map((piece) => {
          index += 1;
          return piece.kind === 'token' ? (
            <mark key={`${piece.ruleId}:${index}`} data-piece-kind="token"
              data-piece-rule={piece.ruleId} data-piece-index={index}>
              {piece.text}
            </mark>
          ) : (
            <span key={`plain:${index}`} data-piece-kind="plain" data-piece-index={index}>
              {piece.text}
            </span>
          );
        })}
      </p>
    </article>
  );
}

// ---------------------------------------------------------------------------
// The panel
// ---------------------------------------------------------------------------
export function ManualRulePanel({ plan, draft, documentLabels, state, onRevoke, disabled }: {
  plan?: unknown; draft: unknown; documentLabels?: Record<string, string>;
  state?: string | null; onRevoke?: (ruleId: string) => void; disabled?: boolean;
}): React.JSX.Element {
  const refused = useRef<HTMLParagraphElement>(null);
  const refusedPlan = useRef<HTMLParagraphElement>(null);

  // Both documents are validated before anything is drawn, and each is refused
  // under this layer's own name.  A draft the panel cannot vouch for produces no
  // screen at all - never a partial one - because a draft with some of its tokens
  // missing is exactly the failure this board exists to make visible.  A plan is
  // refused in its own block for the same reason: what it would do is unknown, and
  // a plan half-drawn would be a plan that looks like it reaches something.
  const built = useMemo(() => {
    const parsed = sensitiveManualDraftSchema.safeParse(draft);
    return parsed.success
      ? { document: parsed.data as SensitiveManualDraft, code: null as SensitiveManualCode | null }
      : { document: null, code: 'SENSITIVE_MANUAL_INPUT_INVALID' as SensitiveManualCode };
  }, [draft]);
  const builtPlan = useMemo(() => {
    if (plan === null || plan === undefined) return { document: null, code: null, absent: true };
    const parsed = sensitiveManualPlanSchema.safeParse(plan);
    return parsed.success
      ? { document: parsed.data as SensitiveManualPlan, code: null as SensitiveManualCode | null,
        absent: false }
      : { document: null, code: 'SENSITIVE_MANUAL_INPUT_INVALID' as SensitiveManualCode,
        absent: false };
  }, [plan]);
  const document: SensitiveManualDraft | null = built.document;
  const planValue: SensitiveManualPlan | null = builtPlan.document;
  const code: SensitiveManualCode = built.code ?? 'SENSITIVE_MANUAL_INPUT_INVALID';
  const planCode: SensitiveManualCode = builtPlan.code ?? 'SENSITIVE_MANUAL_INPUT_INVALID';
  useEffect(() => {
    if (!document) refused.current?.focus();
    else if (planCode !== null && !builtPlan.absent) refusedPlan.current?.focus();
  }, [document, planCode, builtPlan.absent]);

  if (!document) {
    return (
      <div className="manual-panel" data-manual-panel="refused">
        <p className="manual-refusal" role="alert" tabIndex={-1} ref={refused} data-manual-refusal={code}>
          {`${code}：${sensitiveManualMessages[code]}`}
        </p>
      </div>
    );
  }

  const stats = document.stats;
  const keptRules = new Set(document.keptHits?.map(hit => hit.ruleId));
  const withdrawn = stats.revokedCount - keptRules.size;
  return (
    <div className="manual-panel" data-manual-panel="draft"
      data-manual-version={document.manualVersion}
      data-manual-rule-count={stats.ruleCount} data-manual-in-force={stats.inForceCount}
      data-manual-revoked={withdrawn} data-manual-kept={keptRules.size} data-manual-hits={stats.hitCount}
      data-manual-tokens={stats.tokenCount}
      data-manual-draft-length={stats.draftLength} data-manual-source-length={stats.sourceLength}
      data-manual-affected-materials={stats.affectedMaterialCount}>
      <header className="manual-head">
        <h2>人工选词规则</h2>
        <p className="manual-summary" data-manual-summary>
          {`${document.documents.length} 份材料 · ${stats.ruleCount} 条规则`
            + `（在效 ${stats.inForceCount}、保留原文 ${keptRules.size}、已撤销 ${withdrawn}）· `
            + `${stats.hitCount} 处命中 · 替换掉 ${stats.redactedCharacterCount} 字 · `
            + `草稿 ${stats.draftLength} 字（原文 ${stats.sourceLength} 字）`}
        </p>
        <ul className="manual-legend" data-manual-legend>
          {SENSITIVE_MANUAL_SCOPES.map((scope) => (
            <li key={scope} data-legend-scope={scope}>
              <span className="manual-scope-name">{SENSITIVE_MANUAL_SCOPE_LABELS[scope]}</span>
              <span className="manual-scope-hint">{scopeHints[scope]}</span>
            </li>
          ))}
        </ul>
        {stats.unplacedRowCount ? (
          <p className="manual-unplaced" role="status" data-manual-unplaced={stats.unplacedRowCount}>
            {`本案仍有 ${stats.unplacedRowCount} 行没有被引擎落位。规则照样生效，但这不等于本案已经处理完——`
              + '还剩多少、算不算干净，是决定层的问题，不由本面板下结论。'}
          </p>
        ) : null}
        {state === null || state === undefined ? null : (
          <p className="manual-state" data-manual-state={state.length}>
            {`整批规则的状态是这一个字符串（${state.length} 字节），读回来就是这一屏的输入；`
              + '本面板自己不留状态，所以换一步再回来没有可丢的东西。'}
          </p>
        )}
      </header>
      {builtPlan.absent ? (
        <section className="manual-plan" data-manual-plan="none">
          <h3>还没有选区</h3>
          <p className="manual-noplan">
            在材料里框选一段文字，这里会先给出它落在哪几个段落、叫什么、会改到几处，再决定要不要落成规则。
          </p>
        </section>
      ) : planValue === null ? (
        <section className="manual-plan" data-manual-plan="refused">
          <p className="manual-refusal" role="alert" tabIndex={-1} ref={refusedPlan}
            data-manual-plan-refusal={planCode}>
            {`${planCode}：${sensitiveManualMessages[planCode]}`}
          </p>
        </section>
      ) : (
        <PlanBlock plan={planValue} labels={documentLabels} />
      )}
      <RulesBlock draft={document} keptRules={keptRules} onRevoke={onRevoke} disabled={disabled} />
      <section className="manual-draft" data-manual-draft>
        <h3>组合后的草稿</h3>
        <p className="manual-draft-note" data-manual-draft-note>
          草稿是从原文与在效规则重算出来的，不是上一份草稿改出来的；
          所以撤销一条规则时，别条规则已经盖住的字不会跟着回来。
        </p>
        {document.documents.map((entry) => (
          <DraftDocument key={entry.documentId} document={entry} labels={documentLabels} />
        ))}
      </section>
      <footer className="manual-footer">
        <p>在原文与脱敏件对照中点选人工标记，可以保留原文、恢复替换或撤销整条规则。</p>
      </footer>
    </div>
  );
}
