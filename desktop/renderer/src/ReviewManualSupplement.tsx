import { useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { SENSITIVE_MANUAL_TOKEN_PATTERN } from '../../shared/manual-contract.ts';
import { sensitiveCategoryCatalog, type SensitiveCategoryId } from '../../shared/sensitive-contract.ts';
import type { ManualAnchor } from './manual-selection.ts';
import { editManualWords, emptyWordList, pendingManualWords } from './manual-word-list.ts';
import type { ComparisonDocument } from './review-comparison-model.ts';
import type { AddManualWords } from './save-manual-words.ts';

const tokenPattern = new RegExp(SENSITIVE_MANUAL_TOKEN_PATTERN, 'u');
const usualCategories = ['name', 'organization', 'id_card', 'phone', 'address', 'account'];
const commonLabels: Partial<Record<SensitiveCategoryId, string>> = {
  name: '人名', phone: '手机号或固定电话', account: '银行账号',
};
const categories = [...sensitiveCategoryCatalog.categories].sort((a, b) => {
  const rank = (id: string) => usualCategories.includes(id) ? usualCategories.indexOf(id) : usualCategories.length;
  return rank(a.id) - rank(b.id);
});
const categoryOptions = categories.map(item => <option key={item.id} value={item.id}>{commonLabels[item.id] ?? item.label}</option>);

export function ReviewManualSupplement({ document, documents, selection, disabled, onAdd, entityMerge }: {
  document: ComparisonDocument; documents: ComparisonDocument[]; selection: ManualAnchor | null;
  disabled: boolean; onAdd: AddManualWords; entityMerge?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [list, edit] = useReducer(editManualWords, emptyWordList);
  const input = useRef<HTMLTextAreaElement>(null);
  const submitting = useRef(false);
  useEffect(() => {
    if (!selection) return;
    setOpen(true);
    edit({ kind: 'select', anchor: selection });
  }, [selection]);
  const pending = pendingManualWords(list);
  const batch = pending.length > 1;
  const customToken = batch ? '' : list.token.trim();
  const validToken = !customToken || tokenPattern.test(customToken);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (disabled || submitting.current || !validToken || !pending.length) return;
    submitting.current = true;
    try {
      const ordered = [document, ...documents.filter(doc => doc.documentId !== document.documentId)];
      const outcome = await onAdd(pending, customToken || null, ordered);
      if (outcome.succeededTexts.length >= pending.length) {
        setOpen(false);
        edit({ kind: 'reset' });
      } else if (outcome.succeededTexts.length > 0) {
        edit({ kind: 'remove-many', values: outcome.succeededTexts });
      }
    } finally { submitting.current = false; }
  }
  return <div className="review-manual-supplement">
    <button type="button" data-review-manual-toggle aria-expanded={open} disabled={disabled}
      onClick={() => { setOpen(!open); if (!open) requestAnimationFrame(() => input.current?.focus()); }}>
      ＋ 手动补充脱敏
    </button>
    {entityMerge}
    <small>可在左栏划选漏识的文字，也可直接输入。</small>
    {open ? <form className="review-manual-form" onSubmit={submit}>
      {list.selection ? <p role="status" data-review-manual-selection>已选中「{list.selection.text}」</p> : null}
      <label className="review-manual-input">要补充的原文<textarea ref={input} data-review-manual-word rows={1} value={list.input} disabled={disabled}
        placeholder="多个词可用顿号、逗号、分号或换行隔开" onChange={event => edit({ kind: 'input', value: event.target.value })} /></label>
      {list.selection ? <button type="button" className="secondary-button" data-review-manual-queue disabled={disabled}
        onClick={() => edit({ kind: 'queue' })}>＋ 加入待添加</button> : null}
      {pending.length !== 1 ? <label>默认类别<select data-review-manual-category value={list.defaultCategoryId} disabled={disabled}
        onChange={event => edit({ kind: 'default-category', categoryId: event.target.value as SensitiveCategoryId })}>
        {categoryOptions}
      </select></label> : null}
      {batch ? <button type="button" className="secondary-button" data-review-manual-apply-category disabled={disabled}
        onClick={() => edit({ kind: 'all-categories', categoryId: list.defaultCategoryId })}>全部设为默认类别</button> : null}
      {pending.length ? <ul className="review-manual-words" aria-label="待添加的词">
        {pending.map(({ text, categoryId }) => <li key={text}>
          <span>{text}</span>
          <select aria-label={`「${text}」的类别`} data-review-manual-item-category={text}
            data-review-manual-category={batch ? undefined : true} value={categoryId} disabled={disabled}
            onChange={event => edit({ kind: 'category', text, categoryId: event.target.value as SensitiveCategoryId })}>
            {categoryOptions}
          </select>
          <button type="button" aria-label={`移出「${text}」`} data-review-manual-remove={text} disabled={disabled}
            onClick={() => edit({ kind: 'remove', value: text })}>×</button></li>)}
      </ul> : null}
      {batch ? <p className="review-manual-auto">可逐条调整类别。每个词会按自己的类别自动分配独立代称。</p>
        : <label>自定义代称（选填）<input data-review-manual-token value={list.token} maxLength={40} disabled={disabled}
          placeholder="留空自动分配" onChange={event => edit({ kind: 'token', value: event.target.value })} /></label>}
      <button type="submit" data-review-manual-add disabled={disabled || !pending.length || !validToken}>
        {batch ? `批量添加到脱敏（共 ${pending.length} 项，全案生效）` : '添加到脱敏（全案生效）'}</button>
      <small>本案所有材料中漏识的同词会一起替换，已识别处沿用复核决定。</small>
      {!validToken ? <p role="alert">请用【】括起代称，并在末尾加数字，例如【人名9】。</p> : null}
    </form> : null}
  </div>;
}
