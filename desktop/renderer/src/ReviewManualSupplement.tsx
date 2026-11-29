import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SENSITIVE_MANUAL_MAX_SELECTION_LENGTH, SENSITIVE_MANUAL_TOKEN_PATTERN } from '../../shared/manual-contract.ts';
import { sensitiveCategoryCatalog, type SensitiveCategoryId } from '../../shared/sensitive-contract.ts';
import { findManualAnchor, type ManualAnchor } from './manual-selection.ts';
import type { ComparisonDocument } from './review-comparison-model.ts';

export type AddManualWord = (anchor: ManualAnchor, category: SensitiveCategoryId, token: string | null) => Promise<boolean>;
const tokenPattern = new RegExp(SENSITIVE_MANUAL_TOKEN_PATTERN, 'u');
const usualCategories = ['name', 'organization', 'address', 'phone'];
const commonLabels: Partial<Record<SensitiveCategoryId, string>> = { name: '人名', address: '地名或地址', phone: '联系电话' };
const categories = [...sensitiveCategoryCatalog.categories].sort((a, b) => {
  const rank = (id: string) => usualCategories.includes(id) ? usualCategories.indexOf(id) : usualCategories.length;
  return rank(a.id) - rank(b.id);
});

export function ReviewManualSupplement({ document, documents, selection, disabled, onAdd, entityMerge }: {
  document: ComparisonDocument; documents: ComparisonDocument[]; selection: ManualAnchor | null;
  disabled: boolean; onAdd: AddManualWord; entityMerge?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState('');
  const [category, setCategory] = useState<SensitiveCategoryId>('name');
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!selection) return;
    setOpen(true); setWord(selection.text); setToken(''); setError('');
  }, [selection]);
  const customToken = token.trim();
  const validToken = !customToken || tokenPattern.test(customToken);
  const selected = selection && word === selection.text ? selection : null;
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (disabled || !validToken || !word.trim()) return;
    const anchor = selected ?? findManualAnchor([document, ...documents.filter(doc => doc !== document)], word.trim(), category);
    if (!anchor || (selected && document.items.some(item => item.start < anchor.end && anchor.start < item.end))) {
      setError('没有找到可补充的原文。请核对文字，已高亮的内容可点选处理。');
      return;
    }
    if (anchor.end - anchor.start > SENSITIVE_MANUAL_MAX_SELECTION_LENGTH) {
      setError(`每次最多可补充 ${SENSITIVE_MANUAL_MAX_SELECTION_LENGTH} 个字。`); return;
    }
    setError('');
    if (await onAdd(anchor, category, customToken || null)) {
      setOpen(false); setWord(''); setToken('');
    }
  }
  return <div className="review-manual-supplement">
    <button type="button" data-review-manual-toggle aria-expanded={open} disabled={disabled}
      onClick={() => { setOpen(!open); setError(''); if (!open) requestAnimationFrame(() => input.current?.focus()); }}>
      ＋ 手动补充脱敏
    </button>
    {entityMerge}
    <small>可在左栏划选漏识的文字，也可直接输入。</small>
    {open ? <form className="review-manual-form" onSubmit={submit}>
      {selected ? <p role="status" data-review-manual-selection>已选中「{selected.text}」</p> : null}
      <label>要补充的原文<textarea ref={input} data-review-manual-word rows={1} maxLength={2 * SENSITIVE_MANUAL_MAX_SELECTION_LENGTH} value={word} disabled={disabled}
        placeholder="例如 梁汉" onChange={event => { setWord(event.target.value); setError(''); }} /></label>
      <label>类别<select data-review-manual-category value={category} disabled={disabled}
        onChange={event => { setCategory(event.target.value as SensitiveCategoryId); setError(''); }}>
        {categories.map(item => <option key={item.id} value={item.id}>{commonLabels[item.id] ?? item.label}</option>)}
      </select></label>
      <label>自定义代称（选填）<input data-review-manual-token value={token} maxLength={40} disabled={disabled}
        placeholder="留空自动分配" onChange={event => { setToken(event.target.value); setError(''); }} /></label>
      <button type="submit" data-review-manual-add disabled={disabled || !word.trim() || !validToken}>添加到脱敏（全案生效）</button>
      <small>本案所有材料中漏识的同词会一起替换，已识别处沿用复核决定。</small>
      {!validToken ? <p role="alert">请用【】括起代称，并在末尾加数字，例如【人名9】。</p> : null}
      {error ? <p role="alert">{error}</p> : null}
    </form> : null}
  </div>;
}
