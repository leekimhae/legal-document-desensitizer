import { useState } from 'react';
import { SENSITIVE_BATCH_MAX_VALUES, sensitiveBatchTokenSchema } from '../../shared/batch-contract.ts';
import type { MergeChoice } from './review-merge-choices.ts';

export type MergeEntities = (values: string[], token: string) => Promise<boolean>;

export function ReviewEntityMerge({ choices, disabled, onMerge }: {
  choices: MergeChoice[]; disabled: boolean; onMerge: MergeEntities;
}) {
  const [open, setOpen] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [custom, setCustom] = useState<string | null>(null);
  const selected = ids.flatMap(id => choices.find(choice => choice.entityId === id) ?? []);
  const activeCategory = selected[0]?.category ?? null;
  const tokens = [...new Set(selected.flatMap(choice => choice.tokens))];
  const token = custom ?? selected[0]?.preferred ?? '';
  const valid = sensitiveBatchTokenSchema.safeParse(token.trim()).success;
  function toggle(id: string) {
    setIds(before => before.includes(id) ? before.filter(value => value !== id) : [...before, id]);
    setCustom(null);
  }
  return <>
    <button type="button" data-review-merge-toggle disabled={disabled} aria-expanded={open}
      onClick={() => setOpen(!open)}>合并同名实体</button>
    {open ? <form className="review-merge-form" data-review-merge-form onSubmit={async event => {
      event.preventDefault();
      const validIds = selected.map(choice => choice.entityId).filter((id): id is string => Boolean(id));
      if (!disabled && validIds.length >= 2 && valid && await onMerge(validIds, token.trim())) {
        setOpen(false); setIds([]); setCustom(null);
      }
    }}>
      <h3>合并同名实体</h3>
      <p>勾选指向同一人或同一企业的称呼（仅限同一类别）。全案中这些称呼和此前已合并的称呼会一起更新。</p>
      {(['organization', 'name'] as const).map(category => {
        const members = choices.filter(choice => choice.category === category);
        const categoryLocked = activeCategory !== null && activeCategory !== category;
        return <fieldset key={category} disabled={disabled || categoryLocked}>
          <legend>{category === 'organization' ? '企业名称' : '人名'}</legend>
          {members.length ? members.map(choice => <label key={choice.key}>
            <input type="checkbox" data-review-merge-option value={choice.entityId ?? ''} checked={ids.includes(choice.entityId ?? '')}
              disabled={!choice.entityId || categoryLocked || (!ids.includes(choice.entityId) && ids.length >= SENSITIVE_BATCH_MAX_VALUES)}
              onChange={() => { if (choice.entityId) toggle(choice.entityId); }} />
            <span>{choice.description}{!choice.entityId ? ' · 请先核对分组' : ''}</span>
          </label>) : <small>本案暂无此类称呼。</small>}
        </fieldset>;
      })}
      <div className="review-merge-controls">
        <label>保留哪个代称<select disabled={disabled || !tokens.length} data-review-merge-select
          value={tokens.includes(token) ? token : ''} onChange={event => setCustom(event.target.value)}>
          <option value="">{tokens.length ? '自定义代称' : '先勾选称呼'}</option>
          {tokens.map(value => <option key={value}>{value}</option>)}
        </select></label>
        <label>统一代称<input data-review-merge-token value={token} disabled={disabled || !selected.length}
          maxLength={40} placeholder="例如【企业1】" onChange={event => setCustom(event.target.value)} /></label>
        <button type="submit" data-review-merge-apply disabled={disabled || selected.length < 2 || !valid}>合并为同一代称</button>
      </div>
      {token && !valid ? <p role="alert">请用【】括起代称，末尾加数字，例如【企业1】。</p> : null}
    </form> : null}
  </>;
}
