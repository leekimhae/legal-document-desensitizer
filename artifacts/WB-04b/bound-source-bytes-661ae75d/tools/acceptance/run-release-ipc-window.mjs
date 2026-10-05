// Two real Electron processes drive Renderer -> IPC -> Main -> native SidecarHost.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import electron from 'electron';
import { finishReleaseWindow } from './release-window-cleanup.mjs';
import { createDiagnosticRuntime } from './release-checkpoint-runtime.mjs';
import { boundaryTraceOutcome, phaseOutcome, reportOutcome, requiredPhaseChecks }
  from './release-ipc-window-report.mjs';
import { releasePhaseBudgetMs }
  from '../../desktop/electron/release-ipc-acceptance-budget.ts';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const artifactRoot = join(repo, 'artifacts', 'WB-04');
const runId = randomUUID();
const startedAt = new Date().toISOString();
const diagnostic = process.argv.includes('--diagnostic-repeat');
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
await mkdir(artifactRoot, { recursive: true });

const sources = [
  'desktop/electron/release-ipc-acceptance.ts',
  'desktop/electron/release-ipc-acceptance-budget.ts',
  'desktop/electron.vite.config.ts',
  'desktop/electron/window.ts', 'desktop/electron/preload.ts',
  'desktop/electron/case/case-controller.ts',
  'desktop/electron/case/commit-store.ts', 'desktop/electron/case/commit-container.ts',
  'desktop/electron/case/idempotency-ledger.ts',
  'desktop/electron/case/region-artifact-store.ts',
  'desktop/electron/workspace/recovery-io.ts',
  'desktop/electron/case/session-registry.ts',
  'desktop/electron/case/acceptance-material.ts',
  'desktop/electron/case/acceptance-ocr.ts',
  'desktop/electron/paths/native-broker.ts',
  'desktop/electron/sidecar/host-transport.ts',
  'desktop/renderer/src/RegionPlanPanel.tsx',
  'desktop/renderer/src/ImageRegionPanel.tsx',
  'desktop/renderer/src/ReleasePanel.tsx', 'desktop/renderer/src/release.css',
  'desktop/renderer/src/publication-view.ts', 'desktop/shared/agent-instructions.ts',
  'templates/agent/AGENTS.md',
  'desktop/renderer/src/shell-model.ts',
  'desktop/electron/release/register.ts', 'desktop/electron/release/release-controller.ts',
  'desktop/electron/release/release-plan-controller.ts',
  'desktop/electron/release/release-publish-controller.ts',
  'desktop/electron/release/release-engine-session.ts',
  'desktop/electron/release/plan-job-cleanup.ts',
  'desktop/electron/paths/path-grant-service.ts',
  'desktop/shared/agent-access-contract.ts',
  'desktop/shared/release-actions-contract.ts', 'desktop/shared/release-contract.ts',
  'desktop/shared/sidecar-contract.ts',
  'contracts/ipc/release-request-v1.json', 'contracts/ipc/release-response-v1.json',
  'contracts/ipc/sidecar-message-v1.json',
  'python-core/desensitizer_core/sidecar_worker.py',
  'python-core/desensitizer_core/publish/atomic_release.py',
  'desktop/native/SidecarHost.cs', 'desktop/native/PathBroker.cs',
  'tools/acceptance/release-ipc-index.js',
  'tools/acceptance/release-ipc-window-report.mjs',
  'tools/acceptance/release-window-cleanup.mjs',
  'tools/acceptance/release-checkpoint-runtime.mjs',
  'tools/acceptance/run-release-ipc-window.mjs',
  'out/main/release-ipc-acceptance.js', 'out/preload/index.js',
  'out/renderer/index.html', 'out/native/SidecarHost.exe',
  'out/native/PathBroker.exe',
];
sources.push(...(await readdir(join(repo, 'desktop', 'electron', 'release')))
  .filter((name) => name.endsWith('.ts'))
  .map((name) => `desktop/electron/release/${name}`));
sources.push(...(await readdir(join(repo, 'python-core', 'desensitizer_core', 'publish')))
  .filter((name) => name.endsWith('.py'))
  .map((name) => `python-core/desensitizer_core/publish/${name}`));
sources.push(...(await readdir(join(repo, 'out', 'main', 'chunks')))
  .filter((name) => name.endsWith('.js')).map((name) => `out/main/chunks/${name}`));
sources.push(...(await readdir(join(repo, 'out', 'renderer', 'assets')))
  .map((name) => `out/renderer/assets/${name}`));
const sourcePaths = [...new Set(sources)].sort();
const textFile = (path) => /\.(?:ts|js|mjs|py|cs|json|html|css)$/iu.test(path);
const hashes = async () => Object.fromEntries(await Promise.all(sourcePaths.map(async (path) => {
  const bytes = await readFile(join(repo, path));
  const normalized = textFile(path)
    ? Buffer.from(bytes.toString('utf8').replace(/\r\n?/gu, '\n'), 'utf8') : bytes;
  return [path, sha(normalized)];
})));
const sourceHashes = await hashes();
const temporary = resolve(await mkdtemp(join(repo, '.wb04a-release-')));
const relativeRoot = relative(repo, temporary);
assert.ok(!isAbsolute(relativeRoot) && /^\.wb04a-release-[A-Za-z0-9]+$/u.test(relativeRoot),
  'unsafe temporary root');
const privateRuntime = diagnostic
  ? await createDiagnosticRuntime(repo, join(temporary, 'diagnostic-runtime')) : null;

async function child(phase) {
  const env = { ...process.env, WB04A_RELEASE_ROOT: temporary,
    WB04A_RELEASE_RUN_ID: runId, WB04A_RELEASE_PHASE: phase };
  if (privateRuntime) env.WB04A_DIAGNOSTIC_ROOT = privateRuntime.path;
  delete env.ELECTRON_RENDERER_URL;
  delete env.ELECTRON_RUN_AS_NODE;
  return await new Promise((done, fail) => {
    const proc = spawn(electron, [join(repo, 'tools/acceptance/release-ipc-index.js'),
      `--user-data-dir=${join(temporary, `profile-${phase}`)}`, '--disable-gpu'],
    { cwd: repo, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', timedOut = false;
    const forward = (chunk) => { output += String(chunk); process.stdout.write(String(chunk)); };
    proc.stdout.on('data', forward); proc.stderr.on('data', forward);
    const timer = setTimeout(() => { timedOut = true; proc.kill(); },
      releasePhaseBudgetMs[phase === 'repeat' ? 'restart' : phase]);
    proc.once('error', (error) => { clearTimeout(timer); fail(error); });
    proc.once('close', (code, signal) => { clearTimeout(timer);
      done({ pid: proc.pid, code, signal, timedOut, output }); });
  });
}

async function runPhase(phase) {
  const launchedAt = Date.now();
  const exit = await child(phase);
  const outputPath = join(artifactRoot, `release-${phase}-child-${runId}.log`);
  await writeFile(outputPath, exit.output);
  if (phase === 'repeat') {
    assert.equal(exit.code, 0, 'minimal second publication failed; inspect the failure artifact');
    assert.equal(exit.timedOut, false);
    const artifactPath = join(artifactRoot, `release-${phase}-${runId}.json`);
    const artifact = JSON.parse(await readFile(artifactPath, 'utf8'));
    assert.equal(artifact.status, 'observed');
    assert.equal(artifact.checks.secondPublication, true);
    return { phase, pid: exit.pid, exitCode: exit.code, artifactPath, childOutputPath: outputPath };
  }
  const parsed = phaseOutcome(exit.output, exit, phase, runId);
  assert.equal(parsed.ok, true, parsed.message);
  const path = join(artifactRoot, `release-${phase}-${runId}.json`);
  const bytes = await readFile(path);
  const artifact = JSON.parse(bytes.toString('utf8'));
  assert.equal(artifact.task, 'WB-04a');
  assert.equal(artifact.phase, phase);
  assert.equal(artifact.runId, runId);
  assert.equal(artifact.status, 'passed');
  assert.equal(artifact.readings?.pid, exit.pid);
  assert.ok(Date.parse(artifact.capturedAt) >= launchedAt, 'stale phase artifact');
  assert.deepEqual(artifact.checks, parsed.verdict.checks);
  assert.deepEqual(Object.keys(artifact.checks).sort(),
    [...requiredPhaseChecks[phase]].sort());
  const boundary = boundaryTraceOutcome(artifact.boundaryTimeline);
  assert.equal(boundary.ok, true, boundary.message);
  const shot = artifact.readings.screenshot;
  const shotPath = resolve(shot.path);
  const shotRel = relative(artifactRoot, shotPath);
  assert.ok(shotRel && !shotRel.startsWith('..') && !isAbsolute(shotRel),
    'screenshot outside artifact root');
  assert.equal(shot.sha256, sha(await readFile(shotPath)));
  assert.ok(Number.isInteger(shot.windowId) && Number.isInteger(shot.webContentsId));
  return { phase, pid: exit.pid, exitCode: exit.code, checks: artifact.checks,
    readings: artifact.readings, boundaryTimeline: artifact.boundaryTimeline,
    artifactPath: path, artifactSha256: sha(bytes),
    childOutputPath: outputPath, childOutputSha256: sha(Buffer.from(exit.output, 'utf8')) };
}

const phases = [];
let failure = null, clean = false, sourceHashesAfter = null, nativeJournalCount = null, caseLeaseCount = null;
try {
  phases.push(await runPhase('publish'));
  phases.push(await runPhase(diagnostic ? 'repeat' : 'restart'));
  sourceHashesAfter = await hashes();
  assert.deepEqual(sourceHashesAfter, sourceHashes,
    'source or built binaries changed during acceptance');
} catch (error) {
  failure = error instanceof Error ? error.stack ?? error.message : String(error);
  sourceHashesAfter = await hashes().catch(() => null);
} finally {
  try {
    const cleanup = await finishReleaseWindow(temporary, !failure && !diagnostic);
    nativeJournalCount = cleanup.nativeJournalCount;
    caseLeaseCount = cleanup.caseLeaseCount;
    clean = cleanup.absent;
  } catch (error) { failure = `${failure ?? ''}\ncleanup: ${String(error)}`; }
}
const report = { task: 'WB-04a', scope: 'release.plan and release.publish real Electron window',
  runId, startedAt, completedAt: new Date().toISOString(),
  status: !failure && diagnostic ? 'observed' : !failure && clean ? 'passed' : 'failed',
  diagnosticOnly: diagnostic, privateRuntime,
  boundary: 'Renderer -> preload -> IPC -> Main -> SidecarHost -> Python',
  coverage: { implemented: ['release.plan', 'release.publish', 'release.status',
    'release.rollback', 'access.grant', 'access.read', 'access.revoke'],
    excluded: ['checkpoint interruption', 'out-of-band source tamper'] },
  phases, sourceHashes, sourceHashesAfter, cleanup: { path: temporary, absent: clean,
    preserved: !clean && existsSync(temporary), nativeJournalCount, caseLeaseCount },
  failure };
if (report.status === 'passed') {
  const assessed = reportOutcome(report);
  if (!assessed.ok) {
    report.status = 'failed';
    report.failure = `report validation: ${assessed.message}`;
  }
}
const reportPath = join(artifactRoot, `release-${diagnostic ? 'repeat-diagnostic' : 'ipc-window'}-${runId}.json`);
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ task: report.task, runId, status: report.status,
  phaseCount: phases.length, cleanup: report.cleanup, reportPath, failure }));
if (failure || (!diagnostic && report.status !== 'passed')) process.exitCode = 1;
