// Seven independent changes against a real sealed, unclaimed publication.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import electron from 'electron';
import { releasePhaseBudgetMs, releaseWindowBudgetMs, caseWindowBudgetMs }
  from '../../desktop/electron/release-ipc-acceptance-budget.ts';
import { adoptionMatrixOutcome } from './release-adoption-matrix-report.mjs';
import { finishReleaseMatrix } from './release-matrix-cleanup.mjs';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite'))('esbuild');
const repo = resolve('.'), runId = randomUUID(), startedAt = new Date().toISOString();
const artifacts = join(repo, 'artifacts/WB-04');
await mkdir(artifacts, { recursive: true });
const root = await mkdtemp(join(repo, '.wb04a-release-'));
const bundle = join(repo, 'out/main', `.wb04a-adoption-${runId}.mjs`);
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
let paths = [], before = null, after = null, compiledSha256 = null;
let failure = null, absent = false, nativeJournalCount = null, caseLeaseCount = null, preserved = true, matrix = {};
const phases = [];
const hashes = async () => Object.fromEntries(await Promise.all(paths.map(async (path) => {
  const bytes = await readFile(join(repo, path));
  return [path, sha(/\.(?:ts|js|mjs|cjs|py|cs|json|html|css)$/iu.test(path)
    ? Buffer.from(bytes.toString('utf8').replace(/\r\n?/gu, '\n')) : bytes)];
})));
async function child(args, additions, phase, budget) {
  const env = { ...process.env, ...additions };
  delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL;
  const proc = spawn(electron, [...args, '--disable-gpu',
    `--user-data-dir=${join(root, `profile-${phase}`)}`],
  { cwd: repo, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '', timedOut = false;
  const append = (bytes) => { output += String(bytes); process.stdout.write(bytes); };
  proc.stdout.on('data', append); proc.stderr.on('data', append);
  const timer = setTimeout(() => {
    timedOut = true;
    spawn('taskkill.exe', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true });
  }, budget);
  const exit = await new Promise((done, fail) => {
    proc.once('error', fail);
    proc.once('close', (code, signal) => done({ code, signal }));
  }).finally(() => clearTimeout(timer));
  const log = join(artifacts, `adoption-matrix-${phase}-${runId}.log`);
  await writeFile(log, output);
  const result = { phase, pid: proc.pid, exitCode: exit.code, signal: exit.signal,
    timedOut, log, budgetMs: budget };
  phases.push(result);
  assert.equal(exit.code, 0, `${phase}: ${output.slice(-4000)}`);
  assert.equal(exit.signal, null); assert.equal(timedOut, false);
  return result;
}
try {
  const compiled = await build({ entryPoints: ['desktop/electron/release-adoption-matrix-acceptance.ts'],
    outfile: bundle, bundle: true, platform: 'node', format: 'esm', target: 'node22',
    external: ['electron'], metafile: true,
    banner: { js: "import { createRequire as __probeCreateRequire } from 'node:module'; const require = __probeCreateRequire(import.meta.url);" } });
  paths = [...new Set([...Object.keys(compiled.metafile.inputs).filter((path) => !path.includes('node_modules/')),
    'tools/acceptance/run-release-adoption-matrix.mjs', 'tools/acceptance/release-adoption-matrix-report.mjs',
    'tools/acceptance/release-window-cleanup.mjs', 'tools/acceptance/release-matrix-cleanup.mjs',
    'desktop/electron/release-ipc-acceptance.ts',
    'desktop/electron/release-ipc-acceptance-budget.ts', 'out/main/release-ipc-acceptance.js',
    'python-core/desensitizer_core/sidecar_worker.py',
    ...(await readdir(join(repo, 'python-core/desensitizer_core/publish')))
      .filter((name) => name.endsWith('.py')).map((name) => `python-core/desensitizer_core/publish/${name}`),
    'desktop/native/SidecarHost.cs', 'desktop/native/PathBroker.cs',
    'out/native/SidecarHost.exe', 'out/native/PathBroker.exe', 'out/preload/index.js',
    'out/renderer/index.html', ...(await readdir(join(repo, 'out/renderer/assets')))
      .map((name) => `out/renderer/assets/${name}`),
  ])].sort();
  before = await hashes(); compiledSha256 = sha(await readFile(bundle));
  const prepared = await child([join(repo, 'tools/acceptance/release-ipc-index.js')], {
    WB04A_RELEASE_ROOT: root, WB04A_RELEASE_RUN_ID: runId, WB04A_RELEASE_PHASE: 'prepare',
  }, 'prepare', releasePhaseBudgetMs.prepare);
  const proof = JSON.parse(await readFile(join(artifacts, `release-prepare-${runId}.json`), 'utf8'));
  assert.equal(proof.runId, runId); assert.equal(proof.readings?.pid, prepared.pid);
  assert.equal(proof.status, 'observed'); assert.equal(proof.checks.reviewedCasePrepared, true);
  prepared.reviewedCasePrepared = true;
  const launcher = join(root, 'matrix.cjs');
  await writeFile(launcher, `import(${JSON.stringify(pathToFileURL(bundle).href)}).catch((e) => { console.error(e); require('electron').app.exit(1); });\n`);
  // Actual adoption repeats fresh readiness/plan workers. Its sum, not an
  // unrelated fixed two-hour cap, bounds this serialized matrix.
  const budget = caseWindowBudgetMs.readiness + releaseWindowBudgetMs.planReady
    + releaseWindowBudgetMs.publishReady + 8 * (releaseWindowBudgetMs.planReady
    + caseWindowBudgetMs.readiness) + 2 * releaseWindowBudgetMs.status + 300_000;
  await child([launcher], { WB04A_MATRIX_ROOT: root, WB04A_MATRIX_RUN_ID: runId }, 'matrix', budget);
  matrix = JSON.parse(await readFile(join(root, 'matrix-result.json'), 'utf8'));
  assert.equal(matrix.failure, undefined);
} catch (error) { failure = error instanceof Error ? error.stack : String(error); }
finally {
  if (existsSync(join(root, 'matrix-result.json')))
    matrix = JSON.parse(await readFile(join(root, 'matrix-result.json'), 'utf8'));
  after = await hashes().catch(() => null);
  await rm(bundle, { force: true }).catch((error) => { failure ??= `bundle cleanup: ${String(error)}`; });
  try {
    assert.match(relative(repo, root).replaceAll('\\', '/'), /^\.wb04a-release-[A-Za-z0-9]+$/u);
    const info = await lstat(root); assert.ok(info.isDirectory() && !info.isSymbolicLink());
    const finalized = await finishReleaseMatrix(root, { ...matrix, phases, compiledSha256,
      sourceHashes: before, sourceHashesAfter: after, status: failure ? 'failed' : 'passed', failure },
    adoptionMatrixOutcome);
    const cleanup = finalized.cleanup;
    nativeJournalCount = cleanup.nativeJournalCount; absent = cleanup.absent;
    caseLeaseCount = cleanup.caseLeaseCount; preserved = cleanup.preserved;
    if (!finalized.verdict.ok) failure ??= finalized.verdict.message;
  } catch (error) { failure ??= `cleanup: ${String(error)}`; }
}
const report = { task: 'WB-04a', scope: 'seven independent real Main adoption refusals', runId,
  startedAt, completedAt: new Date().toISOString(), ...matrix, phases, compiledSha256,
  sourceHashes: before, sourceHashesAfter: after,
  cleanup: { path: root, absent, nativeJournalCount, caseLeaseCount, preserved },
  status: failure ? 'failed' : 'passed', failure };
const verdict = adoptionMatrixOutcome(report);
if (!verdict.ok) { report.status = 'failed'; report.failure ??= verdict.message; }
const reportPath = join(artifacts, `adoption-matrix-${runId}.json`);
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
await writeFile(join(artifacts, 'adoption-matrix.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ status: report.status, runId, reportPath, cleanup: report.cleanup,
  failure: report.failure }));
if (report.status !== 'passed') process.exitCode = 1;
