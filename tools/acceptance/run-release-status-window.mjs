// WB-04a release.status through real Renderer -> preload -> Main -> SidecarHost.
// The T07.4 engine harness only prepares synthetic disk state between stopped
// Electron processes; it is not the acceptance path for any status response.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import electron from 'electron';
import { phaseOutcome, reportOutcome, requiredPhaseChecks } from './release-status-window-report.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const artifactRoot = join(repo, 'artifacts', 'WB-04');
const runId = randomUUID();
const startedAt = new Date().toISOString();
const currentId = '5b1f0a34-7c62-4d51-9e83-1a2b3c4d5e6f';
const candidateId = '6c2e1b45-8d73-4e62-af94-2b3c4d5e6f70';
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
await mkdir(artifactRoot, { recursive: true });

const sourcePaths = ['desktop/electron/release-status-acceptance.ts',
  'desktop/electron.vite.config.ts', 'desktop/electron/window.ts', 'desktop/electron/preload.ts',
  'desktop/electron/release/register.ts', 'desktop/electron/release/release-controller.ts',
  'desktop/electron/release/release-engine-session.ts',
  'desktop/electron/paths/path-grant-service.ts', 'desktop/shared/release-actions-contract.ts',
  'desktop/shared/release-contract.ts', 'desktop/shared/sidecar-contract.ts',
  'contracts/ipc/release-request-v1.json', 'contracts/ipc/release-response-v1.json',
  'contracts/ipc/sidecar-message-v1.json',
  'python-core/desensitizer_core/sidecar_worker.py',
  'python-core/desensitizer_core/publish/atomic_release.py',
  'desktop/native/SidecarHost.cs', 'tools/review/atomic_release_harness.py',
  'tests/product/fixtures/atomic-release-cases.json',
  'tools/acceptance/release-status-index.js',
  'tools/acceptance/release-status-window-report.mjs',
  'tools/acceptance/run-release-status-window.mjs',
  'out/main/release-status-acceptance.js', 'out/preload/index.js', 'out/renderer/index.html',
  'out/native/SidecarHost.exe', 'out/native/PathBroker.exe'];
sourcePaths.push(...(await readdir(join(repo, 'python-core', 'desensitizer_core', 'publish')))
  .filter((name) => name.endsWith('.py'))
  .map((name) => `python-core/desensitizer_core/publish/${name}`));
sourcePaths.push(...(await readdir(join(repo, 'out', 'main', 'chunks')))
  .filter((name) => name.endsWith('.js'))
  .map((name) => `out/main/chunks/${name}`));
sourcePaths.push(...(await readdir(join(repo, 'out', 'renderer', 'assets')))
  .map((name) => `out/renderer/assets/${name}`));
const hashes = async () => Object.fromEntries(await Promise.all(sourcePaths.map(async (path) =>
  [path, sha(await readFile(join(repo, path)))])));
const sourceHashes = await hashes();
const temporary = resolve(await mkdtemp(join(repo, '.wb04a-release-status-')));
const relativeRoot = relative(repo, temporary);
assert.ok(!isAbsolute(relativeRoot) && /^\.wb04a-release-status-[A-Za-z0-9]+$/u.test(relativeRoot),
  'unsafe temporary root');

async function child(executable, args, env, expectedCode, ms) {
  return await new Promise((done, fail) => {
    const proc = spawn(executable, args, { cwd: repo, env, windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', timedOut = false;
    const forward = (chunk) => { output += String(chunk); process.stdout.write(String(chunk)); };
    proc.stdout.on('data', forward); proc.stderr.on('data', forward);
    const timer = setTimeout(() => { timedOut = true; proc.kill(); }, ms);
    proc.once('error', (error) => { clearTimeout(timer); fail(error); });
    proc.once('close', (code, signal) => {
      clearTimeout(timer);
      done({ pid: proc.pid, code, signal, timedOut, output, expectedCode });
    });
  });
}

async function runPhase(phase) {
  const launchedAt = Date.now();
  const env = { ...process.env, WB04A_STATUS_ROOT: temporary,
    WB04A_STATUS_RUN_ID: runId, WB04A_STATUS_PHASE: phase };
  delete env.ELECTRON_RENDERER_URL;
  delete env.ELECTRON_RUN_AS_NODE;
  const exit = await child(electron, [join(repo, 'tools/acceptance/release-status-index.js'),
    `--user-data-dir=${join(temporary, `profile-${phase}`)}`, '--disable-gpu'],
  env, 0, 480_000);
  const parsed = phaseOutcome(exit.output, exit, phase, runId);
  assert.equal(parsed.ok, true, parsed.message);
  const artifactPath = join(artifactRoot, `release-status-${phase}-${runId}.json`);
  const artifact = JSON.parse(await readFile(artifactPath, 'utf8'));
  assert.equal(artifact.task, 'WB-04a');
  assert.equal(artifact.phase, phase);
  assert.equal(artifact.runId, runId);
  assert.equal(artifact.status, 'passed');
  assert.equal(artifact.readings?.pid, exit.pid);
  assert.ok(Date.parse(artifact.capturedAt) >= launchedAt, 'stale phase artifact');
  assert.deepEqual(artifact.checks, parsed.verdict.checks);
  assert.deepEqual(Object.keys(artifact.checks).sort(), [...requiredPhaseChecks[phase]].sort());
  if (phase === 'status') {
    const shot = artifact.readings.screenshot;
    const shotPath = resolve(shot.path);
    assert.ok(!relative(artifactRoot, shotPath).startsWith('..'), 'screenshot outside artifact root');
    assert.equal(shot.sha256, sha(await readFile(shotPath)));
    assert.ok(Number.isInteger(shot.windowId) && Number.isInteger(shot.webContentsId));
  }
  return { phase, pid: exit.pid, exitCode: exit.code, checks: artifact.checks,
    artifactPath, artifactSha256: sha(await readFile(artifactPath)), readings: artifact.readings };
}

async function prepareVersions(publishRoot) {
  const python = join(repo, '.runtime', 'python', 'python.exe');
  const harness = join(repo, 'tools', 'review', 'atomic_release_harness.py');
  const fixtureWork = join(temporary, 'fixture-work');
  await mkdir(fixtureWork, { recursive: true });
  const common = ['--root', publishRoot, '--work', fixtureWork];
  const first = await child(python, ['-B', harness, 'publish', ...common,
    '--release', currentId], { ...process.env, PYTHONIOENCODING: 'utf-8' }, 0, 180_000);
  assert.equal(first.timedOut, false);
  assert.equal(first.signal, null);
  assert.equal(first.code, 0, `fixture current publish failed: ${first.output.slice(-1500)}`);
  const second = await child(python, ['-B', harness, 'crash', ...common,
    '--release', candidateId], { ...process.env, PYTHONIOENCODING: 'utf-8',
      T074_CHECKPOINT: 'version-committed' },
  70, 180_000);
  assert.equal(second.timedOut, false);
  assert.equal(second.signal, null);
  assert.equal(second.code, 70, `fixture candidate checkpoint failed: ${second.output.slice(-1500)}`);
  return { firstExitCode: first.code, crashExitCode: second.code,
    checkpoint: 'version-committed', currentId, candidateId };
}

async function corruptLedger(publishRoot) {
  const parent = dirname(publishRoot);
  const ledgers = (await readdir(parent)).filter((name) =>
    /^\.CaseRedactor\.release-ledger-[a-f0-9]{64}\.json$/u.test(name));
  assert.equal(ledgers.length, 1, 'expected exactly one root-bound ledger');
  const path = join(parent, ledgers[0]);
  const priorSha256 = sha(await readFile(path));
  await writeFile(path, Buffer.from('{"not":"a release ledger"}\n', 'utf8'));
  return { ledgerName: ledgers[0], priorSha256, corruptSha256: sha(await readFile(path)) };
}

const phases = [];
let fixture = null, tamper = null, failure = null, clean = false, sourceHashesAfter = null;
try {
  phases.push(await runPhase('setup'));
  const saved = JSON.parse(await readFile(join(temporary, 'saved.json'), 'utf8'));
  assert.ok(saved.publishRoot.startsWith(temporary), 'fixture root outside temporary case');
  fixture = await prepareVersions(saved.publishRoot);
  phases.push(await runPhase('status'));
  phases.push(await runPhase('restart'));
  assert.equal(phases[1].readings.status.current.releaseId, currentId);
  assert.deepEqual(phases[1].readings.status.unclaimed, [candidateId]);
  assert.deepEqual(phases[2].readings.status, phases[1].readings.status,
    'restart returned a different publication state');
  tamper = await corruptLedger(saved.publishRoot);
  phases.push(await runPhase('fault'));
  sourceHashesAfter = await hashes();
  assert.deepEqual(sourceHashesAfter, sourceHashes, 'source or built binaries changed during acceptance');
} catch (error) {
  failure = error instanceof Error ? error.stack ?? error.message : String(error);
  sourceHashesAfter = await hashes().catch(() => null);
} finally {
  try {
    await rm(temporary, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
    clean = !existsSync(temporary);
  } catch (error) { failure = `${failure ?? ''}\ncleanup: ${String(error)}`; }
}
const report = { task: 'WB-04a', scope: 'release.status real Electron window', runId,
  startedAt, completedAt: new Date().toISOString(), status: !failure && clean ? 'passed' : 'failed',
  boundary: 'Status: Renderer -> preload -> IPC -> Main -> SidecarHost -> Python; '
    + 'fixture setup: stopped-process T07.4 engine; cleanup failure: controlled Main injection',
  phases, fixture, tamper, sourceHashes, sourceHashesAfter,
  cleanup: { path: temporary, absent: clean }, failure };
if (report.status === 'passed') assert.equal(reportOutcome(report).ok, true);
const reportPath = join(artifactRoot, `release-status-window-${runId}.json`);
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ task: report.task, runId, status: report.status,
  phaseCount: phases.length, cleanup: report.cleanup, reportPath, failure }));
if (report.status !== 'passed') process.exitCode = 1;
