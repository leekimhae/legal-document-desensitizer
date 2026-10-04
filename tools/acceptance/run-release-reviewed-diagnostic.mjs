// Diagnostic only: prepare a reviewed synthetic case once, restart, then
// observe the real missing-witness release.plan path without a publication claim.
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import electron from 'electron';
import { releasePhaseBudgetMs }
  from '../../desktop/electron/release-ipc-acceptance-budget.ts';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const artifacts = join(repo, 'artifacts', 'WB-04');
const runId = randomUUID();
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sources = ['desktop/electron/release-ipc-acceptance.ts',
  'desktop/electron/release-ipc-acceptance-budget.ts',
  'desktop/electron/release/release-controller.ts',
  'desktop/electron/release/release-plan-controller.ts',
  'desktop/electron/case/case-controller.ts',
  'out/main/release-ipc-acceptance.js', 'out/native/SidecarHost.exe'];
const hashes = async () => Object.fromEntries(await Promise.all(sources.map(async (path) => {
  const bytes = await readFile(join(repo, path));
  const normalized = path.endsWith('.exe') ? bytes
    : Buffer.from(bytes.toString('utf8').replace(/\r\n?/gu, '\n'), 'utf8');
  return [path, sha(normalized)];
})));
await mkdir(artifacts, { recursive: true });
const before = await hashes();
const temporary = resolve(await mkdtemp(join(repo, '.wb04a-release-')));

async function runPhase(phase, limitMs) {
  const env = { ...process.env, WB04A_RELEASE_ROOT: temporary,
    WB04A_RELEASE_RUN_ID: runId, WB04A_RELEASE_PHASE: phase };
  delete env.ELECTRON_RENDERER_URL;
  delete env.ELECTRON_RUN_AS_NODE;
  const child = await new Promise((done, fail) => {
    const proc = spawn(electron, [join(repo, 'tools/acceptance/release-ipc-index.js'),
      `--user-data-dir=${join(temporary, `profile-${phase}`)}`, '--disable-gpu'],
    { cwd: repo, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', timedOut = false;
    const append = (chunk) => { output += String(chunk); process.stdout.write(String(chunk)); };
    proc.stdout.on('data', append); proc.stderr.on('data', append);
    const timer = setTimeout(() => { timedOut = true; proc.kill(); }, limitMs);
    proc.once('error', (cause) => { clearTimeout(timer); fail(cause); });
    proc.once('close', (code, signal) => { clearTimeout(timer);
      done({ pid: proc.pid, code, signal, timedOut, output }); });
  });
  const outputPath = join(artifacts, `release-${phase}-child-${runId}.log`);
  await writeFile(outputPath, child.output);
  const successPath = join(artifacts, `release-${phase}-${runId}.json`);
  const failurePath = join(artifacts, `release-${phase}-failure-${runId}.json`);
  const artifactPath = existsSync(successPath) ? successPath
    : existsSync(failurePath) ? failurePath : null;
  const artifact = artifactPath ? JSON.parse(await readFile(artifactPath, 'utf8')) : null;
  return { phase, pid: child.pid, exitCode: child.code, signal: child.signal,
    timedOut: child.timedOut, outputPath, artifactPath,
    status: artifact?.status ?? 'no-artifact', stage: artifact?.stage ?? null,
    boundaryTimeline: artifact?.boundaryTimeline ?? null,
    caseCallTimeline: artifact?.caseCallTimeline ?? null,
    diagnosticTimeline: artifact?.diagnosticTimeline ?? null,
    reading: phase === 'prepare' ? artifact?.readings?.preConfirmationReadiness ?? null
      : artifact?.readings?.reviewedMissingWitness ?? null };
}

const phases = [];
let error = null, after = null, clean = false;
try {
  phases.push(await runPhase('prepare', releasePhaseBudgetMs.prepare));
  if (phases[0].exitCode !== 0 || phases[0].timedOut
    || phases[0].status !== 'observed') throw new Error('reviewed fixture preparation failed');
  phases.push(await runPhase('diagnose-reviewed', releasePhaseBudgetMs.diagnoseReviewed));
  if (phases[1].exitCode !== 0 || phases[1].timedOut
    || phases[1].status !== 'observed') throw new Error('reviewed case plan probe failed');
} catch (cause) { error = cause instanceof Error ? cause.message : String(cause); }
finally {
  after = await hashes().catch(() => null);
  await rm(temporary, { recursive: true, force: true, maxRetries: 20,
    retryDelay: 500 }).catch((cause) => { error ??= `cleanup: ${String(cause)}`; });
  clean = !existsSync(temporary);
}
if (!clean) error ??= 'temporary directory remained';
if (JSON.stringify(after) !== JSON.stringify(before)) error ??= 'source binding drift';
const report = { task: 'WB-04a', scope: 'diagnostic reviewed-case missing-witness path',
  runId, status: error ? 'failed' : 'observed', phases,
  sourceHashes: before, sourceHashesAfter: after,
  cleanup: { path: temporary, absent: clean }, error };
const reportPath = join(artifacts, `release-reviewed-diagnostic-${runId}.json`);
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ task: report.task, status: report.status,
  runId, phaseCount: phases.length, reportPath, cleanup: report.cleanup, error }));
if (error) process.exitCode = 1;
