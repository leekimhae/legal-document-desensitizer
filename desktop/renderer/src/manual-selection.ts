import type { ComparisonDocument } from './review-comparison-model.ts';

export type ManualAnchor = { documentId: string; start: number; end: number; text: string };
// Keep the typed-word locator in step with manual.py's _WRAPPED_NAME.
const han = '[\\u3400-\\u4dbf\\u4e00-\\u9fff\\u{20000}-\\u{2fa1f}]';
const wrappedName = new RegExp(`^${han}(?:(?:\\r?\\n)?${han}){1,3}$`, 'u');

// DOM selection offsets count UTF-16 units; the Python rule engine counts Unicode
// code points. Convert both boundaries before sending a selection across IPC.
export function manualSelectionOffsets(text: string, start: number, end: number) {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start
    || end > text.length) throw new Error('Invalid text selection');
  const before = text.slice(0, start);
  const selected = text.slice(start, end);
  if (before.endsWith('\uD800') || /[\uD800-\uDBFF]$/u.test(before)
    || /^[\uDC00-\uDFFF]/u.test(selected)
    || /[\uD800-\uDBFF]$/u.test(selected)) throw new Error('Selection splits a Unicode character');
  return { start: Array.from(before).length, end: Array.from(text.slice(0, end)).length };
}

/** Locate a typed word in the unmarked source, retaining its actual line breaks. */
export function findManualAnchor(documents: ReadonlyArray<Pick<ComparisonDocument, 'documentId' | 'source'>>,
  word: string, categoryId: string): ManualAnchor | null {
  if (!word) return null;
  const name = categoryId === 'name' && wrappedName.test(word)
    ? new RegExp(Array.from(word.replace(/\r?\n/g, '')).join('(?:\\r?\\n)?'), 'u') : null;
  for (const doc of documents) {
    let offset = 0;
    for (const run of doc.source) {
      if (!run.id) {
        const match = name?.exec(run.text);
        const index = name ? match?.index ?? -1 : run.text.indexOf(word);
        if (index >= 0) {
          const text = match?.[0] ?? word;
          const { start, end } = manualSelectionOffsets(run.text, index, index + text.length);
          return { documentId: doc.documentId, start: offset + start, end: offset + end, text };
        }
      }
      offset += Array.from(run.text).length;
    }
  }
  return null;
}

/** Range.toString reads the source text nodes, including text inside linked marks. */
export function readPaperSelection(paper: HTMLElement, documentId: string): ManualAnchor | null {
  const selection = paper.ownerDocument.getSelection();
  if (!selection || selection.rangeCount !== 1 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!paper.contains(range.startContainer) || !paper.contains(range.endContainer)) return null;
  const prefix = range.cloneRange();
  prefix.selectNodeContents(paper);
  prefix.setEnd(range.startContainer, range.startOffset);
  const text = range.toString(), index = prefix.toString().length;
  try { return { documentId, text, ...manualSelectionOffsets(paper.textContent, index, index + text.length) }; }
  catch { return null; } // A partial surrogate has no corresponding Python source position.
}
