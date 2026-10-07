import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// Matches run-signature-acceptance.mjs:97. Raw bytes remain separately frozen.
export function verifySignatureSource(text, hash) {
  assert.match(hash, /^[a-f0-9]{64}$/u);
  assert.equal(createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex'), hash);
}

export function signatureMeasurements(text, rawExit, rows, board) {
  assert.equal(String(rawExit).trim(), '0');
  const result = text.match(/passed \((\d+)\/(\d+) checks\)/u);
  assert.ok(result && Number(result[1]) > 0 && result[1] === result[2]);
  assert.equal(board.status, 'passed');
  assert.ok(Array.isArray(board.checks) && board.checks.length === Number(result[1]) && board.checks.every(c => c.ok === true));
  assert.ok(Array.isArray(rows) && rows.length === 11);
  assert.equal(new Set(rows.map(row => row.id)).size, 11);
  for (let n = 1; n <= 11; n++) {
    const row = rows.find(item => item.id === `M${n}`);
    const expected = board.mutations?.find(item => item.id === `M${n}`);
    assert.ok(row?.applied === true && row.restored === true && Array.isArray(row.observed) && expected);
    assert.equal(row.observed.length === 0, n === 11);
    assert.deepEqual([...row.observed].sort(), [...expected.observed].sort());
  }
  return { boardTests: Number(result[1]), mutationTests: rows.length };
}
