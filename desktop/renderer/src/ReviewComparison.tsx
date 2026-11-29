import { useEffect, useMemo, useRef, useState } from 'react';
import { sensitiveDecisionTokenSchema } from '../../shared/decision-contract.ts';
import type { ComparisonDocument, ComparisonItem } from './review-comparison-model.ts';
import './review-comparison.css';

type Decide = (rowId: string, kind: 'confirm' | 'keep' | 'edit', token?: string) => void;
type ScopeOptions = { matchingCount: (rowId: string) => number; sync: boolean; setSync: (value: boolean) => void };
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

function DocumentPapers({ doc, disabled, onDecide, scope }: {
  doc: ComparisonDocument; disabled: boolean; onDecide: Decide; scope: ScopeOptions;
}) {
  const [choice, setChoice] = useState<string | null>(null);
  const byId = useMemo(() => new Map(doc.items.map(item => [item.id, item])), [doc]);
  const current = (choice && byId.get(choice)) || doc.items[0];
  const activeIndex = current ? doc.items.indexOf(current) : -1;
  const count = current && current.state !== 'manual' ? scope.matchingCount(current.id) : 0;
  const synchronize = scope.sync && count > 1;
  const papers = useRef<HTMLDivElement>(null);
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

  const paper = (side: 'source' | 'draft') => <section className="comparison-column">
    <h3>{side === 'source' ? '原始材料' : '脱敏后效果'}
      {side === 'draft' ? <small>复核草稿</small> : null}
    </h3>
    <div className="comparison-paper" tabIndex={0} role="region" data-review-paper={side}
      aria-label={side === 'source' ? '当前材料原文' : '当前材料脱敏草稿'}>
      {side === 'draft' && doc.overlap ? <span role="alert">人工选词与已识别的内容重叠，暂时无法生成脱敏稿。请在高级工具中撤销重叠的人工规则。</span> : null}
      {doc[side].map((run, index) => {
        if (!run.id) return run.text;
        const item = byId.get(run.id)!;
        const selected = current?.id === item.id;
        return <button key={index} type="button" className="comparison-mark" data-state={item.state}
          aria-pressed={selected} tabIndex={selected ? 0 : -1} title={labels[item.state]}
          onClick={() => setChoice(item.id)}>{run.text}</button>;
      })}
    </div>
  </section>;

  return <>
    <div className="comparison-papers" ref={papers}>{paper('source')}{paper('draft')}</div>
    <div className="comparison-legend" aria-label="高亮说明">
      <span data-state="undecided">待复核</span><span data-state="confirm">已替换</span><span data-state="keep">保留原文</span>
      {doc.items.some(item => item.state === 'manual') ? <span data-state="manual">人工替换</span> : null}
    </div>
    {current ? <div className="comparison-item" data-review-choice>
      <div className="comparison-choice-nav">
        <button type="button" aria-label="上一处" disabled={activeIndex === 0} onClick={() => setChoice(doc.items[activeIndex - 1].id)}>‹</button>
        <span>{activeIndex + 1} / {doc.items.length}</span>
        <button type="button" aria-label="下一处" disabled={activeIndex === doc.items.length - 1} onClick={() => setChoice(doc.items[activeIndex + 1].id)}>›</button>
      </div>
      <div className="comparison-value" aria-live="polite"><strong>{current.original}</strong><span data-state={current.state}>{labels[current.state]}</span>
        {current.token || current.suggestedToken ? <small>{current.token ? '代称' : '建议'} {current.token ?? current.suggestedToken}</small> : null}
      </div>
      {current.state === 'manual' ? <small>可在高级工具中撤销这条人工规则。</small> : <>
        <div className="comparison-decisions" role="group" aria-label="这处如何处理">
          <button type="button" aria-pressed={current.state === 'confirm' || current.state === 'edit'}
            disabled={disabled || !current.suggestedToken || (!synchronize && current.state === 'confirm')} onClick={() => onDecide(current.id, 'confirm')}>替换</button>
          <button type="button" aria-pressed={current.state === 'keep'} disabled={disabled || (!synchronize && current.state === 'keep')}
            onClick={() => onDecide(current.id, 'keep')}>保留原文</button>
        </div>
        <AliasEditor key={`${current.id}-${current.token ?? ''}`} item={current} disabled={disabled} onDecide={onDecide} />
        <ReviewScopeControl {...scope} count={count} disabled={disabled} />
        {!current.suggestedToken ? <small>此处尚无建议代称，可保留原文或填写代称。</small> : null}
      </>}
    </div> : <p className="comparison-empty">本份材料没有识别到敏感信息。</p>}
  </>;
}

export function ReviewComparison({ documents, documentLabels, disabled, onDecide, scope }: {
  documents: ComparisonDocument[];
  documentLabels: Readonly<Record<string, string>>; disabled: boolean; onDecide: Decide; scope: ScopeOptions;
}): React.JSX.Element {
  const [selectedDocument, setSelectedDocument] = useState<string | null>(null);
  const current = documents.find(doc => doc.documentId === selectedDocument) ?? documents[0];
  if (!current) return <p className="workspace-error" role="alert">材料或复核记录已更新，请刷新后再对照。</p>;
  return <section className="review-comparison" aria-label="原文与脱敏件对照" data-review-comparison>
    <div className="comparison-documents" role="group" aria-label="切换材料">
      {documents.map((doc, index) => <button type="button" key={doc.documentId}
        aria-pressed={current.documentId === doc.documentId} onClick={() => setSelectedDocument(doc.documentId)}>
        {documentLabels[doc.documentId] || `第 ${index + 1} 份材料`}</button>)}
    </div>
    <DocumentPapers key={current.documentId} doc={current} disabled={disabled} onDecide={onDecide} scope={scope} />
  </section>;
}
