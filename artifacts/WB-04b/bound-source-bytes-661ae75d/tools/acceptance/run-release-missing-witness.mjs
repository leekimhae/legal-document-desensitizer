// Short diagnostic probe for the missing-preview-witness release.plan boundary.
// An observed response is not a publication acceptance verdict.
import assert from 'node:assert/strict';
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
  'desktop/electron/release/release-plan-controller.ts',
  'desktop/electron/case/case-controller.ts',
  'out/main/release-ipc-acceptance.js'];
const hashes = async () => Object.fromEntries(await Promise.all(sources.map(async (path) =>
  [path, sha(Buffer.from((await readFile(join(repo, path))).toString('utf8')
    .replace(/\r\n?/gu, '\n'), 'utf8'))])));
await mkdir(artifacts, { recursive: true });
const before = await hashes();
const temporary = resolve(await mkdtemp(join(repo, '.wb04a-release-')));
let child, error = null, clean = false, after = null, observation = null;
try {
  const env = { ...process.env, WB04A_RELEASE_ROOT: temporary,
    WB04A_RELEASE_RUN_ID: runId, WB04A_RELEASE_PHASE: 'missing-witness' };
  delete env.ELECTRON_RENDERER_URL;
  delete env.ELECTRON_RUN_AS_NODE;
  child = await new Promise((done, fail) => {
    const proc = spawn(electron, [join(repo, 'tools/acceptance/release-ipc-index.js'),
      `--user-data-dir=${join(temporary, 'profile')}`, '--disable-gpu'],
    { cwd: repo, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', timedOut = false;
    const append = (chunk) => { output += String(chunk); process.stdout.write(String(chunk)); };
    proc.stdout.on('data', append); proc.stderr.on('data', append);
    const timer = setTimeout(() => { timedOut = true; proc.kill(); },
      releasePhaseBudgetMs.missingWitness);
    proc.once('error', (cause) => { clearTimeout(timer); fail(cause); });
    proc.once('close', (code, signal) => { clearTimeout(timer);
      done({ pid: proc.pid, code, signal, timedOut, output }); });
  });
  await writeFile(join(artifacts, `release-missing-witness-child-${runId}.log`), child.output);
  if (child.code !== 0 || child.signal || child.timedOut)
    throw new Error(`probe process exit=${child.code} signal=${child.signal} timeout=${child.timedOut}`);
  const path = join(artifacts, `release-missing-witness-${runId}.json`);
  observation = JSON.parse(await readFile(path, 'utf8'));
  assert.equal(observation.phase, 'missing-witness');
  assert.equal(observation.status, 'observed');
  assert.equal(observation.runId, runId);
  assert.equal(observation.readings?.pid, child.pid);
} catch (cause) {
  error = cause instanceof Error ? cause.message : String(cause);
  const failurePath = join(artifacts, `release-missing-witness-failure-${runId}.json`);
  if (existsSync(failurePath))
    observation = JSON.parse(await readFile(failurePath, 'utf8'));
}
finally {
  after = await hashes().catch(() => null);
  await rm(temporary, { recursive: true, force: true, maxRetries: 20,
    retryDelay: 500 }).catch((cause) => { error ??= `cleanup: ${String(cause)}`; });
  clean = !existsSync(temporary);
}
if (!clean) error ??= 'temporary directory remained';
if (JSON.stringify(after) !== JSON.stringify(before)) error ??= 'source binding drift';
const report = { task: 'WB-04a', scope: 'diagnostic missing-witness probe only',
  runId, status: error ? 'failed' : 'observed',
  exitCode: child?.code ?? null, timedOut: child?.timedOut ?? null,
  sourceHashes: before, sourceHashesAfter: after,
  boundaryTimeline: observation?.boundaryTimeline ?? null,
  diagnosticTimeline: observation?.diagnosticTimeline ?? null,
  reading: observation?.readings?.missingWitness ?? null,
  cleanup: { path: temporary, absent: clean }, error };
const reportPath = join(artifacts, `release-missing-witness-report-${runId}.json`);
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ task: report.task, status: report.status, runId,
  reportPath, exitCode: report.exitCode, cleanup: report.cleanup, error }));
if (error) process.exitCode = 1;
