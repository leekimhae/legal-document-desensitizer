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

/** Chromium's own words when it gives up on the GPU process and aborts the browser.  The
 *  abort is a `LOG(FATAL)` in the browser process and it happens before `app.whenReady()`
 *  resolves, so a run that dies this way cannot report it in its own voice - the words in
 *  the child's output are the only reading there is. */
const GPU_ABORT = /GPU process isn't usable\. Goodbye\./u;

/** Chromium's per-attempt line while it retries the GPU process.  Counted, because the
 *  number of attempts is the difference between "the GPU was unavailable" and "something
 *  killed it the moment it started, over and over". */
const GPU_CHILD_DIED = /GPU process exited unexpectedly: exit_code=(-?\d+)/gu;

/** The GPU abort as a reading: how many times the child died, and with which codes, or
 *  `null` when this output is not that.  Measured on 2026-09-22 - see §"the launch
 *  condition" in `docs/verification/WB-03-阻塞交接.md`: sixteen runs of the same board on
 *  the same build split 8/8 by the launch condition alone, and only the sandboxed ones
 *  carried this text. */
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
  // Before the generic branches, because this failure is not about the board at all: no
  // check ran, so reporting "failed after stage X" invites the reader to look for a defect
  // in stage X.  The condition that decides it is how the run was started.
  const gpu = gpuAbortReading(output);
  if (gpu)
    return { ok: false, message: `Case acceptance was stopped by Chromium before it could report: the GPU child process died ${gpu.deaths} time(s) (exit_code ${gpu.exitCodes.join('/')}) and the browser then aborted with "GPU process isn't usable. Goodbye." - which happens before \`app.whenReady()\`, so ${where} and ${verdict ? 'the verdict line below was not the end of the run' : 'not one check ran'} (${ended}). This is the launch condition, not the board: an Electron window run started inside this channel's process sandbox shows it and the same command run with sandbox isolation off does not, measured 8/8 against 8/8 on 2026-09-22 with \`--disable-gpu\` present in both. Check how the run was started before reading anything into the checks.\n${tail(output)}` };
  if (timedOut || code !== 0)
    return { ok: false, message: `Case acceptance failed after ${where} (${ended}${verdict ? '' : '; no verdict line was printed'}):\n${tail(output)}` };
  if (!verdict)
    return { ok: false, message: `Case acceptance ended without a verdict after ${where} (${ended}):\n${tail(output)}` };
  return { ok: true, message: '' };
}
