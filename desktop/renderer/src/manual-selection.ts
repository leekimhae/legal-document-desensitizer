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
