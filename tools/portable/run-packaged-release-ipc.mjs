// WB-04a evidence supplements the legacy direct-engine journey with the actual
// delivered Main/preload/renderer path, in one fresh external case.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROFILES, EXCLUSIONS, ARCHIVE_ROOT } from './profile.mjs';
import { selectRoots } from './walk.mjs';
import { packagedFirstOutcome, packagedReleaseOutcome } from './packaged-release-ipc-report.mjs';
import { runJourneyProcess } from './journey-process.mjs';
import { verifyArchiveIdentity } from './archive-identity.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const artifacts = join(repo, 'artifacts/WB-04');
const runId = randomUUID();
const archive = join(repo, 'releases/portable/legal-redactor-portable-full-0.1.0.zip');
const fixtureSource = 'tests/fixtures/WB-04/synthetic-small-scan.pdf';
const fixtureBytes = await readFile(join(repo, fixtureSource));
const fixtureMetadata = JSON.parse(await readFile(join(repo, 'tests/fixtures/WB-04/synthetic-small-scan.json'), 'utf8'));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const streamSha = (path) => new Promise((done, fail) => {
  const hash = createHash('sha256'); createReadStream(path).on('data', (bytes) => hash.update(bytes))
    .on('error', fail).on('end', () => done(hash.digest('hex')));
});
const sources = ['tools/portable/run-packaged-release-ipc.mjs',
  'tools/portable/packaged-release-ipc-report.mjs', 'tools/portable/journey/main.mjs',
  'tools/portable/journey-process.mjs',
  'tools/portable/archive-identity.mjs',
  'references/mineru/ocr-policy.json',
  'tools/portable/journey/ui-wait.mjs', 'tools/portable/journey/capture-page.mjs',
  'tools/portable/make-packaged-ipc-fixture.py',
  fixtureSource, 'tests/fixtures/WB-04/synthetic-small-scan.json',
  'tools/portable/journey/release-ipc-main.mjs', 'tools/portable/profile.mjs',
  'desktop/electron/main.ts', 'desktop/electron/window.ts',
  'desktop/electron/case/case-controller.ts', 'desktop/electron/case/engine-session.ts',
  'desktop/electron/case/commit-store.ts', 'desktop/electron/case/commit-container.ts',
  'desktop/electron/case/idempotency-ledger.ts',
  'desktop/electron/release/release-pointer-intent.ts',
  'desktop/electron/release/release-controller.ts',
  'desktop/renderer/src/publication-view.ts', 'desktop/shared/agent-instructions.ts',
  'templates/agent/AGENTS.md',
  'desktop/electron/case/region-artifact-store.ts',
  'desktop/electron/paths/path-grant-service.ts', 'desktop/electron/paths/path-recovery.ts',
  'desktop/electron/workspace/recovery-io.ts',
  'desktop/electron/release/release-publish-controller.ts', 'desktop/electron/release/release-plan-controller.ts',
  'desktop/electron/release/release-access-controller.ts',
  'contracts/sensitive/category-catalog-v1.json', 'desktop/shared/review-context.ts',
  'desktop/shared/review-readiness-contract.ts', 'desktop/shared/decision-contract.ts'];
const sourceHashes = async () => Object.fromEntries(await Promise.all(sources.map(async (path) => {
  const bytes = await readFile(join(repo, path));
  return [path, sha(/\.(?:ts|js|mjs|py|cs|json|html|css)$/iu.test(path)
    ? Buffer.from(bytes.toString('utf8').replace(/\r\n?/gu, '\n')) : bytes)];
})));
const root = await mkdtemp(join(tmpdir(), 'wb04a-packaged-ipc-'));
assert.equal(dirname(root), resolve(tmpdir())); assert.match(basename(root), /^wb04a-packaged-ipc-[A-Za-z0-9]+$/u);
assert.equal((await lstat(root)).isSymbolicLink(), false);
const packageRoot = join(root, 'package', ARCHIVE_ROOT);
const local = join(root, 'localappdata'), parent = join(root, 'published-case');
const driver = join(root, 'release-driver'), firstDriver = join(root, 'first-driver');
const saved = join(root, 'saved.json');
const progressPath = join(artifacts, `packaged-release-ipc-progress-${runId}.json`);
await mkdir(artifacts, { recursive: true });
const report = { task: 'WB-04a', runId, status: 'running', startedAt: new Date().toISOString(),
  ipcConnected: true, scope: 'Fresh external packaged application import/OCR/review/publish/restart/Agent read',
  sourceHashes: await sourceHashes(), sourceHashesAfter: null, packageBindings: {}, phases: [],
  archive: { path: archive, sha256: await streamSha(archive) },
  fixture: { source: fixtureSource, sha256: sha(fixtureBytes), bytes: fixtureBytes.length,
    pages: fixtureMetadata.pages,
    scope: 'Two small raster-only synthetic receipts inside the existing region budget; original A4 refusal retained separately',
    decisions: 'Synthetic fixture only: confirm placed suggestions and explicitly keep unplaced rows, as the existing journey fixture does' },
  cleanup: { path: root, absent: false, nativeJournalCount: null, caseLeaseCount: null }, failure: null };
const persist = () => writeFile(progressPath, JSON.stringify(report, null, 2) + '\n');
async function child(executable, args, env, limit, name) {
  const outputPath = join(artifacts, `packaged-release-ipc-${name}-${runId}.log`);
  console.log(`[packaged IPC] ${name}`);
  return await runJourneyProcess(executable, args, { cwd: root, env, limitMs: limit, outputPath, name });
}
try {
  await mkdir(join(root, 'package'));
  const extraction = await child(join(process.env.SystemRoot, 'System32/tar.exe'),
    ['-xf', archive, '-C', join(root, 'package')], process.env, 1_800_000, 'extract');
  assert.equal(extraction.exitCode, 0); assert.equal(extraction.timedOut, false);
  const selected = selectRoots(PROFILES.find((p) => p.id === 'full').roots
    .filter((item) => item.role === 'app' || item.role === 'native' || item.role === 'engine'),
  { exclusions: EXCLUSIONS, rootDir: repo }).selected;
  for (const item of selected) {
    const target = item.path;
    const current = await readFile(join(repo, target));
    const packaged = await readFile(join(packageRoot, target));
    report.packageBindings[target] = { current: sha(current), packaged: sha(packaged) };
    assert.equal(sha(current), sha(packaged), `package drift: ${target}`);
  }
  // Compare the current desktop sources to the delivered build chronology too.
  const mainStat = await stat(join(repo, 'out/main/index.js'));
  for (const path of sources.filter((p) => p.startsWith('desktop/')))
    assert.ok(mainStat.mtimeMs >= (await stat(join(repo, path))).mtimeMs, `build predates ${path}`);
  await mkdir(local); await mkdir(join(parent, 'materials'), { recursive: true });
  const material = join(parent, 'materials/synthetic-scan.pdf');
  await cp(join(repo, report.fixture.source), material);
  await cp(join(repo, 'tools/portable/journey'), firstDriver, { recursive: true });
  await mkdir(driver); await cp(join(repo, 'tools/portable/journey/release-ipc-main.mjs'), join(driver, 'main.mjs'));
  await cp(join(repo, 'tools/portable/journey/ui-wait.mjs'), join(driver, 'ui-wait.mjs'));
  await cp(join(repo, 'tools/portable/journey/capture-page.mjs'), join(driver, 'capture-page.mjs'));
  const identity = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'));
  await writeFile(join(driver, 'package.json'), JSON.stringify({ name: identity.name, version: identity.version,
    type: 'module', main: './main.mjs' }));
  const env = { ...process.env, LOCALAPPDATA: local }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL;
  const executable = join(packageRoot, 'runtime/electron/electron.exe');
  const firstPath = join(artifacts, `packaged-release-ipc-first-${runId}.json`);
  const first = await child(executable, [firstDriver, `--user-data-dir=${join(root, 'profile-first')}`, '--disable-gpu'],
    { ...env, T094_PACKAGE: packageRoot, T094_RESULT: firstPath, T094_SESSION: 'first',
      T094_CASE_DIR: parent, T094_MATERIALS: JSON.stringify([material]), T094_ROUTE_MODE: 'force-mineru',
      T094_WATCHDOG_MS: '2400000' }, 2_460_000, 'first');
  first.transcript = JSON.parse(await readFile(firstPath, 'utf8')); report.phases.push(first); await persist();
  const firstVerdict = packagedFirstOutcome(first, report.fixture, report.sourceHashes);
  assert.equal(firstVerdict.ok, true, firstVerdict.message);
  const workspaceId = first.transcript.workspaceId;
  const caseRoot = join(local, 'CaseRedactor/workspaces', workspaceId);
  const catalog = await readFile(join(repo, 'contracts/sensitive/category-catalog-v1.json'), 'utf8');
  for (const session of ['publish', 'restart']) {
    const resultPath = join(artifacts, `packaged-release-ipc-${session}-${runId}.json`);
    const phase = await child(executable, [driver, `--user-data-dir=${join(root, `profile-${session}`)}`, '--disable-gpu'],
      { ...env, WB04A_PACKAGE: packageRoot, WB04A_PACKAGE_RESULT: resultPath,
        WB04A_PACKAGE_SESSION: session, WB04A_PACKAGE_SAVED: saved, WB04A_PACKAGE_WORKSPACE: workspaceId,
        WB04A_PACKAGE_CASE: caseRoot, WB04A_PACKAGE_PUBLISH_ROOT: join(parent, '02_Agent脱敏材料'),
        WB04A_PACKAGE_CATALOG: catalog, WB04A_PACKAGE_MATERIALS: JSON.stringify(first.transcript.imported.map((d) => d.materialId)),
        WB04A_PACKAGE_SCREENSHOT: join(artifacts, `packaged-release-ipc-${session}-${runId}.png`) },
      session === 'publish' ? 5_400_000 : 2_700_000, session);
    phase.transcript = JSON.parse(await readFile(resultPath, 'utf8')); report.phases.push(phase); await persist();
    assert.equal(phase.exitCode, 0); assert.equal(phase.timedOut, false); assert.equal(phase.transcript.status, 'passed');
  }
  report.sourceHashesAfter = await sourceHashes();
  assert.deepEqual(report.sourceHashesAfter, report.sourceHashes);
  report.archive.sha256After = await verifyArchiveIdentity(report.archive, archive);
  const recoveryPaths = [join(local, 'CaseRedactor/workspaces/.sidecar-runtime'),
    join(local, 'CaseRedactor/workspaces/.mineru-runtime'),
    ...['first', 'publish', 'restart'].map((s) => join(root, `profile-${s}/engine/recovery`))];
  let journalCount = 0;
  for (const path of recoveryPaths) if (existsSync(path)) journalCount += (await readdir(path)).length;
  const leaseCount = existsSync(join(caseRoot, '04_审计与恢复/.path-lease.json')) ? 1 : 0;
  report.cleanup.nativeJournalCount = journalCount; report.cleanup.caseLeaseCount = leaseCount;
  assert.equal(journalCount, 0); assert.equal(leaseCount, 0);
  // Validate every non-cleanup assertion while the case is still available.
  const beforeRemoval = packagedReleaseOutcome({ ...report, status: 'passed',
    cleanup: { ...report.cleanup, absent: true } });
  assert.equal(beforeRemoval.ok, true, beforeRemoval.message);
  await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
  report.cleanup.absent = !existsSync(root); report.status = 'passed';
  const assessed = packagedReleaseOutcome(report); assert.equal(assessed.ok, true, assessed.message);
} catch (error) {
  report.status = 'failed'; report.failure = String(error?.stack ?? error);
  report.sourceHashesAfter = await sourceHashes().catch(() => null);
  report.cleanup.preserved = existsSync(root);
}
report.completedAt = new Date().toISOString(); await persist();
const reportPath = join(artifacts, `packaged-release-ipc-${runId}.json`);
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
if (report.status === 'passed') await writeFile(join(artifacts, 'packaged-release-ipc.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ status: report.status, runId, reportPath, cleanup: report.cleanup, failure: report.failure }));
if (report.status !== 'passed') process.exitCode = 1;
