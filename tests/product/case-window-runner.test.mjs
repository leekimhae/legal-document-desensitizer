import assert from 'node:assert/strict';
import test from 'node:test';
import { caseWindowOutcome, lastStage, tail } from '../../tools/acceptance/case-window-report.mjs';

// The window runner's own reporting, pointed at the output of a run that failed.
//
// Why this file exists.  On 2026-09-22 the board reached stage 12a, was refused by the
// product, and printed the assertion and the refusal code - and the runner answered
// "Case acceptance produced no verdict", which is true of a dead child and of a child
// that never spoke, and therefore says nothing about either.  The fixture below is that
// run's output verbatim: the reading that was available, and thrown away.

const REPORTED_RUN = [
  '[case] 11 named refusal',
  '[case] 12 review step',
  '[case] 12a create through the interface',
  'AssertionError: the interface refused to create a case: {"protocolVersion":1,"ok":false,',
  '"error":{"code":"WORKSPACE_INVALID","message":"工作区结构或清单校验未通过，已停止操作。"}}',
].join('\n') + '\n';

test('a run that failed and said why is reported with its stage, exit code and error', () => {
  const outcome = caseWindowOutcome(REPORTED_RUN, { code: 1 });
  assert.equal(outcome.ok, false);
  assert.match(outcome.message, /stage "12a create through the interface"/u);
  assert.match(outcome.message, /exit code 1/u);
  assert.match(outcome.message, /AssertionError/u, 'the child\'s own error has to survive into the report');
  assert.match(outcome.message, /WORKSPACE_INVALID/u);
  assert.doesNotMatch(outcome.message, /produced no verdict/u,
    'the summary that hid the assertion is the thing this report replaces');
});

test('a run that died silently says so, rather than borrowing the failed run\'s words', () => {
  const outcome = caseWindowOutcome('', { code: 1 });
  assert.equal(outcome.ok, false);
  assert.match(outcome.message, /stage \(none printed\)/u);
  assert.match(outcome.message, /exit code 1/u);
  assert.match(outcome.message, /no verdict line was printed/u);
});

test('a run killed by the cap names the stage it was in', () => {
  const outcome = caseWindowOutcome('[case] 7a vault.seal cancelled\n', { code: null, timedOut: true });
  assert.equal(outcome.ok, false);
  // The label, not the words: the tail carries the same stage line verbatim, so matching
  // on the name alone would pass with the label missing - measured, declared {1,3,6} and
  // observed {1,6} against a mutation that emptied the label.
  assert.match(outcome.message, /stage "7a vault\.seal cancelled"/u);
  assert.match(outcome.message, /600 s limit/u);
});

test('a verdict is still required, and is not manufactured by a zero exit code', () => {
  assert.equal(caseWindowOutcome('noise\n', { code: 0 }).ok, false);
  assert.equal(caseWindowOutcome('[case] 12i screenshot\n# tests 12\n# pass 12\n# fail 0\n', { code: 0 }).ok, true);
});

test('a verdict followed by a crash is a failure, and is not reported as a missing verdict', () => {
  const outcome = caseWindowOutcome('# tests 12\n', { code: 9 });
  assert.equal(outcome.ok, false);
  assert.match(outcome.message, /exit code 9/u);
  assert.doesNotMatch(outcome.message, /no verdict line was printed/u,
    'that clause is for runs that never spoke; saying it here would send the reader looking for output that exists');
});

test('the last stage is the last announced one, and absent when none was announced', () => {
  assert.equal(lastStage(REPORTED_RUN), '12a create through the interface');
  assert.equal(lastStage('[case] one\nnot a stage\n[case] two\n'), 'two');
  assert.equal(lastStage(''), null);
});

test('the tail keeps the end of the output and says how much it dropped', () => {
  const output = Array.from({ length: 60 }, (_, index) => `line ${index}`).join('\n');
  const kept = tail(output, 10);
  assert.match(kept, /^\[\.\.\. 50 earlier lines omitted\]\nline 50\n/u);
  assert.match(kept, /line 59$/u);
  assert.equal((tail('a\nb\nc\n', 10).match(/\n/gu) ?? []).length, 2, 'a short output is passed through whole');
});
