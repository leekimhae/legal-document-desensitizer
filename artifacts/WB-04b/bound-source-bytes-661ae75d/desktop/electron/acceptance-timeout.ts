/** WB-03.  The two things the window harness needs in order to say *where* it stopped.
 *
 *  The harness prints once, at the end, and every request it makes is an
 *  `executeJavaScript` with no limit.  So a request that never settles and a run that
 *  is merely slow have the same reading: no output, no exception, killed by the
 *  runner's own 600 s limit.  On 2026-09-21 that is exactly what happened - the run
 *  produced no verdict, and nothing on disk said which section it died in.
 *
 *  Hence: one line per stage written *as the stage starts*, and a limit on every wait.
 *  A stage that stops becomes a reading (`timed out ... <stage>`), not an absence.
 *
 *  `withTimeout` keeps the original rejection.  Turning a product refusal into a
 *  timeout would replace one reading with a differently-shaped one - the failure this
 *  whole harness exists to avoid - so only "nothing arrived" is a timeout, and the
 *  label is the stage's own label rather than some neighbouring stage's.
 */

export const ACCEPTANCE_LIMITS = {
  /** A DOM read or a hash navigation: it either answers promptly or not at all. */
  rendererCallMs: 30_000,
  /** A product request.  `scan.run` carries its own 180 s engine allowance, so this has
   *  to sit above that - a slow engine must not be reported as a stuck harness. */
  productRequestMs: 240_000,
  /** A frame grab.  The window is never shown (see the comment in `case-acceptance.ts`),
   *  and a `capturePage()` on a window that never painted is the one wait here with no
   *  natural end. */
  captureMs: 10_000,
};

export const PROGRESS_PREFIX = '[case] ';

/** The words `run-case-window.mjs` looks for to decide a run produced a verdict at all.
 *  Kept as the same literal, and checked against that file by
 *  `tests/product/acceptance-timeout.test.mjs`: the coupling is the point. */
export const RUNNER_VERDICT_PATTERN = /# tests|"status":"passed"/u;

/** The progress line's format, kept here rather than inlined so that the property that
 *  matters can be enforced instead of hoped for.
 *
 *  A progress line goes to the same output the runner scans, and the runner's rule is
 *  "the verdict words appeared somewhere, so the child reached its conclusion".  A stage
 *  name carrying those words would therefore let a killed run read as a finished one -
 *  which is the exact confusion these lines were added to remove.  So a name that would
 *  collide is refused here, loudly, rather than printed. */
export const stageLine = (stage: string): string => {
  if (RUNNER_VERDICT_PATTERN.test(stage))
    throw new Error(`a progress line may not carry the verdict's own words: ${JSON.stringify(stage)}`);
  if (stage.includes('\n'))
    throw new Error(`a progress line is one line: ${JSON.stringify(stage)}`);
  return `${PROGRESS_PREFIX}${stage}`;
};

/** WB-03.  Whether a review scenario's evidence is complete.
 *
 *  Two frames and two page states, and a scenario is only allowed to pass with all four: a
 *  screenshot that was not written, decoded to nothing, or belongs to a page that was not the
 *  review step is not evidence.  Kept here as a pure function so the rule can be pointed at a
 *  missing frame in a test - the board calls it, but a rule that is only ever seen agreeing
 *  with a passing run is not a rule. */
export interface ReviewFrameEvidence {
  name: string; bytes: number; width: number; height: number;
  pageState: { hash?: unknown; reviewPanel?: unknown; importPanel?: unknown; rows?: unknown } | null;
}

export function reviewStepEvidenceComplete(frames: ReviewFrameEvidence[]): { ok: boolean; missing: string[] } {
  const missing: string[] = [];
  if (frames.length !== 2) missing.push(`expected the two frames (the page and the table), saw ${frames.length}`);
  for (const frame of frames) {
    const reasons: string[] = [];
    if (!(frame.bytes > 0)) reasons.push('the file is empty');
    if (!(frame.width > 200 && frame.height > 200)) reasons.push(`the capture is ${frame.width}x${frame.height}`);
    const state = frame.pageState;
    if (!state) reasons.push('no page state was recorded beside it');
    else {
      if (String(state.hash ?? '') !== '#review') reasons.push(`the page was on ${String(state.hash)}`);
      if (state.reviewPanel !== true) reasons.push('the review panel was not mounted');
      if (state.importPanel === true) reasons.push('the import step was still on the page');
      if (!Array.isArray(state.rows) || state.rows.length === 0) reasons.push('no data rows');
    }
    if (reasons.length) missing.push(`${frame.name}: ${reasons.join(', ')}`);
  }
  return { ok: missing.length === 0, missing };
}

/** WB-03.  How many times a page asked, counted from the channel's own records.
 *
 *  Three things this refuses to do.  It does not count *records*: one request leaves two of them
 *  (it arrives, it is answered), so a record count would double every attempt.  It does not count
 *  records of other actions: the caller names the action, and the phase's slice names the case and
 *  the scenario.  And it does not guess: a record without a request id cannot be matched to
 *  another, so its presence makes the whole reading **incomplete** and the count `null` - a number
 *  that might be wrong is worse than no number when the check is "exactly four attempts". */
export interface AttemptCount {
  complete: boolean; attempts: number | null; withoutId: number; requestIds: string[];
}

export function countAttempts(records: readonly { action?: string; kind?: string; requestId?: string }[],
  action: string): AttemptCount {
  const mine = records.filter((row) => row.action === action);
  const ids: string[] = [];
  let withoutId = 0;
  for (const row of mine) {
    if (typeof row.requestId === 'string' && row.requestId.length > 0) ids.push(row.requestId);
    else withoutId += 1;
  }
  const distinct = [...new Set(ids)];
  return { complete: withoutId === 0, attempts: withoutId === 0 ? distinct.length : null,
    withoutId, requestIds: distinct };
}

/** WB-03.  Where a phase starts, read from the channel's own monotonic sequence.
 *
 *  Two mistakes this exists to prevent, both measured on 2026-09-22:
 *
 *  1. **A mark taken as `records.length` is wrong once the bound is reached.**  The buffer stops
 *     growing at 32, so `slice(mark)` is empty and a phase that really happened reads as zero
 *     attempts.  That run failed with "no snapshot attempt met the held lock" while the page was
 *     showing `BUSY` - a failure message that pointed at the product for the harness's own
 *     arithmetic.  `seq` is monotonic and never reset, so it survives eviction.
 *  2. **"Nothing was lost" is not `dropped === 0`.**  While the buffer is full every write evicts
 *     an old record and raises `dropped`, even when every record of this phase is still present.
 *     The honest test is whether the sequence *after the mark* has a gap - see `countAttemptsSince`. */
export function diagnosticMark(records: readonly { seq?: number }[]): number {
  let mark = 0;
  for (const row of records) if (typeof row.seq === 'number' && row.seq > mark) mark = row.seq;
  return mark;
}

/** WB-03.  `countAttempts` for a phase that starts at `mark`, plus whether that phase's own
 *  records survived the bound.  `gapless` is the completeness reading: sequences are unique and
 *  increasing, so `after.length === maxSeq - mark` means every sequence in the window is present
 *  and nothing belonging to this phase was evicted.  A caller that sees `gapless: false` must
 *  report the count as unusable rather than as a smaller number. */
export interface MarkerAttempts extends AttemptCount { mark: number; maxSeq: number; gapless: boolean }

export function countAttemptsSince(
  records: readonly { seq?: number; action?: string; kind?: string; requestId?: string }[],
  mark: number, action: string): MarkerAttempts {
  const after = records.filter((row) => typeof row.seq === 'number' && row.seq > mark);
  let maxSeq = mark;
  for (const row of after) if ((row.seq as number) > maxSeq) maxSeq = row.seq as number;
  return { ...countAttempts(after, action), mark, maxSeq, gapless: after.length === maxSeq - mark };
}

/** WB-03.  A phase's requests for **one case**, from records that each name their case.
 *
 *  The single-case slice above is only valid while one case is active; the moment a scenario
 *  switches, two cases' records sit in the same window and "the records since the phase started"
 *  cannot say whose request it saw.  So this one attributes by `workspaceId` as well, and treats
 *  a record that names no case as **incomplete evidence** rather than as "not this case" - the
 *  difference between "the other case" and "nobody knows" is the difference between a reading and
 *  a guess.
 *
 *  `foreign` is reported rather than filtered away: a case switch legitimately puts another case's
 *  requests in the window, so their presence must be visible without by itself making the reading
 *  unusable.  `complete` asks for what actually matters - every record of this action in the window
 *  names a case and a request id, and no sequence in the window is missing. */
export interface WorkspaceAttempts {
  action: string; workspaceId: string; mark: number; maxSeq: number;
  attempts: number; requestIds: string[];
  withoutId: number; withoutWorkspace: number; foreign: string[];
  gapless: boolean; complete: boolean;
}

export function countAttemptsByWorkspace(
  records: readonly { seq?: number; action?: string; requestId?: string; workspaceId?: string | null }[],
  phase: { mark: number; action: string; workspaceId: string }): WorkspaceAttempts {
  const window = records.filter((row) => typeof row.seq === 'number' && row.seq > phase.mark);
  let maxSeq = phase.mark;
  for (const row of window) if ((row.seq as number) > maxSeq) maxSeq = row.seq as number;
  const mine = window.filter((row) => row.action === phase.action);
  const withoutId = mine.filter((row) => !(typeof row.requestId === 'string' && row.requestId.length > 0)).length;
  const withoutWorkspace = mine.filter((row) => row.workspaceId === null || row.workspaceId === undefined).length;
  const foreign = [...new Set(mine
    .map((row) => row.workspaceId)
    .filter((id): id is string => typeof id === 'string' && id !== phase.workspaceId))];
  const requestIds = [...new Set(mine
    .filter((row) => row.workspaceId === phase.workspaceId && typeof row.requestId === 'string')
    .map((row) => row.requestId as string))];
  const gapless = window.length === maxSeq - phase.mark;
  return { action: phase.action, workspaceId: phase.workspaceId, mark: phase.mark, maxSeq,
    attempts: requestIds.length, requestIds, withoutId, withoutWorkspace, foreign, gapless,
    complete: withoutId === 0 && withoutWorkspace === 0 && gapless };
}

export const timeoutError = (ms: number, label: string): Error =>
  new Error(`acceptance stage timed out after ${ms}ms: ${label}`);

/** WB-03.  Whether this watch ever SAW the passphrase prompt's process.
 *
 *  The name is deliberate:  means the poll never saw it, which is not the
 *  same as "it never started".  The point-casts of 2026-09-22 produced exactly that gap - a
 *  driver that found the window and pressed 取消 (positive evidence the prompt existed) while
 *  this poll reported nothing, because the process lives for a fraction of a second.  So the
 *  board records the driver's report beside this, and a request that completed is the only
 *  evidence that the collector finished and the channel answered.
 *
 *  Stage 7a asks `vault.seal`, whose collector is `SecretPrompt.exe`; the driver presses
 *  取消 in its window.  When that request timed out at 240 s, the run left no reading of
 *  the three moments involved - only "timed out".  A point-cast later showed the whole
 *  cancel path answering in ~0.5 s, both from a plain process and from Electron main, so
 *  the question that remains is *this* one: did the collector start at all under the board?
 *  So the board watches for the process while the request is in flight and records it.
 *
 *  `parsePromptPids` takes the `tasklist` CSV verbatim, because the shape is the part that
 *  can be wrong: `NO TASKS` and a header-only table are both "not there", and a parser that
 *  read either as a pid would report a collector that never ran. */
export const PROMPT_IMAGE = 'SecretPrompt.exe';

export function parsePromptPids(csv: string): string[] {
  return String(csv).split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith(`"${PROMPT_IMAGE}",`))
    .map((line) => line.split(',')[1]?.replaceAll('"', '') ?? '')
    .filter((pid) => /^\d+$/u.test(pid));
}

/** Polls `read` until the prompt appears or the deadline passes.  Resolves either way:
 *  "not seen within N ms" is the reading, and throwing it away would leave the same gap
 *  the timeout left. */
export async function watchForPrompt(read: () => string, { deadlineMs = 20_000, intervalMs = 100 } = {}):
Promise<{ observed: boolean; pid: string | null; waitedMs: number }> {
  const started = Date.now();
  for (;;) {
    const pids = parsePromptPids(read());
    if (pids.length) return { observed: true, pid: pids[0], waitedMs: Date.now() - started };
    if (Date.now() - started >= deadlineMs) return { observed: false, pid: null, waitedMs: Date.now() - started };
    await new Promise((done) => setTimeout(done, intervalMs));
  }
}

export async function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(timeoutError(ms, label)), ms); }),
    ]);
  } finally {
    // Cleared on both paths: a pending timer would keep the process alive after the
    // sweep, which reads as a hung harness rather than a finished one.
    if (timer !== undefined) clearTimeout(timer);
  }
}
