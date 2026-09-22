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
export function caseWindowOutcome(output, { code = null, signal = null, timedOut = false } = {}) {
  const stage = lastStage(output);
  const where = `stage ${stage === null ? '(none printed)' : `"${stage}"`}`;
  const ended = timedOut
    ? 'killed by the runner\'s 600 s limit'
    : `exit code ${code}${signal ? `, signal ${signal}` : ''}`;
  const verdict = VERDICT.test(String(output));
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
    return { ok: false, message: `Case acceptance ended without a verdict after ${where} (${ended}):\n${tail(output)}` };
  return { ok: true, message: '' };
}
