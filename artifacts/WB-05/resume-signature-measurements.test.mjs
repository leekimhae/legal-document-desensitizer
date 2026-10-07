import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { signatureMeasurements, verifySignatureSource } from './resume-signature-measurements.mjs';

const board = () => ({ status: 'passed', checks: [{ id: 'a', ok: true }, { id: 'b', ok: true }],
  mutations: Array.from({ length: 11 }, (_, i) => ({ id: `M${i + 1}`, observed: i === 10 ? [] : ['a'] })) });
const rows = () => board().mutations.map(row => ({ ...row, applied: true, restored: true }));
const measure = (text = 'passed (2/2 checks)', exit = '0', data = rows(), report = board()) =>
  signatureMeasurements(text, exit, data, report);
test('signature producer normalizes CRLF only; meaningful source drift still fails', () => {
  const digest = createHash('sha256').update('a\nb\n').digest('hex');
  verifySignatureSource('a\r\nb\r\n', digest);
  assert.throws(() => verifySignatureSource('a\r\nchanged\r\n', digest));
});
test('fresh signature measurements require complete producer and mutation observations', () => {
  assert.deepEqual(measure(), { boardTests: 2, mutationTests: 11 });
});
test('partial, zero-count or unsuccessful producer cannot be registered', () => {
  for (const args of [['passed (1/2 checks)'], ['passed (0/0 checks)'], ['passed (2/2 checks)', '1']])
    assert.throws(() => measure(...args));
  const report = board(); report.checks[0].ok = false;
  assert.throws(() => measure(undefined, undefined, undefined, report));
});
test('missing, duplicate or unrestored mutations cannot be registered', () => {
  assert.throws(() => measure(undefined, undefined, rows().slice(1)));
  const duplicate = rows(); duplicate[1].id = 'M1';
  assert.throws(() => measure(undefined, undefined, duplicate));
  const unrestored = rows(); unrestored[2].restored = false;
  assert.throws(() => measure(undefined, undefined, unrestored));
});
test('mutation observations must match the producer and retain the empty control', () => {
  const altered = rows(); altered[2].observed = ['foreign-check'];
  assert.throws(() => measure(undefined, undefined, altered));
  const falseControl = rows(); falseControl[10].observed = ['a'];
  assert.throws(() => measure(undefined, undefined, falseControl));
});
