import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { caseWindowOutcome, caseWindowSummary, fixedPointRequiredChecks, gpuAbortReading, lastStage, tail } from '../../tools/acceptance/case-window-report.mjs';

const root = resolve('.');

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

// The GPU abort, verbatim from `.runtime/logs/busy-B1.log` (2026-09-22 21:06) - the shape
// this board was blocked on for a session.  Six deaths in 1.5 s, then the browser's abort.
// Kept as the run wrote it: the pid, the timestamps and the file:line are what make the two
// Chromium messages recognisable, and a tidied fixture would be a different failure.
const GPU_ABORTED_RUN = [
  '[case] 0 makeCase',
  '[17728:0922/210623.011:ERROR:content\\browser\\gpu\\gpu_process_host.cc:1035] GPU process exited unexpectedly: exit_code=1',
  '[case] 12 review step',
  '[17728:0922/210623.671:ERROR:content\\browser\\gpu\\gpu_process_host.cc:1035] GPU process exited unexpectedly: exit_code=1',
  '[17728:0922/210623.798:ERROR:content\\browser\\gpu\\gpu_process_host.cc:1035] GPU process exited unexpectedly: exit_code=1',
  '[17728:0922/210624.190:ERROR:content\\browser\\gpu\\gpu_process_host.cc:1035] GPU process exited unexpectedly: exit_code=1',
  '[17728:0922/210624.361:ERROR:content\\browser\\gpu\\gpu_process_host.cc:1035] GPU process exited unexpectedly: exit_code=1',
  '[17728:0922/210624.479:ERROR:content\\browser\\gpu\\gpu_process_host.cc:1035] GPU process exited unexpectedly: exit_code=1',
  '[17728:0922/210624.479:FATAL:content\\browser\\gpu\\gpu_data_manager_impl_private.cc:417] GPU process isn\'t usable. Goodbye.',
].join('\n') + '\n';

test('a GPU abort preserves observations without inferring the launcher or skipped checks', () => {
  const outcome = caseWindowOutcome(GPU_ABORTED_RUN, { code: 3 });
  assert.equal(outcome.ok, false);
  // The count and the code are the reading: "the GPU was unavailable" and "something killed
  // it the moment it started, six times" are different problems with the same last line.
  assert.match(outcome.message, /died 6 time\(s\) \(exit_code 1\)/u);
  assert.match(outcome.message, /last announced stage "12 review step"/u);
  assert.match(outcome.message, /exit code 3/u);
  assert.match(outcome.message, /cause is not established/u);
  assert.doesNotMatch(outcome.message, /before `app.whenReady\(\)`|not one check ran|launch condition, not the board|sandbox isolation off/u);
  // The stage it happened to reach is still in the tail - dropped as the subject, not as evidence.
  assert.match(outcome.message, /\[case\] 12 review step/u);
});

test('a GPU abort after a verdict remains failure without claiming no checks ran', () => {
  const output = '# tests 12\n[case] 13c recovered\nGPU process isn\'t usable. Goodbye.\n';
  const outcome = caseWindowOutcome(output, { code: null, signal: 'SIGTERM' });
  assert.equal(outcome.ok, false);
  assert.match(outcome.message, /last announced stage "13c recovered"/u);
  assert.match(outcome.message, /signal SIGTERM/u);
  assert.match(outcome.message, /verdict line was printed/u);
  assert.doesNotMatch(outcome.message, /not one check ran|before `app.whenReady\(\)`/u);
});

test('a GPU fatal without child-exit lines reports missing observations, not zero GPU deaths', () => {
  const outcome = caseWindowOutcome("GPU process isn't usable. Goodbye.\n", { code: 3 });
  assert.equal(outcome.ok, false);
  assert.match(outcome.message, /no GPU child-exit lines were captured/u);
  assert.match(outcome.message, /last announced stage \(none printed\)/u);
  assert.doesNotMatch(outcome.message, /not one check ran|died 0 time/u);
});

test('the GPU reading is null for a run that failed for its own reasons', () => {
  assert.equal(gpuAbortReading(REPORTED_RUN), null,
    'a refused create is the board speaking, and it must not be re-labelled as an environment failure');
  assert.deepEqual(gpuAbortReading(GPU_ABORTED_RUN), { deaths: 6, exitCodes: ['1'] },
    'preserve observed exit codes without inferring causes');
});

// ---------------------------------------------------------------------------
// The fixed-point mode's own verdict (`WB02_REVIEW_STEP_ONLY=1`).
//
// Why this block exists.  In that mode the board writes `status: "partial"` **by design**
// (`case-acceptance.ts:1566`), and the runner's full-mode verdict therefore never matched it: run11
// reached 15e, finished it, printed its verdict line and exited 0, and the runner still reported "no
// verdict line was printed" (archive `artifacts/WB-02/WB-03/run11/`).  The fixtures below are that
// run's **real bytes**, read from the archive: the success path is the child's own output, and the
// reverse cases are copies of its real verdict line with one thing broken in each.
//
// The success path must stay narrow.  It is *not* "the word `partial` appears": the line has to parse
// as the board's own fixed-point verdict (right task, right mode, right status, a `checks` whose every
// value is `true`, and the run's own `runId`), the child has to have exited 0, and nothing else in the
// outcome may already have failed it (GPU abort, kill, non-zero exit).
//
// Which checks are required is **not** taken from the fixtures.  `NEEDED_FOR_THIS_LAUNCH` states it
// from the switches the run was started with, so a check that both the verdict and the artifact
// happened to drop is still required - the two records agreeing with each other is not evidence.

const RUN11_LOG = readFileSync(join(root, 'artifacts/WB-02/WB-03/run11/window.log'), 'utf8');
const RUN11_LINES = RUN11_LOG.split('\n');
const RUN11_CHILD_OUTPUT = (() => {
  const from = RUN11_LINES.findIndex((line) => line.startsWith('[case] 0 makeCase'));
  const to = RUN11_LINES.findIndex((line) => line.startsWith('{"task":"WB-02"'));
  assert.ok(from >= 0 && to > from, 'the run11 archive no longer carries the child output and its verdict line');
  return RUN11_LINES.slice(from, to + 1).join('\n') + '\n';
})();
const RUN11_VERDICT_LINE = RUN11_LINES.find((line) => line.startsWith('{"task":"WB-02"'));
const RUN11_VERDICT = JSON.parse(RUN11_VERDICT_LINE);
const RUN_STARTED_AT = Date.parse('2026-09-23T07:07:23Z');
const RUN11_ARTIFACT = JSON.parse(readFileSync(
  join(root, 'artifacts/WB-02/WB-03/run11/case-window-review-step.json'), 'utf8'));
const RUN11_RUN_ID = RUN11_ARTIFACT.readings.runId;
/** What a `WB02_REVIEW_STEP_ONLY=1 WB02_REVIEW_SWITCH=1` launch must produce: section 12 runs in both
 *  modes, section 15 runs because of its switch, and the full mode's twelve checks live inside
 *  `!reviewStepOnly`, so they are not this launch's to require.  Stated here rather than imported, so
 *  this board says what it expects instead of asking the implementation to confirm itself. */
const NEEDED_FOR_THIS_LAUNCH = ['reviewStepCaseIsPreparedThroughTheProduct',
  'reviewStepReadsThroughTheRenderer', 'reviewStepScreenshotCaptured',
  'reviewSwitchStaysOnTheCurrentCase'];
const SWITCH_CHECK = 'reviewSwitchStaysOnTheCurrentCase';
/** The verdict line as the board writes it after this round - run11's real record plus the run's id,
 *  which is the field the runner now holds against the artifact's (`case-acceptance.ts`). */
const RUN11_VERDICT_WITH_RUN_ID = { ...RUN11_VERDICT, runId: RUN11_RUN_ID };
/** One switched-out field at a time, on a copy of the real verdict line. */
const withVerdict = (change) => caseWindowOutcome(
  RUN11_CHILD_OUTPUT.replace(RUN11_VERDICT_LINE, JSON.stringify({ ...RUN11_VERDICT_WITH_RUN_ID, ...change })),
  { code: 0 }, { fixedPoint: true, requiredChecks: NEEDED_FOR_THIS_LAUNCH });
test('run11\'s real fixed-point run is recognised as a finished scenario', () => {
  assert.equal(RUN11_VERDICT.mode, 'review-step-only', 'the archive stopped being the fixed-point run this board is about');
  assert.equal(RUN11_VERDICT.status, 'partial', 'this mode writes `partial` by design; the fixture must keep that');
  const outcome = caseWindowOutcome(
    RUN11_CHILD_OUTPUT.replace(RUN11_VERDICT_LINE, JSON.stringify(RUN11_VERDICT_WITH_RUN_ID)),
    { code: 0 }, { fixedPoint: true, requiredChecks: NEEDED_FOR_THIS_LAUNCH });
  assert.equal(outcome.ok, true, 'a finished fixed-point run must not be reported as "no verdict": ' + outcome.message);
});

test('the fixed-point verdict is only read when the run was that mode, both ways round', () => {
  // A full-mode run's verdict must not be borrowed as a fixed-point success...
  const full = caseWindowOutcome('# tests 12\n# pass 12\n# fail 0\n', { code: 0 }, { fixedPoint: true });
  assert.equal(full.ok, false, 'the full mode\'s TAP verdict is not this mode\'s verdict');
  // ...and `partial` must not slip through the full-mode gate.
  const borrowed = caseWindowOutcome(RUN11_CHILD_OUTPUT, { code: 0 });
  assert.equal(borrowed.ok, false, 'the full mode still accepts only its own verdict');
  assert.match(borrowed.message, /ended without a verdict/u);
  for (const mode of [undefined, 'full', 'review-step-only-extra', ''])
    assert.equal(withVerdict({ mode }).ok, false, 'a wrong mode was accepted: ' + JSON.stringify(mode));
});

test('each check the fixed-point verdict declares must be exactly true', () => {
  const checks = RUN11_VERDICT.checks;
  const names = Object.keys(checks);
  assert.ok(names.length > 0, 'the fixture carries no checks, so this test would prove nothing');
  // False: the board said one of them was not true.
  assert.equal(withVerdict({ checks: { ...checks, [names[0]]: false } }).ok, false, 'a false check was accepted');
  // "Truthy" is not true: the reading is a boolean, and `1`/`'yes'` are not it.
  assert.equal(withVerdict({ checks: { ...checks, [names[0]]: 1 } }).ok, false, 'a non-boolean check was accepted');
  // Empty and absent: an empty object must not read as "nothing left to fail".
  assert.equal(withVerdict({ checks: {} }).ok, false, 'an empty check set was accepted');
  assert.equal(withVerdict({ checks: undefined }).ok, false, 'a verdict without checks was accepted');
  assert.equal(withVerdict({ checks: 'all good' }).ok, false, 'a verdict whose checks are not an object was accepted');
  // A check the launch did not ask for is not accepted either.  This assertion used to expect the
  // opposite ("whatever the verdict declares has to be true, extras are fine") while the required set
  // was defined by the verdict and the artifact agreeing - which is the arrangement this round
  // replaced, because agreement cannot notice a check that is missing from both.  Now the launch's
  // switches define the list, so a check outside it is evidence of a different launch, and test 19
  // holds the artifact to the same list.
  const invented = withVerdict({ checks: { ...checks, somethingElse: true } });
  assert.equal(invented.ok, false, 'a verdict declaring a check this launch did not ask for was accepted');
  assert.match(invented.message, /somethingElse/u, 'the refusal has to name the check it did not ask for');
});

test('a malformed fixed-point verdict is not a verdict', () => {
  const truncated = RUN11_CHILD_OUTPUT.replace(RUN11_VERDICT_LINE, RUN11_VERDICT_LINE.slice(0, 40));
  assert.equal(caseWindowOutcome(truncated, { code: 0 }, { fixedPoint: true }).ok, false,
    'a truncated JSON line was accepted');
  const wrongTask = RUN11_CHILD_OUTPUT.replace(RUN11_VERDICT_LINE,
    JSON.stringify({ ...RUN11_VERDICT, task: 'WB-01' }));
  assert.equal(caseWindowOutcome(wrongTask, { code: 0 }, { fixedPoint: true }).ok, false,
    'a verdict from another board was accepted');
  for (const status of ['passed', 'failed', 'partial ', 'PARTIAL', ''])
    assert.equal(withVerdict({ status }).ok, false, 'a wrong status was accepted: ' + JSON.stringify(status));
});

test('the word `partial` on its own is not a verdict', () => {
  for (const noise of [
    'the run was partial\n',
    '{"status":"partial"}\n',
    '{"task":"WB-02","mode":"review-step-only","status":"partial"}\n',
    '[case] 15e in flight: a partial switch\n',
    'status: partial\n',
  ]) assert.equal(caseWindowOutcome(noise, { code: 0 }, { fixedPoint: true }).ok, false,
    'a string mentioning partial was accepted as a verdict: ' + JSON.stringify(noise));
});

test('a fixed-point verdict does not survive a bad exit, a kill, a missing verdict or a GPU abort', () => {
  assert.equal(caseWindowOutcome(RUN11_CHILD_OUTPUT, { code: 1 }, { fixedPoint: true }).ok, false,
    'a non-zero exit was accepted');
  assert.equal(caseWindowOutcome(RUN11_CHILD_OUTPUT, { code: null, signal: 'SIGTERM' }, { fixedPoint: true }).ok, false,
    'a signalled run was accepted');
  const killed = caseWindowOutcome(RUN11_CHILD_OUTPUT, { code: null, timedOut: true }, { fixedPoint: true });
  assert.equal(killed.ok, false, 'a run killed by the cap was accepted');
  assert.match(killed.message, /600 s limit/u);
  const stripped = RUN11_CHILD_OUTPUT.replace(RUN11_VERDICT_LINE, '');
  assert.equal(caseWindowOutcome(stripped, { code: 0 }, { fixedPoint: true }).ok, false,
    'a run with no verdict was accepted');
  // The GPU abort outranks the verdict, as it does in the full mode.
  const aborted = caseWindowOutcome(RUN11_CHILD_OUTPUT + "GPU process isn't usable. Goodbye.\n",
    { code: 3 }, { fixedPoint: true });
  assert.equal(aborted.ok, false, 'a GPU abort after a fixed-point verdict was accepted');
  assert.match(aborted.message, /GPU FATAL/u);
  // The runner's own report is not the child's output: a log that merely quotes the verdict line inside
  // a failure note must not be read as the run's verdict.
  const quoted = 'Error: ended without a verdict\n' + RUN11_VERDICT_LINE + '\n';
  assert.equal(caseWindowOutcome(quoted, { code: 1 }, { fixedPoint: true }).ok, false,
    'the verdict line was read out of an error note');
});

// The runner's post-run summary: which artifact it reads, what it may claim, and that it is never a
// full acceptance.  Driven directly, because spawning a real window is what the rest of this board
// deliberately does not do.
const fixedSummary = (artifact, change = {}, requiredChecks = NEEDED_FOR_THIS_LAUNCH) => {
  const { verdict: verdictChange, ...artifactChange } = change;
  return caseWindowSummary({ ...artifact, ...artifactChange },
    { fixedPoint: true, startedAt: RUN_STARTED_AT, requiredChecks,
      verdict: { ...RUN11_VERDICT_WITH_RUN_ID, ...(verdictChange ?? {}) } });
};

test('a fixed-point run is summarised as a finished scenario, never as full acceptance', () => {
  const summary = fixedSummary(RUN11_ARTIFACT);
  assert.equal(summary.ok, true, summary.message);
  assert.equal(summary.report.mode, 'review-step-only');
  assert.equal(summary.report.status, 'partial');
  assert.equal(summary.report.runId, RUN11_RUN_ID);
  assert.match(summary.report.scope, /fixed-point scenario/u);
  assert.doesNotMatch(JSON.stringify(summary.report), /full acceptance|WB-03 accepted/iu);
  // The full mode must not accept this artifact: its status is the fixed-point mode's, by design.
  const asFull = caseWindowSummary(RUN11_ARTIFACT, { fixedPoint: false, startedAt: RUN_STARTED_AT });
  assert.equal(asFull.ok, false, 'a `partial` artifact was accepted as a full run');
  // A fixed-point artifact with one check no longer true is not a finished scenario either.
  const broken = { ...RUN11_ARTIFACT, checks: { ...RUN11_ARTIFACT.checks } };
  broken.checks[Object.keys(broken.checks)[0]] = false;
  assert.equal(fixedSummary(broken).ok, false, 'a fixed-point artifact with a false check was accepted');
});

test('which checks a launch owes is read off its switches, not off the records', () => {
  const launch = { WB02_REVIEW_STEP_ONLY: '1', WB02_REVIEW_SWITCH: '1' };
  assert.deepEqual(fixedPointRequiredChecks(launch), NEEDED_FOR_THIS_LAUNCH,
    'the launch this board is about owes the review checks and the switch\'s');
  const withoutSwitch = fixedPointRequiredChecks({ WB02_REVIEW_STEP_ONLY: '1' });
  assert.equal(withoutSwitch.includes(SWITCH_CHECK), false,
    'a launch that did not ask for the switch section must not require its check');
  // The other two switch-gated review sections are named the same way.
  const withOthers = fixedPointRequiredChecks({ WB02_REVIEW_STEP_ONLY: '1',
    WB02_REVIEW_FAILURE_ONLY: '1', WB02_REVIEW_BUSY: '1' });
  for (const name of ['reviewFailureShownThenRecovered', 'reviewBusyIsNamedAndNotDrawnAsData'])
    assert.ok(withOthers.includes(name), `the ${name} section's switch did not add its check`);
  // The full mode's checks live inside `!reviewStepOnly`, so none of them is a fixed-point launch's.
  for (const name of ['catalogAnsweredThroughTheRenderer', 'sealOnCollectedPassphrase',
    'namedRefusalSurvivesTheBridge'])
    assert.equal(fixedPointRequiredChecks(launch).includes(name), false,
      `a full-mode check was required of a fixed-point launch: ${name}`);
  // `'1'` is the only thing that means "on": a stray value must not quietly add a requirement.
  assert.deepEqual(fixedPointRequiredChecks({ WB02_REVIEW_STEP_ONLY: '1', WB02_REVIEW_SWITCH: 'true' }),
    withoutSwitch);
});

test('a check this launch required is still required when both records dropped it', () => {
  // The gap this closes: the verdict and the artifact were previously held against *each other*, so a
  // check that both of them dropped left them in perfect agreement.  What a
  // `WB02_REVIEW_STEP_ONLY=1 WB02_REVIEW_SWITCH=1` launch has to produce is decided by those switches,
  // so the switch's own check is required whether or not either record still mentions it.
  const dropped = { ...RUN11_ARTIFACT.checks };
  delete dropped[SWITCH_CHECK];
  const summary = fixedSummary(RUN11_ARTIFACT, { checks: dropped, verdict: { checks: dropped } });
  assert.equal(summary.ok, false, 'both records dropping the same required check was accepted');
  assert.match(summary.message, new RegExp(SWITCH_CHECK, 'u'),
    'the refusal has to name the check it is missing: ' + summary.message);

  // The same for the verdict alone: dropping it there must not read as "the rest is fine".
  const verdictDropped = fixedSummary(RUN11_ARTIFACT, { verdict: { checks: dropped } });
  assert.equal(verdictDropped.ok, false, 'a verdict that dropped a required check was accepted');

  // And for the artifact alone, with a verdict that still declares everything: an artifact that
  // under-reports must not be carried by the verdict being complete.
  const artifactDropped = fixedSummary(RUN11_ARTIFACT, { checks: dropped });
  assert.equal(artifactDropped.ok, false, 'an artifact that dropped a required check was accepted');

  // A launch that did not ask for the switch section must not require its check - and must not accept
  // an artifact that reports it either, since that is evidence of a different launch.
  const withoutSwitch = fixedSummary(RUN11_ARTIFACT, {},
    NEEDED_FOR_THIS_LAUNCH.filter((name) => name !== SWITCH_CHECK));
  assert.equal(withoutSwitch.ok, false,
    'an artifact carrying a check this launch did not ask for was accepted');
});

test('the verdict and the artifact have to be the same run', () => {
  const other = '00000000-0000-4000-8000-000000000000';
  assert.notEqual(other, RUN11_RUN_ID, 'the fixture run id must not be the one this test substitutes');
  const mismatch = fixedSummary(RUN11_ARTIFACT, { verdict: { runId: other } });
  assert.equal(mismatch.ok, false, 'a verdict from another run was accepted');
  assert.match(mismatch.message, /same run/u);
  // And a verdict with no run id at all is not this board's fixed-point verdict.
  const missing = fixedSummary(RUN11_ARTIFACT, { verdict: { runId: undefined } });
  assert.equal(missing.ok, false, 'a verdict without a run id was accepted');
  const noRunIdLine = RUN11_CHILD_OUTPUT.replace(RUN11_VERDICT_LINE, RUN11_VERDICT_LINE);
  assert.equal(caseWindowOutcome(noRunIdLine, { code: 0 },
    { fixedPoint: true, requiredChecks: NEEDED_FOR_THIS_LAUNCH }).ok, false,
  'run11\'s own line has no run id, which is exactly why the board now writes one');
});

test('an artifact from another board is not this board\'s reading', () => {
  const summary = fixedSummary(RUN11_ARTIFACT, { task: 'WB-01' });
  assert.equal(summary.ok, false, 'an artifact naming another board was accepted');
  assert.match(summary.message, /task/u);
  assert.equal(fixedSummary(RUN11_ARTIFACT, { task: undefined }).ok, false,
    'an artifact with no task at all was accepted');
});

test('an artifact older than the run is not reported as that run\'s result', () => {
  const summary = fixedSummary({ ...RUN11_ARTIFACT, capturedAt: '2026-09-21T14:26:33.907Z' });
  assert.equal(summary.ok, false, 'a stale artifact was reported as this run\'s reading');
  assert.match(summary.message, /older than the run/u);
});
