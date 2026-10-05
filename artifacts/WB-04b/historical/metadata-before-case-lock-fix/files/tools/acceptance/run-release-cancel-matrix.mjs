import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import electron from 'electron';
import { releasePhaseBudgetMs, releaseWindowBudgetMs, caseWindowBudgetMs }
  from '../../desktop/electron/release-ipc-acceptance-budget.ts';
import { cancelMatrixOutcome } from './release-cancel-matrix-report.mjs';
import { createCheckpointRuntime } from './release-checkpoint-runtime.mjs';
import { finishReleaseMatrix } from './release-matrix-cleanup.mjs';
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite'))('esbuild');
const repo = resolve('.'), runId = randomUUID(), startedAt = new Date().toISOString();
const artifacts = join(repo, 'artifacts/WB-04'); await mkdir(artifacts, { recursive: true });
const root = await mkdtemp(join(repo, '.wb04a-release-'));
const bundle = join(repo, 'out/main', `.wb04a-cancel-${runId}.mjs`);
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
let paths = [], before = null, after = null, compiledSha256 = null, runtime = null, engineContract = null;
let failure = null, absent = false, nativeJournalCount = null, caseLeaseCount = null, preserved = true;
let seed = null;
const phases = [], rows = [], firstPublicationRows = [];
const hashes = async () => Object.fromEntries(await Promise.all(paths.map(async (path) => {
  const bytes = await readFile(join(repo, path));
  return [path, sha(/\.(?:ts|js|mjs|cjs|py|cs|json|html|css)$/iu.test(path)
    ? Buffer.from(bytes.toString('utf8').replace(/\r\n?/gu, '\n')) : bytes)];
})));
async function child(args, additions, phase, budget) {
  const env = { ...process.env, ...additions }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL;
  const proc = spawn(electron, [...args, '--disable-gpu', `--user-data-dir=${join(root, `profile-${phase}`)}`],
    { cwd: repo, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '', timedOut = false;
  const append = (bytes) => { output += String(bytes); process.stdout.write(bytes); };
  proc.stdout.on('data', append); proc.stderr.on('data', append);
  const timer = setTimeout(() => { timedOut = true;
    spawn('taskkill.exe', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true }); }, budget);
  const exit = await new Promise((done, fail) => {
    proc.once('error', fail); proc.once('close', (code, signal) => done({ code, signal }));
  }).finally(() => clearTimeout(timer));
  const log = join(artifacts, `cancel-matrix-${phase}-${runId}.log`); await writeFile(log, output);
  const result = { phase, pid: proc.pid, exitCode: exit.code, signal: exit.signal, timedOut,
    log, logSha256: sha(Buffer.from(output)), budgetMs: budget };
  phases.push(result); assert.equal(exit.code, 0, `${phase}: ${output.slice(-4000)}`);
  assert.equal(exit.signal, null); assert.equal(timedOut, false); return result;
}
async function prepare(phase) {
  const preparationRunId = phase === 'prepare' ? runId : randomUUID();
  const prepared = await child([join(repo, 'tools/acceptance/release-ipc-index.js')], {
    WB04A_RELEASE_ROOT: root, WB04A_RELEASE_RUN_ID: preparationRunId, WB04A_RELEASE_PHASE: 'prepare',
  }, phase, releasePhaseBudgetMs.prepare);
  const proofPath = join(artifacts, `release-prepare-${preparationRunId}.json`);
  const proofBytes = await readFile(proofPath), proof = JSON.parse(proofBytes);
  assert.equal(proof.runId, preparationRunId); assert.equal(proof.readings?.pid, prepared.pid);
  assert.equal(proof.status, 'observed'); assert.equal(proof.checks.reviewedCasePrepared, true);
  prepared.reviewedCasePrepared = true; prepared.proofPath = proofPath; prepared.proofSha256 = sha(proofBytes);
}
try {
  const compiled = await build({ entryPoints: ['desktop/electron/release-cancel-matrix-acceptance.ts'],
    outfile: bundle, bundle: true, platform: 'node', format: 'esm', target: 'node22', external: ['electron'], metafile: true,
    banner: { js: "import { createRequire as __probeCreateRequire } from 'node:module'; const require = __probeCreateRequire(import.meta.url);" } });
  const nativeIntegrity = await readFile(join(repo, 'out/native/SidecarIntegrity.cs'), 'utf8');
  const nativeSources = [...nativeIntegrity.matchAll(/\{"([^"]+)","([a-f0-9]{64})"\}/gu)].map((match) => match[1]);
  paths = [...new Set([...Object.keys(compiled.metafile.inputs).filter((path) => !path.includes('node_modules/')),
    ...nativeSources, 'tools/acceptance/run-release-cancel-matrix.mjs',
    'tools/acceptance/release-cancel-matrix-report.mjs', 'tools/acceptance/release-checkpoint-runtime.mjs',
    'tools/acceptance/release-window-cleanup.mjs', 'tools/acceptance/release-matrix-cleanup.mjs',
    'tools/review/atomic_release_harness.py',
    'desktop/electron/release-ipc-acceptance.ts', 'desktop/electron/release-ipc-acceptance-budget.ts',
    'out/main/release-ipc-acceptance.js', 'desktop/native/SidecarHost.cs', 'desktop/native/PathBroker.cs',
    'out/native/SidecarHost.exe', 'out/native/SidecarIntegrity.cs', 'out/native/PathBroker.exe',
    'out/preload/index.js', 'out/renderer/index.html', ...(await readdir(join(repo, 'out/renderer/assets')))
      .map((name) => `out/renderer/assets/${name}`),
  ])].sort();
  before = await hashes(); compiledSha256 = sha(await readFile(bundle));
  const engine = spawnSync(join(repo, '.runtime/python/python.exe'),
    ['-B', 'tools/review/atomic_release_harness.py', 'contract'],
    { cwd: repo, encoding: 'utf8', windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  assert.equal(engine.status, 0, engine.stderr); engineContract = JSON.parse(engine.stdout);
  assert.equal(engineContract.checkpoints.length, 8);
  await writeFile(join(root, 'engine-contract.json'), JSON.stringify(engineContract) + '\n');
  console.log('Preparing private checkpoint runtime');
  runtime = await createCheckpointRuntime(repo, join(root, 'checkpoint-runtime'));
  const launcher = join(root, 'cancel.cjs');
  await writeFile(launcher, `import(${JSON.stringify(pathToFileURL(bundle).href)}).catch((e) => { console.error(e); require('electron').app.exit(1); });\n`);
  const cancelBudget = caseWindowBudgetMs.readiness + releaseWindowBudgetMs.planReady + releaseWindowBudgetMs.publishReady + 300_000;
  const observeBudget = 4 * releaseWindowBudgetMs.status + 600_000;
  const saveProgress = async () => await writeFile(join(artifacts, `cancel-matrix-progress-${runId}.json`), JSON.stringify({
    runId, checkpointCount: rows.length, checkpoints: engineContract.checkpoints, seed, firstPublicationRows, rows, phases }, null, 2) + '\n');
  for (const index of [3, 4]) {
    await prepare(`prepare-first-${index}`);
    const env = { WB04A_CANCEL_ROOT: root, WB04A_CANCEL_RUN_ID: runId,
      WB04A_CANCEL_INDEX: String(index), WB04A_CANCEL_SCENARIO: 'first' };
    await child([launcher], { ...env, WB04A_CANCEL_PHASE: 'cancel' }, `first-cancel-${index}`, cancelBudget);
    await child([launcher], { ...env, WB04A_CANCEL_PHASE: 'observe' }, `first-observe-${index}`, observeBudget);
    await child([launcher], { ...env, WB04A_CANCEL_PHASE: 'discarded-restart' }, `first-discarded-restart-${index}`, observeBudget);
    firstPublicationRows.push(JSON.parse(await readFile(join(root, `first-publication-${index}.json`), 'utf8')));
    await saveProgress();
  }
  await prepare('prepare');
  await child([launcher], { WB04A_CANCEL_ROOT: root, WB04A_CANCEL_RUN_ID: runId,
    WB04A_CANCEL_INDEX: '0', WB04A_CANCEL_PHASE: 'seed' }, 'seed', cancelBudget + releaseWindowBudgetMs.status);
  seed = JSON.parse(await readFile(join(root, 'seed.json'), 'utf8')); await saveProgress();
  for (let index = 0; index < engineContract.checkpoints.length; index++) {
    const env = { WB04A_CANCEL_ROOT: root, WB04A_CANCEL_RUN_ID: runId, WB04A_CANCEL_INDEX: String(index) };
    console.log(`Starting actual checkpoint ${index + 1}: ${engineContract.checkpoints[index]}`);
    await child([launcher], { ...env, WB04A_CANCEL_PHASE: 'cancel' }, `cancel-${index}`,
      cancelBudget);
    await child([launcher], { ...env, WB04A_CANCEL_PHASE: 'observe' }, `observe-${index}`,
      observeBudget);
    const row = JSON.parse(await readFile(join(root, `cancel-${index}.json`), 'utf8'));
    rows.push(row);
    await saveProgress();
  }
} catch (error) { failure = error instanceof Error ? error.stack : String(error); }
finally {
  if (!seed && existsSync(join(root, 'seed.json'))) seed = JSON.parse(await readFile(join(root, 'seed.json'), 'utf8'));
  for (const index of [3, 4]) if (!firstPublicationRows.some(row => row.index === index) &&
      existsSync(join(root, `first-publication-${index}.json`)))
    firstPublicationRows.push(JSON.parse(await readFile(join(root, `first-publication-${index}.json`), 'utf8')));
  // Preserve a partial checkpoint's readings even if its restart/cleanup failed.
  for (let index = rows.length; index < 8; index++) {
    if (!existsSync(join(root, `cancel-${index}.json`))) break;
    rows.push(JSON.parse(await readFile(join(root, `cancel-${index}.json`), 'utf8')));
  }
  after = await hashes().catch(() => null);
  await rm(bundle, { force: true }).catch((error) => { failure ??= `bundle cleanup: ${String(error)}`; });
  try {
    assert.match(relative(repo, root).replaceAll('\\', '/'), /^\.wb04a-release-[A-Za-z0-9]+$/u);
    const info = await lstat(root); assert.ok(info.isDirectory() && !info.isSymbolicLink());
    const finalized = await finishReleaseMatrix(root, { runId, engineContract, runtime, phases, seed, firstPublicationRows, rows,
      compiledSha256, sourceHashes: before, sourceHashesAfter: after,
      status: failure ? 'failed' : 'passed', failure }, cancelMatrixOutcome);
    const cleanup = finalized.cleanup;
    nativeJournalCount = cleanup.nativeJournalCount; absent = cleanup.absent;
    caseLeaseCount = cleanup.caseLeaseCount; preserved = cleanup.preserved;
    if (!finalized.verdict.ok) failure ??= finalized.verdict.message;
  } catch (error) { failure ??= `cleanup: ${String(error)}`; }
}
const report = { task: 'WB-04a', scope: 'real baseline publication, eight old-version cancellation/restarts, and two isolated first-publication discard/restarts',
  runId, startedAt, completedAt: new Date().toISOString(), status: failure ? 'failed' : 'passed', failure,
  engineContract, runtime, phases, seed, firstPublicationRows, rows, compiledSha256, sourceHashes: before, sourceHashesAfter: after,
  cleanup: { path: root, absent, nativeJournalCount, caseLeaseCount, preserved } };
const verdict = cancelMatrixOutcome(report);
if (!verdict.ok) { report.status = 'failed'; report.failure ??= verdict.message; }
const reportPath = join(artifacts, `cancel-matrix-${runId}.json`);
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
await writeFile(join(artifacts, 'cancel-matrix.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ status: report.status, runId, reportPath, checkpointCount: rows.length,
  cleanup: report.cleanup, failure: report.failure }));
if (report.status !== 'passed') process.exitCode = 1;
