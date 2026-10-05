// WB-03.  Turning a child's death into a reading the reader can act on.
//
// The window board prints one line per stage as it starts, and a verdict line when it
// finishes.  The runner used to answer every kind of death with "produced no verdict" -
// which was accurate and useless, because a run that printed an assertion had already
// said exactly what was wrong and where.  On 2026-09-22 that happened: the output
// carried `[case] 12a create through the interface` and an `AssertionError` with
// `WORKSPACE_INVALID`, and the runner summarised it as no conclusion at all.
//
// So the report keeps three things the reader needs and the summary used to drop: the
// last stage reached, how the process ended (exit code, signal, or the runner's own
// limit), and the child's own last lines verbatim.  Kept here rather than inside the
// runner so it can be pointed at a real failing output in a test - a formatter that is
// only ever seen agreeing with itself is not a reading.

/** The board's progress lines.  Anchored to the line start, because the board's own
 *  `stageLine` is what writes them and its prefix is a single token. */
const STAGE_LINE = /^\[case\] (.+)$/gmu;

/** The words that mean the child reached its conclusion.  The same literal the runner
 *  has always used; `tests/product/acceptance-timeout.test.mjs` keeps the board's
 *  progress lines from ever carrying it. */
const VERDICT = /# tests|"status":"passed"/u;

/** The fixed-point mode's checks, decided by the switches the run was **started with**.
 *
 *  Deliberately not derived from the verdict and the artifact agreeing with each other: two records that
 *  both drop the same check agree perfectly, and that agreement was the hole.  The rows follow the
 *  board - section 12 runs in both modes, and 13 / 14 / 15 are each gated by their own switch
 *  (`case-acceptance.ts`), while the full mode's twelve checks live inside `!reviewStepOnly`, so they are
 *  not a fixed-point launch's to require. */
const FIXED_POINT_SECTIONS = [
  { switch: null, checks: ['reviewStepCaseIsPreparedThroughTheProduct',
    'reviewStepReadsThroughTheRenderer', 'reviewStepScreenshotCaptured'] },
  { switch: 'WB02_REVIEW_FAILURE_ONLY', checks: ['reviewFailureShownThenRecovered'] },
  { switch: 'WB02_REVIEW_BUSY', checks: ['reviewBusyIsNamedAndNotDrawnAsData'] },
  { switch: 'WB02_REVIEW_SWITCH', checks: ['reviewSwitchStaysOnTheCurrentCase'] },
];

/** The checks a fixed-point launch owes, read off that launch's own switches.  `env` is a parameter so
 *  the mapping can be pointed at a launch's real environment instead of being asserted about. */
export function fixedPointRequiredChecks(env = process.env) {
  return FIXED_POINT_SECTIONS.flatMap((row) =>
    (row.switch === null || env[row.switch] === '1' ? row.checks : []));
}

/** The fixed-point mode's own verdict: the line a `WB02_REVIEW_STEP_ONLY=1` run prints when every check
 *  its launch required comes out true.
 *
 *  That mode writes `status: "partial"` **by design** (`case-acceptance.ts`: `reviewStepOnly ?
 *  'partial' : ...`), so the full-mode `VERDICT` above can never match it.  That is why run11 - which
 *  reached 15e, finished it, printed this line and exited 0 - was reported as "no verdict line was
 *  printed" (archive `artifacts/WB-02/WB-03/run11/`).
 *
 *  Recognising it is deliberately **not** a search for the word `partial`.  The line has to parse as a
 *  standalone JSON object that names this board and this mode, to carry the run's own `runId` (so the
 *  runner can hold the verdict against the artifact of the same run), and to declare **exactly** the
 *  checks `requiredChecks` names - every one of them present, none of them extra, all of them exactly
 *  `true`.  A missing check, a false one, a non-boolean one, an invented one, a different mode, a
 *  different status, a missing run id or a truncated line all leave this returning `null` rather than
 *  passing quietly.  On its own the result still means only "one scenario finished": it is never
 *  "WB-02 or WB-03 accepted". */
export function fixedPointVerdict(output, { requiredChecks = [] } = {}) {
  const required = Array.isArray(requiredChecks) ? requiredChecks : [];
  // Nothing was asked of this run, so nothing can be concluded from it.
  if (required.length === 0) return null;
  const lines = String(output).split('\n');
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index].trim();
    if (!line.startsWith('{') || !line.endsWith('}')) continue;
    let parsed; try { parsed = JSON.parse(line); } catch { continue; }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
    if (parsed.task !== 'WB-02' || parsed.mode !== 'review-step-only' || parsed.status !== 'partial') continue;
    if (typeof parsed.runId !== 'string' || parsed.runId === '') continue;
    const checks = parsed.checks;
    if (checks === null || typeof checks !== 'object' || Array.isArray(checks)) continue;
    const declared = Object.keys(checks);
    const missing = required.filter((name) => !declared.includes(name));
    const notRequired = declared.filter((name) => !required.includes(name));
    if (missing.length > 0 || notRequired.length > 0) continue;
    if (!required.every((name) => checks[name] === true)) continue;
    return { checks: { ...checks }, runId: parsed.runId };
  }
  return null;
}

/** What the runner may say about a run that finished, given the artifact that run just wrote.
 *
 *  Two claims are kept apart on purpose.  A full run is the board's complete acceptance; a fixed-point
 *  run is **one scenario finished**, and says so in `scope`, so it cannot be read as the former.  For
 *  the fixed-point mode the artifact has to be this board's, to belong to the same run as the verdict
 *  (`runId` compared strictly), and to report exactly the checks the launch required, all true.  A
 *  stale artifact is refused as well: reporting the previous run's checks under this run's name is the
 *  same class of mistake as reporting no verdict for a run that gave one. */
export function caseWindowSummary(artifact, { fixedPoint = false, startedAt = 0, verdict = null,
  requiredChecks = [] } = {}) {
  const mode = fixedPoint ? 'review-step-only' : 'full';
  const capturedAt = Date.parse(String(artifact?.capturedAt ?? ''));
  if (!Number.isFinite(capturedAt))
    return { ok: false, message: `the artifact carries no readable capturedAt: ${JSON.stringify(artifact?.capturedAt)}` };
  if (capturedAt < startedAt)
    return { ok: false, message: `the artifact is older than the run (capturedAt ${artifact.capturedAt} < run start ${new Date(startedAt).toISOString()}), so its checks are not this run's reading` };
  if (artifact.mode !== mode)
    return { ok: false, message: `the artifact was written in mode ${JSON.stringify(artifact.mode)}, not ${JSON.stringify(mode)}` };
  if (artifact.status !== (fixedPoint ? 'partial' : 'passed'))
    return { ok: false, message: `the artifact's status is ${JSON.stringify(artifact.status)}, which is not what a ${mode} run writes` };
  if (fixedPoint) {
    if (artifact.task !== 'WB-02')
      return { ok: false, message: `the artifact is not this board's reading: its task is ${JSON.stringify(artifact.task)}` };
    const required = Array.isArray(requiredChecks) ? requiredChecks : [];
    const reported = describeChecks(artifact.checks, required);
    if (reported.problem)
      return { ok: false, message: `the artifact ${reported.problem}` };
    const printed = verdict?.checks;
    if (printed === null || typeof printed !== 'object' || Array.isArray(printed))
      return { ok: false, message: 'the fixed-point verdict carries no checks to compare with the artifact' };
    const fromVerdict = describeChecks(printed, required);
    if (fromVerdict.problem)
      return { ok: false, message: `the verdict ${fromVerdict.problem}` };
    const artifactRunId = artifact.readings?.runId;
    if (typeof verdict?.runId !== 'string' || verdict.runId === ''
      || typeof artifactRunId !== 'string' || artifactRunId === '' || verdict.runId !== artifactRunId)
      return { ok: false, message: `the verdict and the artifact are not the same run (verdict runId ${JSON.stringify(verdict?.runId)}; artifact runId ${JSON.stringify(artifactRunId)})` };
    return { ok: true, message: '', report: { task: artifact.task, runId: artifactRunId, mode,
      status: artifact.status, scope: 'fixed-point scenario only; not WB-02 or WB-03 acceptance',
      checks: { ...artifact.checks } } };
  }
  const reported = describeChecks(artifact?.checks, Array.isArray(artifact?.checks) ? [] : Object.keys(artifact?.checks ?? {}));
  if (reported.problem) return { ok: false, message: `the artifact ${reported.problem}` };
  return { ok: true, message: '', report: { task: artifact.task, mode, status: artifact.status,
    scope: 'full case-window acceptance', checks: artifact.checks } };
}

/** Whether a `checks` object is exactly `required`, all true - and, when it is not, the one sentence that
 *  says which way.  Shared by the verdict and the artifact so both are held to the same list. */
function describeChecks(checks, required) {
  if (checks === null || typeof checks !== 'object' || Array.isArray(checks))
    return { problem: `carries no checks: ${JSON.stringify(checks)}` };
  const declared = Object.keys(checks);
  const missing = required.filter((name) => !declared.includes(name));
  const notRequired = declared.filter((name) => !required.includes(name));
  const notTrue = required.filter((name) => declared.includes(name) && checks[name] !== true);
  const wrong = [
    missing.length > 0 ? `missing: ${missing.join(', ')}` : '',
    notRequired.length > 0 ? `not required by this launch: ${notRequired.join(', ')}` : '',
    notTrue.length > 0 ? `not true: ${notTrue.join(', ')}` : '',
  ].filter(Boolean);
  if (wrong.length > 0)
    return { problem: `does not report exactly the checks this launch requires, all true (${wrong.join('; ')})` };
  return { problem: null };
}

export function lastStage(output) {
  const stages = [...String(output).matchAll(STAGE_LINE)].map((match) => match[1].trim());
  return stages.length ? stages[stages.length - 1] : null;
}

/** The child's last `keep` lines.  A report that carried a whole run's output would be
 *  a message nobody reads, and one that carried only the first lines would drop the
 *  error - so it is the tail, and the caller is told how much it is. */
export function tail(output, keep = 40) {
  const lines = String(output).replaceAll('\r\n', '\n').trimEnd().split('\n');
  const kept = lines.slice(-keep);
  return (lines.length > kept.length ? `[... ${lines.length - kept.length} earlier lines omitted]\n` : '') + kept.join('\n');
}

/** Recognise the fatal signature. It does not identify the cause or app lifecycle phase. */
const GPU_ABORT = /GPU process isn't usable\. Goodbye\./u;

/** Count captured child-exit lines, not an inferred killer or restart threshold. */
const GPU_CHILD_DIED = /GPU process exited unexpectedly: exit_code=(-?\d+)/gu;

/** Captured exit-line count and codes, or null when the fatal signature is absent. */
export function gpuAbortReading(output) {
  const text = String(output);
  if (!GPU_ABORT.test(text)) return null;
  const codes = [...text.matchAll(GPU_CHILD_DIED)].map((match) => match[1]);
  return { deaths: codes.length, exitCodes: [...new Set(codes)] };
}

/** What the runner should say about a finished child.
 *
 *  Order matters.  A non-zero exit or a kill leads, with the no-verdict clause as a
 *  detail rather than the subject: the reader has to be able to tell "it failed and
 *  said why" from "it stopped without saying anything", and the old single sentence
 *  could not. */
export function caseWindowOutcome(output, { code = null, signal = null, timedOut = false } = {},
  { fixedPoint = false, requiredChecks = [] } = {}) {
  const stage = lastStage(output);
  const where = `stage ${stage === null ? '(none printed)' : `"${stage}"`}`;
  const ended = timedOut
    ? 'killed by the runner\'s 600 s limit'
    : `exit code ${code}${signal ? `, signal ${signal}` : ''}`;
  // Which line counts as this run's conclusion depends on the mode it ran in: the full mode's TAP
  // verdict, or the fixed-point mode's own record against the checks its launch required - and the
  // latter is only ever read as "the scenario finished", by the caller.  Everything else about this
  // function is mode-independent.
  const fixed = fixedPoint ? fixedPointVerdict(output, { requiredChecks }) : null;
  const verdict = fixedPoint ? fixed !== null : VERDICT.test(String(output));
  // stdout/stderr ordering cannot locate the crash within a stage. Neither the signature
  // nor absence of launcher text establishes sandboxing, the terminating actor, or checks run.
  const gpu = gpuAbortReading(output);
  if (gpu) {
    const observed = gpu.deaths
      ? `captured output reports the GPU child process died ${gpu.deaths} time(s) (exit_code ${gpu.exitCodes.join('/')})`
      : 'no GPU child-exit lines were captured';
    return { ok: false, message: `Case acceptance recorded Chromium GPU FATAL (${ended}; last announced ${where}; ${verdict ? 'a verdict line was printed but does not override the fatal' : 'no verdict line was printed'}): ${observed}. The cause is not established by this output; preserve launcher, profile and child-process evidence without changing Electron security settings.\n${tail(output)}` };
  }
  if (timedOut || code !== 0)
    return { ok: false, message: `Case acceptance failed after ${where} (${ended}${verdict ? '' : '; no verdict line was printed'}):\n${tail(output)}` };
  if (!verdict)
    return { ok: false, message: fixedPoint
      ? `Case acceptance ended without the fixed-point mode's own verdict for this launch after ${where} (${ended}): the line has to be this board's \`review-step-only\` record, carry the run id, and declare exactly the checks this launch requires (${requiredChecks.join(', ') || 'none stated'}).\n${tail(output)}`
      : `Case acceptance ended without a verdict after ${where} (${ended}):\n${tail(output)}` };
  // The verdict travels with the reading so the caller can hold it against the artifact of the same
  // run: its checks and its `runId` in the fixed-point mode, `null` in the full mode, which has no
  // such record.
  return { ok: true, message: '', verdict: fixed };
}
