import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decide } from './acceptance-decision.mjs';
const json = async name => JSON.parse(await readFile(new URL(name, import.meta.url), 'utf8'));
const input = { native: await json('native-path-attacks-first.json'),
  symlink: await json('native-path-attacks-selected.json'), legacy: await json('legacy-seal-probe.json') };
const copy = () => structuredClone(input);
test('real external write cannot be registered as a passed legacy gate', () => {
  const result = decide(input);
  assert.equal(result.gates.find(g => g.id === 'retained-legacy-seal-replacement').status, 'failed');
  assert.ok(result.findings.some(f => f.id === 'WB05-01' && f.outsideByteCount > 0));
  assert.equal(result.advanceToWB06, false);
});
test('symlink creation denied is blocked, never protection success or silent skip', () => {
  assert.equal(input.symlink.results[0].attackCreated, false);
  assert.equal(input.symlink.results[0].refusal, 'EPERM');
  assert.equal(decide(input).gates.find(g => g.id === 'Main-native-file-symlink').status, 'blocked');
});
test('a named refusal alone cannot mask changed external bytes', () => {
  const changed = copy();
  changed.native.results.find(r => r.attack === 'junction-after-inspect').outsideUnchanged = false;
  assert.equal(decide(changed).gates[0].status, 'failed');
});
test('source drift invalidates a behavioral pass', () => {
  const changed = copy();
  changed.native.sourceUnchanged = false;
  assert.equal(decide(changed).gates[0].status, 'failed');
});
test('uncleaned attack cannot be accepted from its success flag', () => {
  const changed = copy();
  changed.native.results.find(r => r.attack === 'hardlink-after-inspect').cleanupAbsent = false;
  assert.equal(decide(changed).gates[0].status, 'failed');
});
test('generic ledger-invalid does not satisfy the agreed truncation distinction', () => {
  assert.equal(decide(input).gates.find(g => g.id === 'signature-truncated-distinct-code').status, 'failed');
  const changed = copy();
  changed.legacy.truncationCode = 'SENSITIVE_SIGN_LEDGER_TRUNCATED';
  assert.equal(decide(changed).gates.find(g => g.id === 'signature-truncated-distinct-code').status, 'passed');
  assert.equal(decide(changed).status, 'incomplete');
});
