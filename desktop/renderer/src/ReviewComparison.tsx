import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { sensitiveDecisionTokenSchema } from '../../shared/decision-contract.ts';
import type { ComparisonDocument, ComparisonItem } from './review-comparison-model.ts';
import { readPaperSelection, type ManualAnchor } from './manual-selection.ts';
import { ReviewManualSupplement } from './ReviewManualSupplement.tsx';
import type { AddManualWords } from './save-manual-words.ts';
import './review-comparison.css';

type Decide = (rowId: string, kind: 'confirm' | 'keep' | 'edit', token?: string) => void;
type ScopeOptions = { matchingCount: (rowId: string) => number; sync: boolean; setSync: (value: boolean) => void };
type ManualActions = { onAdd: AddManualWords; onRule: (ruleId: string, mode?: 'keep' | 'restore') => void; entityMerge?: ReactNode };
const labels: Record<ComparisonItem['state'], string> = {
  undecided: '待复核', keep: '保留原文', confirm: '已替换', edit: '已替换', manual: '人工替换',
};

function AliasEditor({ item, disabled, onDecide }: { item: ComparisonItem; disabled: boolean; onDecide: Decide }) {
  const [token, setToken] = useState(item.token ?? item.suggestedToken ?? '');
  const valid = sensitiveDecisionTokenSchema.safeParse(token.trim()).success;
  return <details className="comparison-alias"><summary>修改代称</summary>
    <form onSubmit={event => { event.preventDefault(); if (valid && !disabled) onDecide(item.id, 'edit', token.trim()); }}>
      <label>新代称<input value={token} disabled={disabled} onChange={event => setToken(event.target.value)}
        placeholder="例如【企业2】" maxLength={40} /></label>
      <button type="submit" disabled={!valid || disabled}>保存代称</button>
      {token && !valid ? <small>请用【】括起代称，并在末尾加数字，如【企业2】。</small> : null}
    </form>
  </details>;
}

export function ReviewScopeControl({ count, sync, setSync, disabled }: {
  count: number; disabled: boolean; sync: boolean; setSync: (value: boolean) => void;
}) {
  if (count <= 1) return null;
  return <label className="review-sync-choice">
    <input type="checkbox" data-review-sync checked={sync} disabled={disabled}
      onChange={event => setSync(event.target.checked)} />
    全案共 {count} 处，{sync ? '将同步处理' : '仅处理这处'}
  </label>;
}

function DocumentPapers({ doc, documents, focusId, disabled, onDecide, scope, onAdd, onRule, entityMerge }: {
  doc: ComparisonDocument; documents: ComparisonDocument[]; focusId?: string; disabled: boolean; onDecide: Decide; scope: ScopeOptions;
} & ManualActions) {
  const [choice, setChoice] = useState<string | null>(null);
  const [selection, setSelection] = useState<ManualAnchor | null>(null);
  const byId = useMemo(() => new Map(doc.items.map(item => [item.id, item])), [doc]);
  const current = (choice && byId.get(choice)) || doc.items[0];
  const activeIndex = current ? doc.items.indexOf(current) : -1;
  const count = current && !current.ruleId ? scope.matchingCount(current.id) : 0;
  const synchronize = scope.sync && count > 1;
  const papers = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setChoice(null); setSelection(null);
    for (const pane of papers.current?.querySelectorAll<HTMLElement>('[data-review-paper]') ?? []) pane.scrollTop = 0;
  }, [doc.documentId]);
  useEffect(() => { if (focusId) setChoice(focusId); }, [focusId]);
  useEffect(() => {
    if (!choice || !papers.current) return;
    for (const paper of papers.current.querySelectorAll<HTMLElement>('[data-review-paper]')) {
      const mark = paper.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!mark) continue;
      const bounds = paper.getBoundingClientRect(), word = mark.getBoundingClientRect();
      if (word.top < bounds.top || word.bottom > bounds.bottom)
        paper.scrollTop += word.top - bounds.top - (paper.clientHeight - word.height) / 2;
    }
  }, [choice, doc]);

  function selectText(element: HTMLElement) {
    if (disabled) return;
    const anchor = readPaperSelection(element, doc.documentId);
    if (anchor?.text.trim()) setSelection(anchor);
  }
  const paper = (side: 'source' | 'draft') => <section className="comparison-column">
    <h3>{side === 'source' ? '原始材料' : '脱敏后效果'}
      {side === 'draft' ? <small>复核草稿</small> : null}
    </h3>
    <div className="comparison-paper" tabIndex={0} role="region" data-review-paper={side}
      onMouseUp={side === 'source' ? event => selectText(event.currentTarget) : undefined}
      onKeyUp={side === 'source' ? event => { if (event.shiftKey) selectText(event.currentTarget); } : undefined}
      aria-label={side === 'source' ? '当前材料原文' : '当前材料脱敏草稿'}>
      {side === 'draft' && doc.overlap ? <span role="alert">人工选词与已识别的内容重叠，暂时无法生成脱敏稿。请在高级工具中撤销重叠的人工规则。</span> : null}
      {doc[side].map((run, index) => {
        if (!run.id) return run.text;
        const item = byId.get(run.id)!;
        const selected = current?.id === item.id;
        return <button key={index} type="button" className="comparison-mark" data-state={item.state}
          aria-pressed={selected} tabIndex={selected ? 0 : -1}
          title={side === 'draft' && item.state === 'undecided' ? `原文：${item.original}（待确认）` : labels[item.state]}
          onClick={() => { if (side !== 'source' || window.getSelection()?.isCollapsed !== false) setChoice(item.id); }}>{run.text}</button>;
      })}
    </div>
  </section>;

  return <>
    <div className="comparison-papers" ref={papers}>{paper('source')}{paper('draft')}</div>
    <div className="comparison-legend" aria-label="高亮说明">
      <span data-state="undecided">待复核（预览代称）</span><span data-state="confirm">已替换</span><span data-state="keep">保留原文</span>
      {doc.items.some(item => item.state === 'manual') ? <span data-state="manual">人工替换</span> : null}
    </div>
    <ReviewManualSupplement key={doc.documentId} document={doc} documents={documents} selection={selection?.documentId === doc.documentId ? selection : null}
      disabled={disabled} onAdd={onAdd} entityMerge={entityMerge} />
    {current ? <div className="comparison-item" data-review-choice>
      <div className="comparison-choice-nav">
        <button type="button" aria-label="上一处" disabled={activeIndex === 0} onClick={() => setChoice(doc.items[activeIndex - 1].id)}>‹</button>
        <span>{activeIndex + 1} / {doc.items.length}</span>
        <button type="button" aria-label="下一处" disabled={activeIndex === doc.items.length - 1} onClick={() => setChoice(doc.items[activeIndex + 1].id)}>›</button>
      </div>
      {current.organizationAssociation ? <p data-organization-association role="status">
        已关联本案已确认企业「{current.organizationAssociation.fullName}」，建议采用其当前代称 {current.organizationAssociation.token}。
        此简称仍待人工确认；点击替换仅确认这处，不改变其他决定。
      </p> : null}
      <div className="comparison-value" aria-live="polite"><strong>{current.original}</strong><span data-state={current.state}>{labels[current.state]}</span>
        {current.token || current.suggestedToken ? <small>{current.token ? '代称' : '建议'} {current.token ?? current.suggestedToken}</small> : null}
      </div>
      {current.ruleId ? <div className="comparison-decisions" role="group" aria-label="手动补充的处理方式">
        <small>此规则共 {current.ruleHitCount} 处</small>
        {current.state === 'keep' ? <button type="button" disabled={disabled} data-review-manual-restore
          onClick={() => onRule(current.ruleId!, 'restore')}>恢复替换（整条规则）</button>
          : <button type="button" disabled={disabled} data-review-manual-keep
            onClick={() => onRule(current.ruleId!, 'keep')}>保留原文（整条规则）</button>}
        <button type="button" disabled={disabled} data-review-manual-revoke
          onClick={() => onRule(current.ruleId!)}>撤销补充（整条规则）</button>
      </div> : <>
        <div className="comparison-decisions" role="group" aria-label="这处如何处理">
          <button type="button" aria-pressed={current.state === 'confirm' || current.state === 'edit'}
            disabled={disabled || !current.suggestedToken || (!synchronize && current.state === 'confirm')} onClick={() => onDecide(current.id, 'confirm')}>替换</button>
          <button type="button" aria-pressed={current.state === 'keep'} disabled={disabled || (!synchronize && current.state === 'keep')}
            onClick={() => onDecide(current.id, 'keep')}>保留原文</button>
        </div>
        <AliasEditor key={`${current.id}-${current.token ?? ''}-${current.suggestedToken ?? ''}`} item={current} disabled={disabled} onDecide={onDecide} />
        <ReviewScopeControl {...scope} count={count} disabled={disabled} />
        {!current.suggestedToken ? <small>此处尚无建议代称，可保留原文或填写代称。</small> : null}
      </>}
    </div> : <p className="comparison-empty">本份材料没有识别到敏感信息。</p>}
  </>;
}

export function ReviewComparison({ documents, documentLabels, disabled, onDecide, scope, onAdd, onRule, entityMerge }: {
  documents: ComparisonDocument[];
  documentLabels: Readonly<Record<string, string>>; disabled: boolean; onDecide: Decide; scope: ScopeOptions;
} & ManualActions): React.JSX.Element {
  const [selectedDocument, setSelectedDocument] = useState<string | null>(null);
  const [lastAdded, setLastAdded] = useState<ManualAnchor | null>(null);
  const current = documents.find(doc => doc.documentId === selectedDocument) ?? documents[0];
  if (!current) return <p className="workspace-error" role="alert">材料或复核记录已更新，请刷新后再对照。</p>;
  const focusId = lastAdded?.documentId === current.documentId
    ? current.items.find(item => item.ruleId && item.start === lastAdded.start && item.end === lastAdded.end)?.id : undefined;
  const addAndSelect: AddManualWords = async (items, token, ordered) => {
    const saved = await onAdd(items, token, ordered);
    if (saved.anchor) { setSelectedDocument(saved.anchor.documentId); setLastAdded(saved.anchor); }
    return saved;
  };
  return <section className="review-comparison" aria-label="原文与脱敏件对照" data-review-comparison>
    <div className="comparison-documents" role="group" aria-label="切换材料">
      {documents.map((doc, index) => <button type="button" key={doc.documentId}
        aria-pressed={current.documentId === doc.documentId} disabled={disabled} onClick={() => setSelectedDocument(doc.documentId)}>
        {documentLabels[doc.documentId] || `第 ${index + 1} 份材料`}</button>)}
    </div>
    <DocumentPapers doc={current} documents={documents} focusId={focusId} disabled={disabled}
      onDecide={onDecide} scope={scope} onAdd={addAndSelect} onRule={onRule} entityMerge={entityMerge} />
  </section>;
}
