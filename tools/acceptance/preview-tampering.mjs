import assert from 'node:assert/strict';

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
const newline = (text) => text.match(/\r\n|\n/u)?.[0];

/** Match literal source across LF/CRLF checkouts without rewriting unrelated
 * bytes. The caller keeps the untouched Buffer for byte-exact restoration. */
export function applyPreviewTampering(original, mutation) {
  assert.ok(Buffer.isBuffer(original), 'preview tampering requires original bytes');
  const message = `tampering did not apply: ${mutation.id}`;
  // Latin-1 keeps one character per byte, including non-UTF8 bytes outside the
  // target; regexp offsets therefore address the original Buffer exactly.
  const source = original.toString('latin1');
  let patched;
  if (mutation.from === null) {
    assert.equal(typeof mutation.append, 'string');
    const ending = newline(source) ?? '\n';
    patched = Buffer.concat([original, Buffer.from(`${ending}${mutation.append.replaceAll('\r\n', '\n')
      .replaceAll('\n', ending)}${ending}`)]);
  } else {
    assert.ok(typeof mutation.from === 'string' && mutation.from.length > 0, message);
    assert.equal(typeof mutation.to, 'string');
    assert.notEqual(mutation.to.replaceAll('\r\n', '\n'), mutation.from.replaceAll('\r\n', '\n'), message);
    const pattern = mutation.from.replaceAll('\r\n', '\n').split('\n')
      .map((line) => escaped(Buffer.from(line).toString('latin1'))).join('\\r?\\n');
    const matched = new RegExp(pattern, 'u').exec(source);
    assert.ok(matched, message);
    const ending = newline(matched[0]) ?? newline(source) ?? '\n';
    const replacement = Buffer.from(mutation.to.replaceAll('\r\n', '\n').replaceAll('\n', ending));
    patched = Buffer.concat([original.subarray(0, matched.index), replacement,
      original.subarray(matched.index + matched[0].length)]);
  }
  assert.equal(patched.equals(original), false, message);
  return patched;
}
