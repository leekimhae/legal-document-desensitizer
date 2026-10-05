// WB-03 lawyer-facing journey in two independent Electron processes.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import electron from 'electron';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const artifacts = join(root, 'artifacts', 'WB-03');
await mkdir(artifacts, { recursive: true });
const temporary = resolve(await mkdtemp(join(root, '.wb03-case-ipc-')));
const relativeRoot = relative(root, temporary);
assert.ok(!isAbsolute(relativeRoot) && /^\.wb03-case-ipc-[a-zA-Z0-9]+$/u.test(relativeRoot),
  'unsafe temporary root');
const runId = randomUUID();
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sourcePaths = ['desktop/electron/case-ipc-acceptance.ts',
  'desktop/electron/case/acceptance-material.ts', 'desktop/electron/case/case-controller.ts',
  'desktop/renderer/src/CaseRecognitionPanel.tsx', 'desktop/renderer/src/CaseReviewActionsPanel.tsx',
  'desktop/renderer/src/ReviewPanel.tsx', 'desktop/renderer/src/ImportPanel.tsx',
  'desktop/renderer/src/RecognitionPanel.tsx', 'desktop/renderer/src/review-grouping.ts',
  'desktop/renderer/src/case-read-retry.ts', 'desktop/renderer/src/styles.css',
  'desktop/shared/case-contract.ts', 'desktop/shared/case-digest.ts',
  'tools/acceptance/run-case-review-ui-window.mjs', 'out/main/case-ipc-acceptance.js',
  'out/preload/index.js', 'out/renderer/index.html'];
sourcePaths.push(...(await readdir(join(root, 'out/renderer/assets')))
  .map((name) => `out/renderer/assets/${name}`));
const sourceHashes = Object.fromEntries(await Promise.all(sourcePaths.map(async (path) =>
  [path, sha(await readFile(join(root, path)))])));
const required = {
  'review-ui': ['categoryChoiceThroughWindow', 'suggestionsShownThroughWindow',
    'conflictDecidedThroughWindow', 'singleDecisionThroughWindow', 'batchAppliedThroughWindow',
    'keepDecisionThroughWindow', 'editDecisionThroughWindow', 'revokeDecisionThroughWindow',
    'caseSwitchClearsReviewUi'],
  'review-ui-restart': ['decisionsReadAfterRestart'],
};

async function phaseRun(phase) {
  const startedAt = Date.now();
  const env = { ...process.env, WB03_ACCEPT_ROOT: temporary, WB03_ACCEPT_RUN_ID: runId,
    WB03_ACCEPT_PHASE: phase };
  delete env.ELECTRON_RENDERER_URL;
  delete env.ELECTRON_RUN_AS_NODE;
  const exit = await new Promise((done, fail) => {
    const child = spawn(electron, [join(root, 'tools/acceptance/case-ipc-index.js'),
      `--user-data-dir=${join(temporary, `profile-${phase}`)}`, '--disable-gpu'],
    { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let timedOut = false;
    const forward = (chunk) => { const line = String(chunk); output += line; process.stdout.write(line); };
    child.stdout.on('data', forward); child.stderr.on('data', forward);
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, phase === 'review-ui' ? 1_200_000 : 300_000);
    child.once('error', (error) => { clearTimeout(timer); fail(error); });
    child.once('close', (code, signal) => { clearTimeout(timer); done({ pid: child.pid,
      code, signal, timedOut, output }); });
  });
  assert.equal(exit.timedOut, false, `${phase} timed out`);
  assert.equal(exit.signal, null, `${phase} was signalled`);
  assert.equal(exit.code, 0, `${phase} exit: ${exit.output.slice(-3000)}`);
  const path = join(artifacts, `case-ipc-${phase}-${runId}.json`);
  const result = JSON.parse(await readFile(path, 'utf8'));
  assert.equal(result.runId, runId);
  assert.equal(result.phase, phase);
  assert.equal(result.status, 'passed');
  assert.ok(Date.parse(result.capturedAt) >= startedAt);
  assert.deepEqual(Object.keys(result.checks).sort(), required[phase].sort());
  assert.ok(Object.values(result.checks).every(Boolean));
  const screenshots = Object.values(result.readings).filter((item) => item?.screenshot)
    .map((item) => item.screenshot);
  assert.ok(screenshots.length >= 1);
  for (const shot of screenshots) {
    const target = resolve(shot.path);
    assert.equal(relative(artifacts, target).startsWith('..'), false);
    assert.equal(shot.sha256, sha(await readFile(target)));
    assert.ok(Number.isInteger(shot.windowId) && Number.isInteger(shot.webContentsId));
  }
  return { phase, pid: exit.pid, path, sha256: sha(await readFile(path)),
    checks: result.checks, readings: result.readings };
}

const phases = [];
let failure = null;
let clean = false;
try {
  phases.push(await phaseRun('review-ui'));
  phases.push(await phaseRun('review-ui-restart'));
  assert.notEqual(phases[0].pid, phases[1].pid, 'restart reused the same process');
  assert.equal(phases[0].readings.reviewUi.workspaceId, phases[1].readings.reviewUiRestored.workspaceId);
  const afterHashes = Object.fromEntries(await Promise.all(sourcePaths.map(async (path) =>
    [path, sha(await readFile(join(root, path)))])));
  assert.deepEqual(afterHashes, sourceHashes, 'source or built window changed during acceptance');
} catch (cause) { failure = cause instanceof Error ? cause.stack ?? cause.message : String(cause); }
finally {
  try { await rm(temporary, { recursive: true, force: true }); clean = !existsSync(temporary); }
  catch (cause) { failure = `${failure ?? ''}\ncleanup: ${String(cause)}`; }
}
const report = { task: 'WB-03', scope: 'lawyer-facing recognition and decision window journey',
  runId, status: !failure && clean ? 'passed' : 'failed', phases, sourceHashes,
  cleanup: { path: temporary, absent: clean }, failure };
const reportPath = join(artifacts, `case-review-ui-window-${runId}.json`);
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ status: report.status, reportPath, cleanup: report.cleanup, failure }));
if (report.status !== 'passed') process.exitCode = 1;
