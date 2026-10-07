import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export function measured(text, rawExit, kind = 'node') {
  assert.match(String(rawExit).trim(), /^0$/u, 'nonzero or missing exit');
  let tests;
  if (kind === 'python') {
    const row = JSON.parse(text.split(/\r?\n/u).find(line => line.startsWith('{"errors":')));
    tests = row.tests;
    assert.ok(tests > 0 && row.passed === tests && !row.failures && !row.errors && !row.skipped);
    assert.match(text, /\bOK\b/u);
  } else if (kind === 'node') {
    tests = Number(text.match(/ℹ tests (\d+)/u)?.[1]);
    assert.ok(tests > 0);
    assert.match(text, new RegExp(`ℹ pass ${tests}(?:\\r?\\n|$)`, 'u'));
    for (const field of ['fail', 'cancelled', 'skipped']) assert.match(text, new RegExp(`ℹ ${field} 0(?:\\r?\\n|$)`, 'u'));
  } else {
    assert.equal(kind, 'exit'); assert.ok(text.trim()); tests = 0;
  }
  return { exitCode: 0, tests, pass: tests, fail: 0, cancelled: 0, skipped: 0 };
}

export const sha = async path => createHash('sha256').update(await readFile(path)).digest('hex');
export async function current(bindings) {
  assert.ok(Object.keys(bindings).length > 0, 'empty bindings');
  for (const [path, hash] of Object.entries(bindings)) {
    assert.match(hash, /^[a-f0-9]{64}$/u);
    assert.equal(await sha(path), hash, `source drift: ${path}`);
  }
}
