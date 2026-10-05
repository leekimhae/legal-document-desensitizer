// WB-03: three independent Electron processes, one temporary case root, strict per-run evidence.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import electron from 'electron';
import { phaseOutcome, requiredPhaseChecks } from './case-ipc-window-report.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const artifacts = join(root, 'artifacts', 'WB-03');
const runId = randomUUID();
const start = new Date();
await mkdir(artifacts, { recursive: true });
const temporary = resolve(await mkdtemp(join(root, '.wb03-case-ipc-')));
const relativeRoot = relative(root, temporary);
assert.ok(!isAbsolute(relativeRoot) && /^\.wb03-case-ipc-[a-zA-Z0-9]+$/u.test(relativeRoot),
  'unsafe temporary root');

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sources = ['desktop/electron/case-ipc-acceptance.ts',
  'desktop/electron/case/acceptance-ocr.ts', 'desktop/renderer/src/ManualWorkbenchPanel.tsx',
  'desktop/renderer/src/RegionPlanPanel.tsx', 'desktop/electron/case/case-controller.ts',
  'out/main/case-ipc-acceptance.js', 'out/preload/index.js', 'out/renderer/index.html'];
const sourceHashes = Object.fromEntries(await Promise.all(sources.map(async (path) =>
  [path, sha(await readFile(join(root, path)))])));

async function runPhase(phase) {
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
    child.stdout.on('data', forward);
    child.stderr.on('data', forward);
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, phase === 'write' ? 900_000 : 600_000);
    child.once('error', (error) => { clearTimeout(timer); fail(error); });
    child.once('close', (code, signal) => { clearTimeout(timer); done({ code, signal, timedOut, output, pid: child.pid }); });
  });
  const parsed = phaseOutcome(exit.output, exit, phase, runId);
  if (!parsed.ok) throw Error(parsed.message);
  const artifactPath = join(artifacts, `case-ipc-${phase}-${runId}.json`);
  const artifact = JSON.parse(await readFile(artifactPath, 'utf8'));
  assert.equal(artifact.task, 'WB-03');
  assert.equal(artifact.phase, phase);
  assert.equal(artifact.runId, runId);
  assert.equal(artifact.status, 'passed');
  assert.equal(artifact.readings?.pid, exit.pid);
  assert.ok(Date.parse(artifact.capturedAt) >= startedAt, 'stale phase artifact');
  assert.deepEqual(artifact.checks, parsed.verdict.checks);
  assert.deepEqual(Object.keys(artifact.checks).sort(), [...requiredPhaseChecks[phase]].sort());
  const screenshots = [];
  for (const reading of Object.values(artifact.readings ?? {})) {
    if (!reading || typeof reading !== 'object' || !reading.screenshot) continue;
    const shot = reading.screenshot;
    const shotPath = resolve(String(shot.path));
    assert.equal(relative(artifacts, shotPath).startsWith('..'), false, 'screenshot outside artifact root');
    assert.equal(shot.sha256, sha(await readFile(shotPath)), 'screenshot hash mismatch');
    assert.ok(Number.isInteger(shot.windowId) && Number.isInteger(shot.webContentsId));
    screenshots.push({ path: shotPath, sha256: shot.sha256, windowId: shot.windowId,
      webContentsId: shot.webContentsId });
  }
  assert.ok(screenshots.length >= (phase === 'write' ? 3 : phase === 'restart' ? 2 : 1),
    'missing window screenshots');
  return { phase, pid: exit.pid, startedAt: new Date(startedAt).toISOString(),
    artifactPath, artifactSha256: sha(await readFile(artifactPath)), screenshots,
    checks: artifact.checks, readings: artifact.readings };
}

let phases = [];
let failure = null;
let clean = false;
try {
  phases.push(await runPhase('write'));
  phases.push(await runPhase('restart'));
  phases.push(await runPhase('verify-revoked'));
  assert.equal(new Set(phases.map((entry) => entry.pid)).size, 3, 'phases did not use distinct processes');
  assert.equal(phases[0].readings.caseA?.workspaceId, phases[1].readings.restored?.workspaceId,
    'restart read a different case');
  assert.equal(phases[0].readings.manual?.ruleId, phases[1].readings.restored?.ruleId,
    'restart read a different rule');
  assert.equal(phases[0].readings.caseA?.workspaceId, phases[2].readings.revoked?.workspaceId,
    'third process read a different case');
  assert.equal(phases[0].readings.manual?.ruleId, phases[2].readings.revoked?.ruleId,
    'third process read a different rule');
} catch (error) {
  failure = error instanceof Error ? error.stack ?? error.message : String(error);
} finally {
  try { await rm(temporary, { recursive: true, force: true }); clean = !existsSync(temporary); }
  catch (error) { failure = `${failure ?? ''}\ncleanup: ${error instanceof Error ? error.message : String(error)}`; }
}
const report = { task: 'WB-03', scope: 'dedicated real Electron window acceptance', runId,
  startedAt: start.toISOString(), completedAt: new Date().toISOString(),
  status: !failure && clean ? 'passed' : 'failed',
  boundary: 'Renderer -> preload -> IPC -> Main -> SidecarHost -> Python; folder picker substituted',
  phases, sourceHashes, cleanup: { path: temporary, absent: clean }, failure };
const reportPath = join(artifacts, `case-ipc-window-${runId}.json`);
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ task: report.task, runId, status: report.status,
  phaseCount: phases.length, cleanup: report.cleanup, reportPath, failure }));
if (report.status !== 'passed') process.exitCode = 1;
