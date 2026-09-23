// WB-02.  Runs the case-channel window acceptance in its own Electron process.
//
// The harness drives five real engine jobs (two scans, a resolve and a seal, plus the
// one it cancels), one real native dialog, and - since WB-03 - the review step, so it
// needs minutes rather than seconds and a profile of its own.  `--user-data-dir` is a
// throwaway: without it the run would write into the developer's real profile, and the
// second run would find the first one's engine roots.
//
// The child's output is forwarded as it arrives and kept.  Two readings come out of
// that: a run in progress can be watched instead of guessed at, and a run that dies
// reports the stage it reached, how it ended, and its own last lines.  See
// `case-window-report.mjs` for why "produced no verdict" alone was not enough.  The
// verdict line is still required before the exit code is believed: a process that dies
// before printing anything exits non-zero too, and the two readings are the same shape.
//
// The temporary directory is created under `.gitignore`d paths and removed in a
// `finally`.  Its name is checked against the pattern the other runners use, so a
// bug that pointed this at the repository root would be refused rather than
// having `rm -rf` pointed at the source tree.
//
// Two modes, two verdicts, two artifacts.  `WB02_REVIEW_STEP_ONLY=1` runs one scenario and the board
// writes `status: "partial"` there **by design**, so its verdict line can never be the full mode's -
// and run11, which finished 15e and printed that line, was reported as "no verdict" until
// `fixedPointVerdict` existed.  That recognition is narrow on purpose (see `case-window-report.mjs`),
// and it is never a pass: the summary says which scope it is, reads the artifact that run wrote rather
// than the other mode's, and refuses an artifact that predates the run.

import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import electron from 'electron';
import { caseWindowOutcome, caseWindowSummary, fixedPointRequiredChecks } from './case-window-report.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
/** The mode this runner started the child in.  The child sees the same environment, and the verdict
 *  line has to name the same mode, so the two readings have to agree before anything is accepted. */
const fixedPoint = process.env.WB02_REVIEW_STEP_ONLY === '1';
/** What this launch's own switches owe (`WB02_REVIEW_SWITCH` and friends).  Read from the environment
 *  the child was started with - never from what the verdict and the artifact happen to agree on, since
 *  two records that both drop the same check agree perfectly. */
const requiredChecks = fixedPoint ? fixedPointRequiredChecks() : [];
const startedAt = Date.now();
const temporary = await mkdtemp(join(root, '.wb02-case-window-'));
const childPath = relative(root, resolve(temporary));
if (isAbsolute(childPath) || !/^\.wb02-case-window-[a-zA-Z0-9]+$/.test(childPath)) throw Error('Unsafe temporary path');

let verdict = null;
try {
  const env = { ...process.env };
  delete env.ELECTRON_RENDERER_URL;
  delete env.ELECTRON_RUN_AS_NODE;
  await new Promise((done, fail) => {
    const child = spawn(electron, [join(root, 'tools/acceptance/case-index.js'),
      `--user-data-dir=${join(temporary, 'profile')}`,
      // Required by the existing entry. A GPU FATAL alone does not establish the
      // launcher's restrictions or justify disabling Electron's own sandbox.
      '--disable-gpu'],
    { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let timedOut = false;
    // Forwarded, not merely accumulated: a stage line that appears only once the child
    // is already dead is worth the same as no line at all.
    const forward = (data) => { const text = String(data); output += text; process.stdout.write(text); };
    child.stdout.on('data', forward);
    child.stderr.on('data', forward);
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, 600_000);
    child.once('error', (error) => { clearTimeout(timer); fail(error); });
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      // The harness's own verdict line is required before the exit code is believed, and
      // the exit code is not used as a substitute for it - but it is no longer used as a
      // way of forgetting what the child said.  The stage, the way it ended and its last
      // lines all travel with the failure.  Which line counts as the verdict depends on the
      // mode that was started: `fixedPoint` is passed in rather than sniffed from the output.
      const outcome = caseWindowOutcome(output, { code, signal, timedOut }, { fixedPoint, requiredChecks });
      if (!outcome.ok) return fail(Error(outcome.message));
      verdict = outcome.verdict ?? null;
      done();
    });
  });
  // The artifact this run wrote - not the other mode's, which would report an older run's checks under
  // this run's name.  `caseWindowSummary` refuses an artifact that predates the run or names another
  // board, one that does not report exactly the checks this launch required, and a verdict that is not
  // the same run's (`runId` compared strictly); the scope it prints is the fixed-point scenario, never
  // WB-02 or WB-03 acceptance.
  const artifactName = fixedPoint ? 'case-window-review-step.json' : 'case-window.json';
  const summary = caseWindowSummary(JSON.parse(await readFile(join(root, 'artifacts/WB-02', artifactName), 'utf8')),
    { fixedPoint, startedAt, verdict, requiredChecks });
  if (!summary.ok) throw Error(summary.message);
  console.log(JSON.stringify(summary.report));
} finally {
  // The profile holds several hundred files, so the host's bulk-delete guard can
  // refuse this removal.  That is a fact about housekeeping, not about the
  // acceptance: the child's verdict line and the artifact were already taken
  // above, and the path is pinned by the pattern check, so the worst outcome is a
  // `.gitignore`d directory left behind.  Throwing here would turn a run whose
  // checks all passed into a failure - the guard does exactly that to
  // `run-workspace-window.mjs`, which is why its `.t02.1-smoke-*` directories
  // accumulate.
  try { await rm(temporary, { recursive: true, force: true }); }
  catch (error) {
    console.warn(`clean-up left ${childPath}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
