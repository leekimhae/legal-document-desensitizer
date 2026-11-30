import { SENSITIVE_MANUAL_MAX_SELECTION_LENGTH, type SensitiveManualDraft } from '../../shared/manual-contract.ts';
import type { SensitiveCategoryId } from '../../shared/sensitive-contract.ts';
import { findManualAnchor, type ManualAnchor } from './manual-selection.ts';
import type { ComparisonDocument } from './review-comparison-model.ts';

export type PendingWord = { text: string; categoryId: SensitiveCategoryId; anchor?: ManualAnchor };
type LocatedWord = Pick<PendingWord, 'text' | 'categoryId'> & ({ anchor: ManualAnchor } | { reason: string });
type WordList = { input: string; selection: ManualAnchor | null; queued: PendingWord[]; current: PendingWord[];
  defaultCategoryId: SensitiveCategoryId; token: string };
type Edit = { kind: 'input' | 'token' | 'remove'; value: string }
  | { kind: 'remove-many'; values: string[] }
  | { kind: 'select'; anchor: ManualAnchor } | { kind: 'queue' | 'reset' }
  | { kind: 'category'; text: string; categoryId: SensitiveCategoryId }
  | { kind: 'default-category' | 'all-categories'; categoryId: SensitiveCategoryId };

export const emptyWordList: WordList = { input: '', selection: null, queued: [], current: [], defaultCategoryId: 'name', token: '' };

export function splitManualWords(input: string): string[] {
  return [...new Set(input.split(/[\r\n\u2028\u2029、，,；;]+/u).map(word => word.trim()).filter(Boolean))];
}

function initialCategory(text: string, fallback: SensitiveCategoryId): SensitiveCategoryId {
  if (/^\d{17}[\dXx]$/u.test(text)) return 'id_card';
  if (/^1[3-9]\d{9}$/u.test(text)) return 'phone';
  if (/公司|企业|集团|事务所|律所|办公室|中心|银行|医院|法院|检察院/u.test(text)) return 'organization';
  return fallback;
}

export function pendingManualWords(list: WordList): PendingWord[] {
  const words = new Map(list.queued.map(item => [item.text, item]));
  for (const item of list.current) {
    const prior = words.get(item.text);
    if (!prior) words.set(item.text, item);
    else if (!prior.anchor && item.anchor) words.set(item.text, { ...prior, anchor: item.anchor });
  }
  return [...words.values()];
}

export function editManualWords(list: WordList, edit: Edit): WordList {
  switch (edit.kind) {
    case 'input': {
      const prior = new Map(pendingManualWords(list).map(item => [item.text, item]));
      const current = splitManualWords(edit.value).map(text =>
        prior.get(text) ?? { text, categoryId: initialCategory(text, list.defaultCategoryId) });
      const next = { ...list, input: edit.value, selection: null, current };
      return pendingManualWords(next).length > 1 ? { ...next, token: '' } : next;
    }
    case 'default-category': return { ...list, defaultCategoryId: edit.categoryId };
    case 'all-categories':
    case 'category': {
      const change = (item: PendingWord) => edit.kind === 'category' && item.text !== edit.text
        ? item : { ...item, categoryId: edit.categoryId };
      return { ...list, queued: list.queued.map(change), current: list.current.map(change) };
    }
    case 'token': return { ...list, token: edit.value };
    case 'select': {
      // A drag is one exact selection, even when the source wraps a name onto two lines.
      const text = edit.anchor.text.trim();
      if (!text) return list;
      const start = edit.anchor.start + Array.from(edit.anchor.text.slice(0, edit.anchor.text.indexOf(text))).length;
      const selection = { ...edit.anchor, start, end: start + Array.from(text).length, text };
      const pending = pendingManualWords(list);
      const queued = list.selection ? list.queued : pending;
      const categoryId = pending.find(item => item.text === text)?.categoryId ?? initialCategory(text, list.defaultCategoryId);
      return { ...list, input: text, selection, queued, current: [{ text, categoryId, anchor: selection }], token: '' };
    }
    case 'queue': return { ...list, queued: pendingManualWords(list), input: '', selection: null, current: [] };
    case 'remove': {
      const queued = list.queued.filter(item => item.text !== edit.value);
      const current = list.current.filter(item => item.text !== edit.value);
      if (current.length === list.current.length) return { ...list, queued, token: '' };
      return { ...list, queued, current, input: current.map(item => item.text).join('\n'), selection: null, token: '' };
    }
    case 'remove-many': {
      const drop = new Set(edit.values);
      const queued = list.queued.filter(item => !drop.has(item.text));
      const current = list.current.filter(item => !drop.has(item.text));
      return { ...list, queued, current, input: current.map(item => item.text).join('\n'), selection: null, token: '' };
    }
    case 'reset': return { ...emptyWordList, defaultCategoryId: list.defaultCategoryId };
  }
}

// Only rebuild the search spans if the first candidate fell inside an earlier
// write in this batch. Both existing highlights and the new hits stay excluded.
function withDraftMarks(doc: ComparisonDocument, hits: SensitiveManualDraft['hits']) {
  const relevant = hits.filter(hit => hit.documentId === doc.documentId);
  if (!relevant.length) return doc;
  const marks = [...doc.items, ...relevant].sort((a, b) => a.start - b.start);
  const points = Array.from(doc.source.map(run => run.text).join(''));
  const source: ComparisonDocument['source'] = [];
  let cursor = 0;
  for (const { start, end } of marks) {
    if (end <= cursor) continue;
    if (cursor < start) source.push({ text: points.slice(cursor, start).join('') });
    source.push({ id: 'occupied', text: points.slice(Math.max(start, cursor), end).join('') });
    cursor = end;
  }
  if (cursor < points.length) source.push({ text: points.slice(cursor).join('') });
  return { documentId: doc.documentId, source };
}

export function locateManualWord(item: PendingWord, documents: ComparisonDocument[], draft: SensitiveManualDraft | null = null): LocatedWord {
  const { text, categoryId } = item;
  const tooLong = { text, categoryId, reason: `每个词最多可补充 ${SENSITIVE_MANUAL_MAX_SELECTION_LENGTH} 个字。` };
  if (text.length > SENSITIVE_MANUAL_MAX_SELECTION_LENGTH * 2 || Array.from(text).length > SENSITIVE_MANUAL_MAX_SELECTION_LENGTH) return tooLong;
  let anchor = item.anchor ?? findManualAnchor(documents, text, categoryId);
  if (anchor && draft) {
    const candidate = anchor;
    const overlaps = (hit: SensitiveManualDraft['hits'][number]) => hit.documentId === candidate.documentId
      && hit.start < candidate.end && candidate.start < hit.end;
    if (draft.hits.some(overlaps) || draft.keptHits?.some(overlaps)) {
      if (item.anchor) return { text, categoryId, reason: '选区与已高亮内容重叠。' };
      const hits = draft.keptHits ? [...draft.hits, ...draft.keptHits] : draft.hits;
      anchor = findManualAnchor(documents.map(doc => withDraftMarks(doc, hits)), text, categoryId);
    }
  }
  if (anchor && anchor.end - anchor.start > SENSITIVE_MANUAL_MAX_SELECTION_LENGTH) return tooLong;
  if (!anchor) {
    const fullSources = documents.map(doc => ({ documentId: doc.documentId, source: [{ text: doc.source.map(run => run.text).join('') }] }));
    const marked = findManualAnchor(fullSources, text, categoryId);
    return { text, categoryId, reason: marked ? '原文与已高亮内容重叠。' : '全文未命中。' };
  }
  if (item.anchor) {
    const doc = documents.find(doc => doc.documentId === anchor.documentId);
    if (!doc) return { text, categoryId, reason: '材料已变化，请重新划选。' };
    if (doc.items.some(span => span.start < anchor.end && anchor.start < span.end)) {
      return { text, categoryId, reason: '选区与已高亮内容重叠。' };
    }
  }
  return { text, categoryId, anchor };
}
