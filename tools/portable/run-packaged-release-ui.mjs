// Independent real-control journey. No existing IPC proof is reused as a UI pass.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROFILES, EXCLUSIONS, ARCHIVE_ROOT } from './profile.mjs';
import { selectRoots } from './walk.mjs';
import { packagedFirstOutcome } from './packaged-release-ipc-report.mjs';
import { packagedReleaseUiOutcome, requiredUiSources } from './packaged-release-ui-report.mjs';
import { packagedSensitiveOutcome } from './packaged-sensitive-report.mjs';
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
const sources = [...new Set([...requiredUiSources,
  ...(process.env.WB04B_UI==='1'?['tools/acceptance/release-sensitive-controls.mjs','tools/acceptance/release-sensitive-budget.mjs','tools/acceptance/answer-secret-prompt.py',
    'tools/portable/packaged-sensitive-report.mjs','tools/portable/journey/packaged-sensitive-agent.mjs','tools/portable/journey/verify-sensitive-bootstrap.mjs',
    'tools/acceptance/packaged-sensitive-agent.ps1','tools/acceptance/packaged-sensitive-agent-probe.py',
    'tools/windows/AppContainerHarness.cs','desktop/electron/release/release-sign-controller.ts',
    'desktop/electron/release/release-sign-engine-session.ts','desktop/electron/release/release-recovery-controller.ts',
    'desktop/electron/release/release-recovery-engine-session.ts','desktop/electron/release/release-audit-controller.ts',
    'desktop/electron/release/release-audit-engine-session.ts','desktop/electron/sidecar/host-transport.ts',
    'desktop/shared/release-audit-contract.ts','python-core/desensitizer_core/sensitive/signature.py',
    'python-core/desensitizer_core/sensitive/recovery.py','python-core/desensitizer_core/sensitive/audit.py',
    'python-core/desensitizer_core/sensitive/verify.py']:[]),
  'tools/portable/packaged-release-ipc-report.mjs', 'tools/portable/journey/main.mjs',
  'tools/portable/journey-process.mjs', 'tools/portable/archive-identity.mjs',
  'tools/portable/profile.mjs', 'tools/portable/walk.mjs', 'tools/portable/make-packaged-ipc-fixture.py',
  'desktop/electron/window.ts', 'desktop/electron/case/register.ts',
  'desktop/electron/case/case-controller.ts', 'desktop/electron/case/engine-session.ts',
  'desktop/electron/case/commit-store.ts', 'desktop/electron/case/commit-container.ts',
  'desktop/electron/case/idempotency-ledger.ts',
  'desktop/electron/release/release-pointer-intent.ts',
  'desktop/electron/release/release-controller.ts',
  'desktop/renderer/src/publication-view.ts', 'desktop/shared/agent-instructions.ts',
  'templates/agent/AGENTS.md',
  'desktop/electron/release/register.ts', 'desktop/electron/release/release-plan-controller.ts',
  'desktop/electron/release/release-publish-controller.ts', 'desktop/electron/release/release-access-controller.ts',
  'desktop/electron/workspace/register.ts', 'desktop/electron/paths/path-grant-service.ts',
  'desktop/electron/paths/path-recovery.ts', 'contracts/sensitive/category-catalog-v1.json',
  'desktop/shared/review-context.ts', 'desktop/shared/review-readiness-contract.ts',
  'desktop/shared/decision-contract.ts', 'desktop/shared/case-contract.ts',
  'desktop/shared/release-contract.ts', 'desktop/shared/workspace-contract.ts',
  'desktop/shared/final-region-contract.ts', 'desktop/shared/region-render-contract.ts',
  'desktop/renderer/src/ImageRegionPanel.tsx'])];
const sourceHashes = async () => Object.fromEntries(await Promise.all(sources.map(async (path) => {
  const bytes = await readFile(join(repo, path));
  return [path, sha(/\.(?:ts|js|mjs|py|cs|json|html|css)$/iu.test(path)
    ? Buffer.from(bytes.toString('utf8').replace(/\r\n?/gu, '\n')) : bytes)];
})));
const root = await mkdtemp(join(tmpdir(), 'wb04a-packaged-ui-'));
assert.equal(dirname(root), resolve(tmpdir())); assert.match(basename(root), /^wb04a-packaged-ui-[A-Za-z0-9]+$/u);
assert.equal((await lstat(root)).isSymbolicLink(), false);
const packageRoot = join(root, 'package', ARCHIVE_ROOT);
const local = join(root, 'localappdata'), parent = join(root, 'published-case');
const driver = join(root, 'release-driver'), firstDriver = join(root, 'first-driver');
const saved = join(root, 'saved.json');
const progressPath = join(artifacts, `packaged-release-ui-progress-${runId}.json`);
await mkdir(artifacts, { recursive: true });
const report = { task: 'WB-04a', runId, status: 'running', startedAt: new Date().toISOString(),
  ipcConnected: true, uiConnected: true, scope: 'Fresh external packaged application OCR and actual review/publication/access controls',
  sourceHashes: await sourceHashes(), sourceHashesAfter: null, packageBindings: {}, phases: [],
  archive: { path: archive, sha256: await streamSha(archive) },
  fixture: { source: fixtureSource, sha256: sha(fixtureBytes), bytes: fixtureBytes.length,
    pages: fixtureMetadata.pages,
    scope: 'Two small raster-only synthetic receipts inside the existing region budget; original A4 refusal retained separately',
    decisions: 'Synthetic fixture only: confirm placed suggestions and explicitly keep unplaced rows, as the existing journey fixture does' },
  cleanup: { path: root, absent: false, nativeJournalCount: null, caseLeaseCount: null }, failure: null };
const persist = () => writeFile(progressPath, JSON.stringify(report, null, 2) + '\n');
async function child(executable, args, env, limit, name) {
  const outputPath = join(artifacts, `packaged-release-ui-${name}-${runId}.log`);
  console.log(`[packaged UI] ${name}`);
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
  await mkdir(driver); await cp(join(repo, 'tools/portable/journey/release-ui-main.mjs'), join(driver, 'main.mjs'));
  for (const helper of ['ui-ipc-observer.mjs', 'ui-controls.mjs', 'capture-page.mjs','verify-sensitive-bootstrap.mjs'])
    await cp(join(repo, 'tools/portable/journey', helper), join(driver, helper));
  if(process.env.WB04B_UI==='1')await cp(join(repo,'tools/acceptance/release-sensitive-controls.mjs'),join(driver,'release-sensitive-controls.mjs'));
  if(process.env.WB04B_UI==='1')await cp(join(repo,'tools/acceptance/release-sensitive-budget.mjs'),join(driver,'release-sensitive-budget.mjs'));
  if(process.env.WB04B_UI==='1')await cp(join(repo,'tools/portable/journey/packaged-sensitive-agent.mjs'),join(driver,'packaged-sensitive-agent.mjs'));
  const identity = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'));
  await writeFile(join(driver, 'package.json'), JSON.stringify({ name: identity.name, version: identity.version,
    type: 'module', main: './main.mjs' }));
  let sensitiveBootstrap={};
  if(process.env.WB04B_UI==='1'){
    const files=Object.fromEntries(Object.entries(report.packageBindings).map(([name,row])=>[`package:${name}`,row.packaged]));
    for(const name of ['main.mjs','release-sensitive-controls.mjs','release-sensitive-budget.mjs','packaged-sensitive-agent.mjs','verify-sensitive-bootstrap.mjs','ui-ipc-observer.mjs','ui-controls.mjs','capture-page.mjs'])files[`driver:${name}`]=sha(await readFile(join(driver,name)));
    for(const name of await readdir(firstDriver))if(name.endsWith('.mjs'))files[`firstDriver:${name}`]=sha(await readFile(join(firstDriver,name)));
    for(const name of ['tools/acceptance/release-sensitive-controls.mjs','tools/acceptance/answer-secret-prompt.py',
      'tools/acceptance/packaged-sensitive-agent.ps1','tools/acceptance/packaged-sensitive-agent-probe.py','tools/windows/AppContainerHarness.cs'])files[`qa:${name}`]=sha(await readFile(join(repo,name)));
    const manifest={version:1,roots:{package:packageRoot,driver,firstDriver,qa:repo},files};
    const path=join(artifacts,`packaged-sensitive-manifest-${runId}.json`),raw=Buffer.from(JSON.stringify(manifest,null,2)+'\n');await writeFile(path,raw);
    sensitiveBootstrap={WB04B_BOOT_MANIFEST:path,WB04B_BOOT_SHA:sha(raw),WB04B_QA_REPO:repo,WB04B_OWNED_ROOT:root};report.sensitiveBootstrap={path,sha256:sha(raw),fileCount:Object.keys(files).length};
  }
  const env = { ...process.env, LOCALAPPDATA: local }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL;
  const executable = join(packageRoot, 'runtime/electron/electron.exe');
  const firstPath = join(artifacts, `packaged-release-ui-first-${runId}.json`);
  const first = await child(executable, [firstDriver, `--user-data-dir=${join(root, 'profile-first')}`, '--disable-gpu'],
    { ...env, ...sensitiveBootstrap,T094_PACKAGE: packageRoot, T094_RESULT: firstPath, T094_SESSION: 'first',
      T094_CASE_DIR: parent, T094_MATERIALS: JSON.stringify([material]), T094_ROUTE_MODE: 'force-mineru',
      T094_WATCHDOG_MS: '2400000' }, 2_460_000, 'first');
  first.transcript = JSON.parse(await readFile(firstPath, 'utf8')); report.phases.push(first); await persist();
  const firstVerdict = packagedFirstOutcome(first, report.fixture, report.sourceHashes);
  assert.equal(firstVerdict.ok, true, firstVerdict.message);
  const workspaceId = first.transcript.workspaceId;
  const caseRoot = join(local, 'CaseRedactor/workspaces', workspaceId);
  const catalog = await readFile(join(repo, 'contracts/sensitive/category-catalog-v1.json'), 'utf8');
  for (const session of ['publish', 'restart']) {
    const resultPath = join(artifacts, `packaged-release-ui-${session}-${runId}.json`);
    const phase = await child(executable, [driver, `--user-data-dir=${join(root, `profile-${session}`)}`, '--disable-gpu'],
      { ...env, WB04A_UI_PACKAGE: packageRoot, WB04A_UI_RESULT: resultPath,
        ...sensitiveBootstrap,
        WB04A_UI_SESSION: session, WB04A_UI_SAVED: saved, WB04A_UI_WORKSPACE: workspaceId,
        WB04A_UI_CASE: caseRoot, WB04A_UI_PUBLISH_ROOT: join(parent, '02_Agent脱敏材料'),
        WB04A_UI_CATALOG: catalog, WB04A_UI_MATERIALS: JSON.stringify(first.transcript.imported.map((d) => d.materialId)),
        WB04A_UI_SCREENSHOT: join(artifacts, `packaged-release-ui-${session}-${runId}.png`) },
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
  // Complete UI verdict before removal.
  assert.equal(report.cleanup.nativeJournalCount, 0); assert.equal(report.cleanup.caseLeaseCount, 0);
  const beforeRemoval = packagedReleaseUiOutcome({ ...report, status: 'passed',
    cleanup: { ...report.cleanup, absent: true } });
  assert.equal(beforeRemoval.ok, true, beforeRemoval.message);
  if(process.env.WB04B_UI==='1'){
    const candidate={...report,status:'passed',cleanup:{...report.cleanup,absent:true}};
    const sensitive=packagedSensitiveOutcome(candidate);assert.equal(sensitive.ok,true,sensitive.message);
    const shot=report.phases[1].transcript.sensitive.screenshot;assert.equal(sha(await readFile(shot.path)),shot.sha256);
    const raw=await readFile(report.sensitiveBootstrap.path);assert.equal(sha(raw),report.sensitiveBootstrap.sha256);
  }
  await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
  report.cleanup.absent = !existsSync(root); report.status = 'passed';
  const assessed = packagedReleaseUiOutcome(report); assert.equal(assessed.ok, true, assessed.message);
  if(process.env.WB04B_UI==='1'){const sensitive=packagedSensitiveOutcome(report);assert.equal(sensitive.ok,true,sensitive.message);}
} catch (error) {
  report.status = 'failed'; report.failure = String(error?.stack ?? error);
  report.sourceHashesAfter = await sourceHashes().catch(() => null);
  report.cleanup.preserved = existsSync(root);
}
report.completedAt = new Date().toISOString(); await persist();
const reportPath = join(artifacts, `packaged-release-ui-${runId}.json`);
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
if (report.status === 'passed') await writeFile(join(artifacts, 'packaged-release-ui.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ status: report.status, runId, reportPath, cleanup: report.cleanup, failure: report.failure }));
if (report.status !== 'passed') process.exitCode = 1;
