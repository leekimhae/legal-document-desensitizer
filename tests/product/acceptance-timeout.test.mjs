import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ACCEPTANCE_LIMITS, PROGRESS_PREFIX, RUNNER_VERDICT_PATTERN, stageLine,
  withTimeout } from '../../desktop/electron/acceptance-timeout.ts';

test('a wait that answers keeps its answer and its value', async () => {
  const value = await withTimeout(Promise.resolve({ ok: true }), 1_000, 'stage a');
  assert.deepEqual(value, { ok: true });
});

test('a wait that never answers is reported with that stage and that limit', async () => {
  const never = new Promise(() => {});
  await assert.rejects(
    () => withTimeout(never, 40, '7a vault.seal cancelled'),
    (error) => {
      assert.match(error.message, /timed out after 40ms/u);
      assert.match(error.message, /7a vault\.seal cancelled/u);
      return true;
    });
});

test('a refusal keeps its own shape: the original rejection is not read as a timeout', async () => {
  const refused = Promise.reject(new Error('SENSITIVE_RESOLUTION_STALE'));
  await assert.rejects(() => withTimeout(refused, 5_000, '12f resolve.run'),
    (error) => {
      assert.equal(error.message, 'SENSITIVE_RESOLUTION_STALE');
      assert.doesNotMatch(error.message, /timed out/u);
      return true;
    });
});

test('a timeout carries the stage it was given and no neighbouring stage', async () => {
  const never = new Promise(() => {});
  const error = await withTimeout(never, 30, '7a vault.seal cancelled').then(() => null, (caught) => caught);
  assert.ok(error instanceof Error);
  assert.doesNotMatch(error.message, /7b/u,
    'a timeout that names another stage sends the reader to the wrong section');
  assert.doesNotMatch(error.message, /timed out after 30ms: (?:$|undefined)/u);
});

test('the limits leave the engine its own allowance and bound the unboundable wait', () => {
  assert.ok(ACCEPTANCE_LIMITS.productRequestMs > 180_000,
    'scan.run carries a 180 s engine allowance, so a request limit below it would report a slow engine as a stuck harness');
  assert.ok(ACCEPTANCE_LIMITS.rendererCallMs < ACCEPTANCE_LIMITS.productRequestMs);
  assert.ok(ACCEPTANCE_LIMITS.captureMs <= 30_000);
});

test('the runner still decides a verdict by the words the guard is coupled to', () => {
  // The words moved once already: they used to live in the runner and now live in the
  // report module, which the acceptance-timeout test caught rather than assumed away.
  // So both halves are checked - the words, and that the runner decides through them.
  const report = readFileSync(fileURLToPath(new URL('../../tools/acceptance/case-window-report.mjs', import.meta.url)), 'utf8');
  assert.match(report, RUNNER_VERDICT_PATTERN,
    'the verdict words are not where the progress-line guard assumes they are');
  const runner = readFileSync(fileURLToPath(new URL('../../tools/acceptance/run-case-window.mjs', import.meta.url)), 'utf8');
  assert.match(runner, /from '\.\/case-window-report\.mjs'/u,
    'the runner must decide through the report module, or the words above are not the ones it uses');
});

test('a progress line is one line, and a stage name that would read as the verdict is refused', () => {
  const line = stageLine('12 review step');
  assert.equal(line, `${PROGRESS_PREFIX}12 review step`);
  assert.equal(line.split('\n').length, 1, 'one line per stage, or the reader cannot count them');
  assert.doesNotMatch(line, RUNNER_VERDICT_PATTERN);

  for (const collision of ['# tests 12', 'x "status":"passed"', 'two\nlines'])
    assert.throws(() => stageLine(collision), /progress line/u,
      `${JSON.stringify(collision)} would be printed into the output the runner scans for a verdict`);
});
