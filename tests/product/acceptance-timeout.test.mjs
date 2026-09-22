import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ACCEPTANCE_LIMITS, PROGRESS_PREFIX, RUNNER_VERDICT_PATTERN, countAttempts,
  countAttemptsSince, diagnosticMark,
  parsePromptPids, reviewStepEvidenceComplete, stageLine, watchForPrompt, withTimeout } from '../../desktop/electron/acceptance-timeout.ts';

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

test('a prompt that never ran is not read out of a task list that says so', () => {
  // The real shapes, including the two that mean "not running" - a parser that read either
  // of them as a pid would report a collector that never started.
  assert.deepEqual(parsePromptPids('INFO: No tasks are running which match the specified criteria.\n'), []);
  assert.deepEqual(parsePromptPids('"Image Name","PID","Session Name","Session#","Mem Usage"\n'), []);
  assert.deepEqual(parsePromptPids(''), []);
  assert.deepEqual(parsePromptPids('"Image Name","PID","Session Name","Session#","Mem Usage"\n"SecretPrompt.exe","29552","Console","1","10,240 K"\n'), ['29552']);
  assert.deepEqual(parsePromptPids('"SecretPromptLauncher.exe","99","Console","1","1 K"\n'), [],
    'an image whose name merely starts the same way is not the prompt');
});

test('the watch reports "not observed within N ms" rather than nothing at all', async () => {
  const seen = await watchForPrompt(() => '"SecretPrompt.exe","1","Console","1","1 K"\n', { intervalMs: 1 });
  assert.equal(seen.observed, true);
  assert.equal(seen.pid, '1');

  let calls = 0;
  // 200 ms rather than the 25 this started as: with a 1 ms interval the poll count was
  // sensitive to the scheduler, and the check went red once for that reason alone - a
  // judgment that depends on how busy the machine is is not a judgment.
  const never = await watchForPrompt(() => { calls += 1; return ''; }, { deadlineMs: 200, intervalMs: 1 });
  assert.deepEqual({ observed: never.observed, pid: never.pid }, { observed: false, pid: null });
  assert.ok(calls >= 2, 'giving up without ever polling would report the same reading for every input');

  let polls = 0;
  const later = await watchForPrompt(() => (polls++ >= 2 ? '"SecretPrompt.exe","7","Console","1","1 K"\n' : ''),
    { deadlineMs: 500, intervalMs: 1 });
  assert.equal(later.observed, true);
  assert.equal(later.pid, '7');
  assert.ok(later.waitedMs >= 0);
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

test('a review scenario passes only with both frames, each decodable and on the review step', () => {
  const frame = (name) => ({ name, bytes: 4096, width: 1024, height: 720,
    pageState: { hash: '#review', reviewPanel: true, importPanel: false, rows: ['row-1'] } });

  assert.deepEqual(reviewStepEvidenceComplete([frame('page'), frame('table')]), { ok: true, missing: [] });

  // The reverse: a missing second frame must fail, and say which one is missing.
  const noTable = reviewStepEvidenceComplete([frame('page')]);
  assert.equal(noTable.ok, false);
  assert.match(noTable.missing.join('; '), /saw 1/u);

  for (const [label, second] of [
    ['an empty file', { ...frame('table'), bytes: 0 }],
    ['a capture that is too small', { ...frame('table'), width: 10, height: 10 }],
    ['no page state beside it', { ...frame('table'), pageState: null }],
    ['a frame of the import step', { ...frame('table'), pageState: { ...frame('table').pageState, importPanel: true, hash: '#workspace' } }],
    ['a frame with no rows', { ...frame('table'), pageState: { ...frame('table').pageState, rows: [] } }],
  ]) {
    const verdict = reviewStepEvidenceComplete([frame('page'), second]);
    assert.equal(verdict.ok, false, `${label} must not pass`);
    assert.ok(verdict.missing.length > 0, `${label} must say what is wrong with it`);
  }
});

test('a phase counts requests, not the records a request leaves behind - and refuses to guess', () => {
  const rows = [
    { action: 'review.snapshot', kind: 'received', requestId: 'a' },
    { action: 'review.snapshot', kind: 'thrown', requestId: 'a' },
    { action: 'review.snapshot', kind: 'received', requestId: 'b' },
    { action: 'review.snapshot', kind: 'answered', requestId: 'b' },
    { action: 'policy.get', kind: 'received', requestId: 'c' },
    { action: 'policy.get', kind: 'answered', requestId: 'c' },
  ];
  const counted = countAttempts(rows, 'review.snapshot');
  assert.deepEqual(counted, { complete: true, attempts: 2, withoutId: 0, requestIds: ['a', 'b'] },
    'received plus thrown (or answered) for one id is one attempt, not two');
  assert.equal(countAttempts(rows, 'policy.get').attempts, 1);
  assert.equal(countAttempts(rows.slice(0, 2), 'review.snapshot').attempts, 1, 'the phase slice is the case and scenario filter');
  assert.equal(countAttempts([], 'review.snapshot').attempts, 0);

  // The reverse: a record with no id makes the reading incomplete and the count null.  Guessing a
  // number here would let "exactly four attempts" pass on evidence that cannot support it.
  const incomplete = countAttempts([...rows, { action: 'review.snapshot', kind: 'received' }], 'review.snapshot');
  assert.equal(incomplete.complete, false);
  assert.equal(incomplete.attempts, null, 'no number is reported when the evidence is incomplete');
  assert.equal(incomplete.withoutId, 1);
});

test('a phase starts at the channel sequence, not at the buffer length', () => {
  // The buffer's own bound is 32 records, and the acceptance run reached it before the busy phase
  // (measured 2026-09-22: `seq` 11..42 present while the page had already been refused four times).
  // A mark taken as the length then sits at the bound, `slice(mark)` is empty, and a phase that
  // really happened reads as zero attempts.  The sequence is the mark that survives eviction.
  const filler = Array.from({ length: 30 }, (_, index) => ({
    seq: 11 + index, action: 'policy.get', kind: 'received', requestId: 'p' + String(index) }));
  const twoBusy = [
    { seq: 41, action: 'review.snapshot', kind: 'received', requestId: 'x' },
    { seq: 42, action: 'review.snapshot', kind: 'thrown', requestId: 'x', code: 'BUSY' },
  ];
  const atBound = [...filler, ...twoBusy];
  assert.equal(atBound.length, 32, 'the buffer is at its bound');
  assert.equal(diagnosticMark(filler), 40, 'the mark is the highest sequence the buffer holds');
  assert.equal(diagnosticMark([]), 0);

  assert.equal(countAttempts(atBound.slice(atBound.length), 'review.snapshot').attempts, 0,
    'this is why the length was the wrong mark: past the bound the slice is empty');
  const counted = countAttemptsSince(atBound, diagnosticMark(filler), 'review.snapshot');
  assert.equal(counted.attempts, 1, 'the phase is counted from its own sequence window');
  assert.equal(counted.gapless, true, 'every sequence after the mark is present');

  // The honest completeness reading: a gap after the mark means this phase lost a record, and the
  // number that comes out is computed from whatever survived.  `dropped === 0` cannot answer this -
  // while the buffer is full every write evicts an old record, so it rises even when nothing of
  // ours went.  Here two sequences are missing from the window, and only `gapless` says so.
  const whole = countAttemptsSince([...filler, { seq: 41, action: 'review.snapshot', kind: 'received', requestId: 'x' },
    { seq: 42, action: 'review.snapshot', kind: 'thrown', requestId: 'x', code: 'BUSY' },
    { seq: 43, action: 'review.snapshot', kind: 'received', requestId: 'y' },
    { seq: 44, action: 'review.snapshot', kind: 'thrown', requestId: 'y', code: 'BUSY' }],
  diagnosticMark(filler), 'review.snapshot');
  assert.equal(whole.attempts, 2);
  assert.equal(whole.gapless, true);
  const lost = countAttemptsSince([...filler, { seq: 41, action: 'review.snapshot', kind: 'received', requestId: 'x' },
    { seq: 44, action: 'review.snapshot', kind: 'thrown', requestId: 'y', code: 'BUSY' }],
  diagnosticMark(filler), 'review.snapshot');
  assert.equal(lost.gapless, false, 'a sequence missing from the window is what makes the count unusable');
  assert.equal(lost.attempts, 2, 'the number keeps being computed from the survivors, so `gapless` is the gate');
});
