import test from 'node:test';
import assert from 'node:assert/strict';
import { measured, current, sha } from './resume-verification-utils.mjs';

const green = 'ℹ tests 1\nℹ pass 1\nℹ fail 0\nℹ cancelled 0\nℹ skipped 0\n';
test('verification accepts complete measured output and current bindings', async () => {
  assert.equal(measured(green, '0').tests, 1);
  const path = 'artifacts/WB-05/resume-verification-utils.mjs';
  await current({ [path]: await sha(path) });
});
test('verification rejects nonzero exits and incomplete counters', () => {
  assert.throws(() => measured(green, '1'));
  assert.throws(() => measured(green.replace('ℹ skipped 0\n', ''), '0'));
});
test('verification rejects skips and incomplete Python output', () => {
  assert.throws(() => measured(green.replace('skipped 0', 'skipped 1'), '0'));
  assert.throws(() => measured('{"errors":0,"failures":0,"tests":2,"passed":1,"skipped":1}\nOK', '0', 'python'));
});
test('verification rejects source drift and empty bindings', async () => {
  await assert.rejects(current({ 'artifacts/WB-05/resume-verification-utils.mjs': '0'.repeat(64) }), /source drift/u);
  await assert.rejects(current({}), /empty bindings/u);
});
