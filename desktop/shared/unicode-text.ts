import { z } from 'zod';

// Receipt lengths and offsets use Unicode scalar values, matching Python.
export function unicodeCodePoints(text: string): string[] {
  if (typeof text !== 'string') throw new TypeError('Text must contain Unicode scalar values');
  const points = Array.from(text);
  for (const point of points) {
    const value = point.codePointAt(0)!;
    if (value >= 0xd800 && value <= 0xdfff) throw new TypeError('Text must contain Unicode scalar values');
  }
  return points;
}

export function unicodeCodePointLength(text: string): number {
  if (typeof text !== 'string') throw new TypeError('Text must contain Unicode scalar values');
  let length = 0;
  for (const point of text) {
    const value = point.codePointAt(0)!;
    if (value >= 0xd800 && value <= 0xdfff) throw new TypeError('Text must contain Unicode scalar values');
    length += 1;
  }
  return length;
}

// JSON Schema maxLength already counts code points. Preserve its numeric limits
// while validating scalar strings with the same unit in Zod.
export function unicodeScalarTextSchema(min: number, max: number) {
  return z.string().refine(text => {
    if (text.length > max * 2) return false;
    try {
      const length = unicodeCodePointLength(text);
      return length >= min && length <= max;
    } catch { return false; }
  }, { message: 'Text must contain Unicode scalar values within its length limits', abort: true })
    .meta({ minLength: min, maxLength: max });
}
