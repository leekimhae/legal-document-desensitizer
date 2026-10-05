import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import electron from 'electron';
import { releaseWindowBudgetMs } from '../../desktop/electron/release-ipc-acceptance-budget.ts';
import { finishReleaseWindow } from '../../tools/acceptance/release-window-cleanup.mjs';

const repo = resolve('.'), artifacts = join(repo, 'artifacts/WB-04b');
const previousPath = join(repo, 'artifacts/WB-04/cancel-matrix-3c1a871d-9630-4fde-85f2-9b51a2f88c40.json');
const previousBytes = await readFile(previousPath), previous = JSON.parse(previousBytes);
assert.equal(previous.status, 'failed');
assert.deepEqual(previous.sourceHashes, previous.sourceHashesAfter);
assert.equal(previous.phases.at(-1).phase, 'observe-0');
assert.equal(previous.phases.at(-1).exitCode, 1);
const root = resolve(previous.cleanup.path);
assert.equal(dirname(root), repo); assert.match(relative(repo, root), /^\.wb04a-release-[A-Za-z0-9]+$/);
assert.equal((await lstat(root)).isSymbolicLink(), false);
const oldCleanup = await finishReleaseWindow(root, false);
assert.equal(oldCleanup.nativeJournalCount, 0); assert.equal(oldCleanup.caseLeaseCount, 0);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const current = Object.fromEntries(await Promise.all(Object.keys(previous.sourceHashes).map(async path =>
  { const bytes = await readFile(join(repo, path));
    return [path, sha(/\.(?:ts|js|mjs|cjs|py|cs|json|html|css)$/iu.test(path)
      ? Buffer.from(bytes.toString('utf8').replace(/\r\n?/gu, '\n')) : bytes)]; })));
assert.deepEqual(Object.keys(current).filter(path => current[path] !== previous.sourceHashes[path]),
  ['desktop/electron/release/release-controller.ts']);
const runId = randomUUID(), startedAt = new Date().toISOString();
const reportPath = join(artifacts, `cancel-busy-recovery-retest-${runId}.json`);
const logPath = join(artifacts, `cancel-busy-recovery-retest-${runId}.log`);
const bundle = join(repo, 'out/main', `.wb04b-cancel-busy-${runId}.mjs`);
const launcher = join(root, `busy-retest-${runId}.cjs`);
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite'))('esbuild');
const compiled = await build({ entryPoints: ['desktop/electron/release-cancel-matrix-acceptance.ts'],
  outfile: bundle, bundle: true, platform: 'node', format: 'esm', target: 'node22',
  external: ['electron'], metafile: true,
  banner: { js: "import { createRequire as __probeCreateRequire } from 'node:module'; const require = __probeCreateRequire(import.meta.url);" } });
const paths = [...new Set([...Object.keys(current), ...Object.keys(compiled.metafile.inputs)
  .filter(path => !path.includes('node_modules/')), 'tests/product/release-status-lock-regression.test.mjs',
  'artifacts/WB-04b/run-cancel-busy-recovery-retest.mjs'])].sort();
const hashes = async () => Object.fromEntries(await Promise.all(paths.map(async path =>
  [path, sha(await readFile(join(repo, path)))])));
const sourceHashes = await hashes(), compiledSha256 = sha(await readFile(bundle));
const rowPath = join(root, 'cancel-0.json');
await writeFile(join(artifacts, 'historical/cancel-busy-3c1a871d/cancel-0-before-targeted.json'), await readFile(rowPath));
await writeFile(launcher, `import(${JSON.stringify(pathToFileURL(bundle).href)}).catch(e => { console.error(e); require('electron').app.exit(1); });\n`);
const env = { ...process.env, WB04A_CANCEL_ROOT: root, WB04A_CANCEL_RUN_ID: runId,
  WB04A_CANCEL_INDEX: '0', WB04A_CANCEL_PHASE: 'observe' };
delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL;
const budgetMs = 4 * releaseWindowBudgetMs.status + 600_000;
const child = spawn(electron, [launcher, '--disable-gpu', `--user-data-dir=${join(root, `profile-busy-retest-${runId}`)}`],
  { cwd: repo, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '', timedOut = false;
const append = bytes => { log += String(bytes); process.stdout.write(bytes); };
child.stdout.on('data', append); child.stderr.on('data', append);
await writeFile(join(artifacts, 'cancel-busy-recovery-retest-progress.json'), JSON.stringify({
  runId, startedAt, status: 'running', pid: child.pid, root, reportPath, budgetMs, formalPass: false }, null, 2) + '\n');
const timer = setTimeout(() => { timedOut = true;
  spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }); }, budgetMs);
let exit, failure = null, cleanup, sourceHashesAfter, row;
try {
  exit = await new Promise((done, fail) => { child.once('error', fail);
    child.once('close', (exitCode, signal) => done({ exitCode, signal })); });
  clearTimeout(timer);
  await writeFile(logPath, log);
  assert.equal(exit.exitCode, 0); assert.equal(exit.signal, null); assert.equal(timedOut, false);
  row = JSON.parse(await readFile(rowPath)); assert.equal(row.discard.response.ok, true);
  assert.equal(row.restart.pid, child.pid);
  assert.equal(row.discard.before.pointerSha256, row.discard.after.pointerSha256);
} catch (error) { failure = error.stack ?? String(error); }
finally {
  clearTimeout(timer); await writeFile(logPath, log);
  await rm(bundle, { force: true }); await rm(launcher, { force: true });
  cleanup = await finishReleaseWindow(root, false);
  sourceHashesAfter = await hashes();
  if (JSON.stringify(sourceHashesAfter) !== JSON.stringify(sourceHashes)) failure ??= 'Source changed during targeted observation';
  if (cleanup.nativeJournalCount !== 0 || cleanup.caseLeaseCount !== 0) failure ??= 'Native cleanup incomplete';
}
const report = { task: 'WB-04b', scope: 'targeted existing-case discard lock regression only',
  formalPass: false, runId, startedAt, completedAt: new Date().toISOString(),
  status: failure ? 'failed' : 'passed', failure, previousPath, previousSha256: sha(previousBytes),
  pid: child.pid, ...exit, timedOut, budgetMs, logPath, logSha256: sha(Buffer.from(log)),
  compiledSha256, sourceHashes, sourceHashesAfter, row, cleanup };
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
await writeFile(join(artifacts, 'cancel-busy-recovery-retest-progress.json'), JSON.stringify({
  runId, status: report.status, pid: child.pid, reportPath, formalPass: false,
  completedAt: report.completedAt }, null, 2) + '\n');
console.log(JSON.stringify({ runId, status: report.status, reportPath, formalPass: false, cleanup }));
if (failure) process.exitCode = 1;
