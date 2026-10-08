import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import * as processPolicy from '../../tools/regression/test-process.mjs';

const ordinary = 480_000;
const budget = (file, requested = ordinary, windowBudget = Infinity) => {
  assert.equal(typeof processPolicy.regressionFileBudget, 'function');
  return processPolicy.regressionFileBudget(file, requested, windowBudget);
};

// Removing the safe-text exception would again cut off both category readings
// at eight minutes, before the real AppContainer chain can finish.
test('safe-text case preparation can finish beyond the ordinary eight-minute cutoff', () => {
  assert.ok(budget('tests/product/release-safe-text-case.test.mjs') >= 35 * 60 * 1000);
});

test('both sequential region formats retain their declared hour and cleanup margin', () => {
  assert.ok(budget('tests/product/region-case-chain.test.mjs') >= 2 * 60 * 60 * 1000 + 120_000);
});

test('requested run channel stays distinct from deduplicated observed channels', () => {
  assert.equal(typeof processPolicy.regressionChannels, 'function');
  assert.deepEqual(processPolicy.regressionChannels('wb05-final-current', {
    unit: { a: { channel: 'historical' }, b: { channel: 'wb05-final-current' } },
    contract: { c: { channel: 'wb05-final-current' }, d: { channel: null } },
  }), { channel: 'wb05-final-current', channels: ['historical', 'wb05-final-current'] });
});

test('an invocation keeps its channel before the first measurement exists', () => {
  assert.equal(typeof processPolicy.regressionChannels, 'function');
  assert.deepEqual(processPolicy.regressionChannels('fresh-empty-run', {}), {
    channel: 'fresh-empty-run', channels: [],
  });
});

test('failure diagnostics retain actual child stdout and the complete error stack', () => {
  assert.equal(typeof processPolicy.testFailureTranscript, 'function');
  const result = spawnSync(process.execPath, ['-e',
    "console.log('stdout diagnostic sentinel'); function outer() { throw Error('deep stderr sentinel'); } outer();"], {
    encoding: 'utf8', windowsHide: true, timeout: 10_000, env: processPolicy.testEnvironment(),
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Error: deep stderr sentinel[\s\S]*at outer/);
  const transcript = processPolicy.testFailureTranscript(result);
  assert.ok(transcript.includes(result.stdout));
  assert.ok(transcript.includes(result.stderr), 'a failure stack must not be shortened to its first case name');
});

test('six sequential native recovery scenarios fit their existing case deadlines', () => {
  // The first case runs recovery and two rollbacks (360s); the remaining five
  // have 180s, 180s, 120s, 120s and 120s deadlines. The file was killed at 480s
  // while its last scenario still owned a native journal, before those deadlines.
  const caseDeadlines = 360_000 + 180_000 + 180_000 + 120_000 + 120_000 + 120_000;
  assert.ok(budget('tests/product/release-recover-engine-session.test.mjs') >= caseDeadlines + 120_000);
  assert.equal(budget('tests/product/project-navigation.test.mjs'), ordinary);
  assert.equal(budget('tests/product/release-recover-engine-session.test.mjs', ordinary, 60_000), 60_000);
});

test('ordinary files retain the requested limit and a larger explicit limit is respected', () => {
  assert.equal(budget('tests/product/project-navigation.test.mjs'), ordinary);
  assert.equal(budget('tests/product/project-navigation.test.mjs', 1_000), 1_000);
  const larger = 60 * 60 * 1000;
  assert.equal(budget('tests/product/release-safe-text-case.test.mjs', larger), larger);
});

test('zero explicitly disables a per-file limit even for a long native chain', () => {
  assert.equal(budget('tests/product/release-safe-text-case.test.mjs', 0), 0);
  assert.equal(budget('tests/product/region-case-chain.test.mjs', 0), 0);
  assert.equal(budget('tests/product/project-navigation.test.mjs', 0), 0);
});

test('a finite run window still bounds a file with an explicitly unlimited wait', () => {
  assert.equal(budget('tests/product/release-safe-text-case.test.mjs', 0, 60_000), 60_000);
  assert.equal(budget('tests/product/project-navigation.test.mjs', 0, 60_000), 60_000);
  assert.equal(budget('tests/product/project-navigation.test.mjs', 30_000, 60_000), 30_000);
});
