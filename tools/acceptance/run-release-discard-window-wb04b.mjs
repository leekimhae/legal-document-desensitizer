// WB-04b coordinator uses the current closed status shape; original WB-04a inputs remain frozen.
// First publication stops at version-committed; trusted Renderer IPC then
// observes, explicitly discards, and observes again in a fresh Electron process.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import electron from 'electron';
import { discardWindowChecks, discardWindowOutcome } from './release-discard-window-report.mjs';
import { finishReleaseWindow } from './release-window-cleanup.mjs';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite'))('esbuild');

const repo = resolve('.'), runId = randomUUID(), startedAt = new Date().toISOString();
const artifactRoot = join(repo, 'artifacts/WB-04');
await mkdir(artifactRoot, { recursive: true });
const temporary = await mkdtemp(join(repo, '.wb04a-release-discard-'));
const bundle = join(repo, 'out/main', `.wb04a-discard-probe-${runId}.mjs`);
const launcher = join(temporary, 'launch.cjs');
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const textFile = (path) => /\.(?:ts|js|mjs|cjs|py|cs|json|html|css)$/iu.test(path);

async function child(command, args, env, name, budget = 600_000) {
  const process = spawn(command, args, { cwd: repo, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '', timedOut = false;
  process.stdout.on('data', (bytes) => { output += bytes; });
  process.stderr.on('data', (bytes) => { output += bytes; });
  const timer = setTimeout(() => {
    timedOut = true;
    spawn('taskkill.exe', ['/PID', String(process.pid), '/T', '/F'], { windowsHide: true });
  }, budget);
  const exit = await new Promise((done, fail) => {
    process.once('error', fail);
    process.once('close', (code, signal) => done({ code, signal }));
  }).finally(() => clearTimeout(timer));
  await writeFile(join(artifactRoot, `release-discard-${name}-child-${runId}.log`), output);
  return { ...exit, timedOut, pid: process.pid, output };
}

async function inventory(parent) {
  const rows = [];
  async function walk(path) {
    for (const name of (await readdir(path)).sort()) {
      const file = join(path, name), info = await lstat(file);
      assert.equal(info.isSymbolicLink(), false);
      const key = relative(parent, file).replaceAll('\\', '/');
      if (info.isDirectory()) { rows.push(`d:${key}`); await walk(file); }
      else { assert.ok(info.isFile()); rows.push(`f:${key}:${sha(await readFile(file))}`); }
    }
  }
  await walk(parent); return rows;
}

const phases = [];
let failure = null, sourceHashes = null, sourceHashesAfter = null, fixture = null, compiledSha = null;
let evidencePreservedBeforeDiscard = false, pointerUnchangedAfterDiscard = false;
let versionsPreservedAfterDiscard = false, absent = false;
let nativeJournalCount = null;
let sourcePaths = [];
const hashes = async () => Object.fromEntries(await Promise.all(sourcePaths.map(async (path) => {
  const bytes = await readFile(join(repo, path));
  return [path, sha(textFile(path) ? Buffer.from(bytes.toString('utf8').replace(/\r\n?/gu, '\n')) : bytes)];
})));
try {
  const compiled = await build({ entryPoints: ['desktop/electron/release-discard-window-wb04b-acceptance.ts'],
    outfile: bundle, bundle: true, platform: 'node', format: 'esm', target: 'node22',
    external: ['electron'], metafile: true,
    banner: { js: "import { createRequire as __probeCreateRequire } from 'node:module'; const require = __probeCreateRequire(import.meta.url);" } });
  sourcePaths = [...new Set([...Object.keys(compiled.metafile.inputs).filter((path) => !path.includes('node_modules/')),
    'tools/acceptance/run-release-discard-window-wb04b.mjs', 'tools/acceptance/release-discard-window-report.mjs',
    'tools/acceptance/release-window-cleanup.mjs',
    'tools/review/atomic_release_harness.py', 'tests/product/fixtures/atomic-release-cases.json',
    'python-core/desensitizer_core/publish/atomic_release.py', 'python-core/desensitizer_core/sidecar_worker.py',
    'desktop/native/SidecarHost.cs', 'out/native/SidecarHost.exe', 'out/native/PathBroker.exe',
    'out/preload/index.js', 'out/renderer/index.html',
    ...(await readdir(join(repo, 'out/renderer/assets'))).map((name) => `out/renderer/assets/${name}`),
  ])].sort();
  sourceHashes = await hashes(); compiledSha = sha(await readFile(bundle));
  await writeFile(launcher, `import(${JSON.stringify(pathToFileURL(bundle).href)}).catch((e) => { console.error(e); require('electron').app.exit(1); });\n`);
  const env = { ...process.env, WB04A_DISCARD_ROOT: temporary, WB04A_DISCARD_RUN_ID: runId };
  delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL;
  const phase = async (name) => {
    console.log(`Starting discard window ${name}`);
    const exit = await child(electron, [launcher, '--disable-gpu'], { ...env, WB04A_DISCARD_PHASE: name }, name);
    assert.equal(exit.code, 0, exit.output.slice(-4000));
    assert.equal(exit.signal, null); assert.equal(exit.timedOut, false);
    const path = join(artifactRoot, `release-discard-${name}-${runId}.json`);
    const bytes = await readFile(path), artifact = JSON.parse(bytes);
    assert.equal(artifact.runId, runId); assert.equal(artifact.phase, name);
    assert.equal(artifact.pid, exit.pid); assert.equal(artifact.status, 'passed');
    assert.deepEqual(Object.keys(artifact.checks).sort(), discardWindowChecks[name].toSorted());
    assert.ok(Object.values(artifact.checks).every((value) => value === true));
    phases.push({ phase: name, pid: exit.pid, exitCode: exit.code, signal: exit.signal,
      timedOut: exit.timedOut, checks: artifact.checks, readings: artifact.readings,
      artifactPath: path, artifactSha256: sha(bytes) });
  };
  await phase('setup');
  const saved = JSON.parse(await readFile(join(temporary, 'saved.json'), 'utf8'));
  assert.ok(saved.publishRoot.startsWith(`${temporary}\\`));
  const work = join(temporary, 'fixture-work'); await mkdir(work);
  const crash = await child(join(repo, '.runtime/python/python.exe'), ['-B', 'tools/review/atomic_release_harness.py',
    'crash', '--root', saved.publishRoot, '--work', work, '--release', '6c2e1b45-8d73-4e62-af94-2b3c4d5e6f70'],
  { ...process.env, PYTHONIOENCODING: 'utf-8', T074_CHECKPOINT: 'version-committed' }, 'fixture', 180_000);
  assert.equal(crash.code, 70, crash.output.slice(-2000)); assert.equal(crash.signal, null); assert.equal(crash.timedOut, false);
  fixture = { checkpoint: 'version-committed', exitCode: crash.code, releaseId: '6c2e1b45-8d73-4e62-af94-2b3c4d5e6f70' };
  const parent = dirname(saved.publishRoot), before = await inventory(parent);
  await phase('pending');
  assert.deepEqual(await inventory(parent), before);
  evidencePreservedBeforeDiscard = true;
  const pointer = await readFile(join(saved.publishRoot, 'current.json'));
  const versions = await inventory(join(saved.publishRoot, 'versions'));
  await phase('discard');
  assert.deepEqual(await readFile(join(saved.publishRoot, 'current.json')), pointer);
  assert.deepEqual(await inventory(join(saved.publishRoot, 'versions')), versions);
  pointerUnchangedAfterDiscard = true; versionsPreservedAfterDiscard = true;
  const afterDiscard = await inventory(parent);
  await phase('restart'); assert.deepEqual(await inventory(parent), afterDiscard);
  sourceHashesAfter = await hashes(); assert.deepEqual(sourceHashesAfter, sourceHashes);
  assert.equal(sha(await readFile(bundle)), compiledSha);
} catch (error) {
  failure = error instanceof Error ? error.stack ?? error.message : String(error);
  if (sourcePaths.length) sourceHashesAfter = await hashes().catch(() => null);
} finally {
  try {
    assert.match(relative(repo, temporary).replaceAll('\\', '/'), /^\.wb04a-release-discard-[A-Za-z0-9]+$/u);
    await inventory(temporary);
    ({ nativeJournalCount } = await finishReleaseWindow(temporary, !failure));
    assert.equal(dirname(bundle), join(repo, 'out/main')); await rm(bundle, { force: true });
    absent = !existsSync(temporary) && !existsSync(bundle);
  } catch (error) { failure = `${failure ?? ''}\ncleanup: ${String(error)}`; }
}
const report = { task: 'WB-04b', scope: 'first publication interrupted, explicit discard and fresh restart',
  boundary: 'Operations: Renderer -> preload -> IPC -> Main -> SidecarHost -> Python; '
    + 'fixture: stopped-process T07.4 engine at version-committed; folder picker substituted',
  runId, startedAt, completedAt: new Date().toISOString(), status: !failure && absent ? 'passed' : 'failed',
  fixture, phases, sourceHashes, sourceHashesAfter, compiledProbeSha256: compiledSha,
  evidencePreservedBeforeDiscard, pointerUnchangedAfterDiscard, versionsPreservedAfterDiscard,
  cleanup: { path: temporary, compiledProbePath: bundle, absent, nativeJournalCount }, failure };
if (report.status === 'passed') assert.equal(discardWindowOutcome(report).ok, true);
const reportPath = join(artifactRoot, `release-discard-window-${runId}.json`);
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ task: report.task, status: report.status, runId, reportPath, cleanup: report.cleanup, failure }));
if (report.status !== 'passed') process.exitCode = 1;
