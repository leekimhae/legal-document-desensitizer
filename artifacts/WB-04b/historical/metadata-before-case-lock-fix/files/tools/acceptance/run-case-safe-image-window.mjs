// WB-03 safe PNG and readiness journey in two independent Electron processes.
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
const sources = ['desktop/electron/case-ipc-acceptance.ts',
  'desktop/electron/case/case-controller.ts', 'desktop/electron/case/region-artifact-store.ts',
  'desktop/electron/case/review-readiness.ts', 'desktop/electron/case/region-input-stage.ts',
  'desktop/renderer/src/RegionPlanPanel.tsx', 'desktop/renderer/src/ImageRegionPanel.tsx',
  'desktop/shared/review-readiness-contract.ts', 'desktop/shared/region-render-contract.ts',
  'desktop/shared/final-region-contract.ts', 'desktop/shared/case-contract.ts',
  'tools/acceptance/run-case-safe-image-window.mjs', 'out/main/case-ipc-acceptance.js',
  'out/preload/index.js', 'out/renderer/index.html'];
sources.push(...(await readdir(join(root, 'out/renderer/assets')))
  .map((name) => `out/renderer/assets/${name}`));
const hashes = Object.fromEntries(await Promise.all(sources.map(async (path) =>
  [path, sha(await readFile(join(root, path)))])));
const required = {
  'safe-image': ['lawyerDecisionsSettled', 'finalPlanShown', 'renderBusyState',
    'safePageShown', 'readinessShown', 'tamperRefused', 'caseSwitchClearsSafePage'],
  'safe-image-restart': ['safePageReadAfterRestart'],
};

async function runPhase(phase) {
  const startedAt = Date.now();
  const env = { ...process.env, WB03_ACCEPT_ROOT: temporary,
    WB03_ACCEPT_RUN_ID: runId, WB03_ACCEPT_PHASE: phase };
  delete env.ELECTRON_RENDERER_URL;
  delete env.ELECTRON_RUN_AS_NODE;
  const exit = await new Promise((done, fail) => {
    const child = spawn(electron, [join(root, 'tools/acceptance/case-ipc-index.js'),
      `--user-data-dir=${join(temporary, `profile-${phase}`)}`, '--disable-gpu'],
    { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let timedOut = false;
    const forward = (chunk) => { output += String(chunk); process.stdout.write(String(chunk)); };
    child.stdout.on('data', forward); child.stderr.on('data', forward);
    const timer = setTimeout(() => { timedOut = true; child.kill(); },
      phase === 'safe-image' ? 1_500_000 : 600_000);
    child.once('error', (error) => { clearTimeout(timer); fail(error); });
    child.once('close', (code, signal) => { clearTimeout(timer); done({
      pid: child.pid, code, signal, timedOut, output,
    }); });
  });
  assert.equal(exit.timedOut, false, `${phase} timed out`);
  assert.equal(exit.signal, null, `${phase} was signalled`);
  assert.equal(exit.code, 0, `${phase} exit: ${exit.output.slice(-4000)}`);
  const path = join(artifacts, `case-ipc-${phase}-${runId}.json`);
  const result = JSON.parse(await readFile(path, 'utf8'));
  assert.equal(result.runId, runId);
  assert.equal(result.phase, phase);
  assert.equal(result.status, 'passed');
  assert.ok(Date.parse(result.capturedAt) >= startedAt);
  assert.deepEqual(Object.keys(result.checks).sort(), required[phase].sort());
  assert.ok(Object.values(result.checks).every(Boolean));
  const screenshots = Object.values(result.readings).filter((entry) => entry?.screenshot)
    .map((entry) => entry.screenshot);
  assert.ok(screenshots.length >= (phase === 'safe-image' ? 3 : 1));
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
  phases.push(await runPhase('safe-image'));
  phases.push(await runPhase('safe-image-restart'));
  assert.notEqual(phases[0].pid, phases[1].pid);
  assert.equal(phases[0].readings.safePage.sha256, phases[1].readings.safeRestart.sha256);
  const after = Object.fromEntries(await Promise.all(sources.map(async (path) =>
    [path, sha(await readFile(join(root, path)))])));
  assert.deepEqual(after, hashes, 'source or built window changed during acceptance');
} catch (cause) { failure = cause instanceof Error ? cause.stack ?? cause.message : String(cause); }
finally {
  try { await rm(temporary, { recursive: true, force: true,
    maxRetries: 20, retryDelay: 500 }); clean = !existsSync(temporary); }
  catch (cause) { failure = `${failure ?? ''}\ncleanup: ${String(cause)}`; }
}
const report = { task: 'WB-03', scope: 'safe PNG and readiness real-window journey', runId,
  status: !failure && clean ? 'passed' : 'failed',
  phases, sourceHashes: hashes, cleanup: { path: temporary, absent: clean }, failure };
const reportPath = join(artifacts, `case-safe-image-window-${runId}.json`);
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ status: report.status, reportPath, cleanup: report.cleanup, failure }));
if (report.status !== 'passed') process.exitCode = 1;
