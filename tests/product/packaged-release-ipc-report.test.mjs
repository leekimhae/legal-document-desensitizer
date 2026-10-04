import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as guards from '../../tools/portable/packaged-release-ipc-report.mjs';
const { packagedReleaseOutcome } = guards;

const fixtureSource = 'tests/fixtures/WB-04/synthetic-small-scan.pdf';
const sample = () => {
  const report = { status: 'passed', ipcConnected: true,
  fixture: { source: fixtureSource, sha256: 'c'.repeat(64), bytes: 123, pages: 2 },
  archive: { sha256: 'a'.repeat(64), sha256After: 'a'.repeat(64) }, sourceHashes: { main: 'b'.repeat(64), [fixtureSource]: 'c'.repeat(64) },
  sourceHashesAfter: { main: 'b'.repeat(64), [fixtureSource]: 'c'.repeat(64) }, packageBindings: { main: { packaged: 'b'.repeat(64), current: 'b'.repeat(64) } },
  phases: [
    { name: 'first', pid: 1, exitCode: 0, timedOut: false, abandoned: false, launchError: null, transcript: {
      identityMatchesPackage: true, phase: 'completed', workspaceId: 'case-1', imported: [{ materialId: 'one', sha256: 'c'.repeat(64), bytes: 123 }],
      routes: [{ materialId: 'one', status: 'succeeded', finalEngine: 'mineru',
        attempts: [{ engine: 'mineru', status: 'succeeded', jobId: '11111111-2222-4333-8444-555555555555' }],
        quality: { pageCount: 2, pagesScored: 2 } }] } },
    { name: 'publish', pid: 2, exitCode: 0, timedOut: false, abandoned: false, launchError: null, transcript: {
      status: 'passed', workspaceId: 'case-1', materialIds: ['one'], identity: { matches: true }, directEngineInvocation: false, safePageCount: 2, safePagesDisplayed: [1, 2],
      packageEntry: { sha256: 'b'.repeat(64) }, checks: { openedSameCase: true,
        realOcrReviewed: true, safePagesDisplayed: true, ready: true, publishedThroughIpc: true, currentVersionDisplayed: true },
      publicationCurrent: { releaseId: 'release-1' },
      publicationPage: { hash: '#publish', visibleText: '当前版本：release-1' },
      steps: ['scan.run', 'resolve.run', 'review.decide', 'review.confirm-preview', 'release.plan', 'release.publish']
        .map((action) => ({ channel: action.startsWith('release.') ? 'caseRelease' : 'caseActions', action, response: { ok: true } })) } },
    { name: 'restart', pid: 3, exitCode: 0, timedOut: false, abandoned: false, launchError: null, transcript: {
      status: 'passed', workspaceId: 'case-1', materialIds: ['one'], identity: { matches: true }, directEngineInvocation: false,
      packageEntry: { sha256: 'b'.repeat(64) }, checks: { openedSameCase: true,
        persistedPublication: true, isolatedMaterialRead: true, revokedLeaseRefused: true, currentVersionDisplayed: true },
      publicationCurrent: { releaseId: 'release-1' },
      publicationPage: { hash: '#publish', visibleText: '当前版本：release-1' },
      steps: ['release.status', 'access.grant', 'access.read', 'access.revoke', 'access.read']
        .map((action, i) => ({ channel: 'caseRelease', action,
          response: i === 4 ? { ok: false, error: { code: 'PATH_REVOKED' } } : { ok: true } })) } },
  ], cleanup: { absent: true, nativeJournalCount: 0, caseLeaseCount: 0 } };
  const first = report.phases[0].transcript;
  first.steps = [{ step: 'import-files', ok: true, response: { ok: true,
    imports: { documents: structuredClone(first.imported) } } },
  { step: 'route-material', ok: true, response: { ok: true, route: {
    ...structuredClone(first.routes[0]), workspaceId: first.workspaceId,
    quality: { pageCount: 2, pages: [{ page: 1 }, { page: 2 }] } } } }];
  report.sourceHashes['desktop/electron/case/region-artifact-store.ts'] = 'b'.repeat(64);
  report.sourceHashesAfter['desktop/electron/case/region-artifact-store.ts'] = 'b'.repeat(64);
  report.sourceHashes['desktop/electron/workspace/recovery-io.ts'] = 'b'.repeat(64);
  report.sourceHashesAfter['desktop/electron/workspace/recovery-io.ts'] = 'b'.repeat(64);
  return report;
};

test('packaged IPC refuses bounded recovery IO omitted from both snapshots', () => {
  const report = sample(); assert.equal(packagedReleaseOutcome(report).ok, true);
  delete report.sourceHashes['desktop/electron/workspace/recovery-io.ts'];
  delete report.sourceHashesAfter['desktop/electron/workspace/recovery-io.ts'];
  assert.equal(packagedReleaseOutcome(report).ok, false);
});
test('packaged IPC refuses a region artifact source omitted from both snapshots', () => {
  const report = sample();
  report.sourceHashes['desktop/electron/case/region-artifact-store.ts'] = 'b'.repeat(64);
  report.sourceHashesAfter['desktop/electron/case/region-artifact-store.ts'] = 'b'.repeat(64);
  assert.equal(packagedReleaseOutcome(report).ok, true);
  delete report.sourceHashes['desktop/electron/case/region-artifact-store.ts'];
  delete report.sourceHashesAfter['desktop/electron/case/region-artifact-store.ts'];
  assert.equal(packagedReleaseOutcome(report).ok, false);
});

test('requires one real OCR case and successful delivered publication/restart IPC phases', () => {
  assert.equal(packagedReleaseOutcome(sample()).ok, true);
  for (const mutate of [
    (r) => { r.phases[1].transcript.directEngineInvocation = true; },
    (r) => { r.phases[0].transcript.routes[0].materialId = 'different'; },
    (r) => { r.phases[1].transcript.workspaceId = 'different'; },
    (r) => { r.phases[1].transcript.materialIds = ['different']; },
    (r) => { r.phases[2].pid = 2; },
    (r) => { r.phases[2].abandoned = true; },
    (r) => { r.packageBindings.main.packaged = 'c'.repeat(64); },
    (r) => { r.sourceHashesAfter.main = 'c'.repeat(64); },
    (r) => { r.archive.sha256After = 'c'.repeat(64); },
    (r) => { r.phases[1].transcript.steps.pop(); },
    (r) => { r.cleanup.caseLeaseCount = 1; },
    (r) => { r.phases[2].transcript.steps.at(-1).response.ok = true; },
  ]) { const report = sample(); mutate(report); assert.equal(packagedReleaseOutcome(report).ok, false); }
});

test('two copies of one displayed page cannot prove the complete scan', () => {
  const report = sample(); report.phases[1].transcript.safePagesDisplayed = [1, 1];
  assert.equal(packagedReleaseOutcome(report).ok, false);
});

test('losing a source page in both OCR and display cannot pass the two-page journey', () => {
  const report = sample(); report.phases[0].transcript.routes[0].quality.pageCount = 1;
  report.phases[1].transcript.safePageCount = 1; report.phases[1].transcript.safePagesDisplayed = [1];
  assert.equal(packagedReleaseOutcome(report).ok, false);
});

test('requires the delivered publication page to display the same current version in both processes', () => {
  for (const mutate of [
    (r) => { delete r.phases[1].transcript.publicationPage; },
    (r) => { r.phases[2].transcript.publicationPage.visibleText = '当前版本：尚未发布'; },
    (r) => { r.phases[1].transcript.checks.currentVersionDisplayed = false; },
    (r) => { r.phases[2].transcript.publicationCurrent.releaseId = 'release-2';
      r.phases[2].transcript.publicationPage.visibleText = '当前版本：release-2'; },
  ]) { const report = sample(); mutate(report); assert.equal(packagedReleaseOutcome(report).ok, false); }
});

test('pins the actual imported positive fixture and requires every OCR page to be safely displayed', () => {
  assert.equal(packagedReleaseOutcome(sample()).ok, true);
  for (const mutate of [
    (r) => { r.fixture.source = 'different.pdf'; },
    (r) => { r.phases[0].transcript.imported[0].sha256 = 'd'.repeat(64); },
    (r) => { r.phases[0].transcript.imported[0].bytes += 1; },
    (r) => { delete r.sourceHashes[fixtureSource]; delete r.sourceHashesAfter[fixtureSource]; },
    (r) => { r.phases[1].transcript.safePageCount = 1; },
    (r) => { r.phases[0].transcript.routes[0].quality.pageCount = 3; },
  ]) { const report = sample(); mutate(report); assert.equal(packagedReleaseOutcome(report).ok, false); }
});

const runner = (await readFile('tools/portable/run-packaged-release-ipc.mjs', 'utf8')).replace(/\r\n?/gu, '\n');
const gateStart = runner.indexOf('  first.transcript = JSON.parse(await readFile(firstPath');
const gateEnd = runner.indexOf('  const workspaceId = first.transcript.workspaceId;', gateStart);
const catchStart = runner.indexOf('} catch (error) {\n  report.status');
const catchEnd = runner.indexOf('\n}\nreport.completedAt', catchStart);
assert.ok(gateStart >= 0 && gateEnd > gateStart && catchStart > gateEnd && catchEnd > catchStart);

// Execute the actual first-session gate and failure-report catch without
// starting an application, touching package contents or producing evidence.
async function firstGate(sampleReport) {
  const first = structuredClone(sampleReport.phases[0]);
  const transcript = JSON.stringify(first.transcript);
  delete first.transcript;
  const report = { ...structuredClone(sampleReport), status: 'running', failure: null, phases: [],
    cleanup: { path: 'owned-case', absent: false, nativeJournalCount: null, caseLeaseCount: null } };
  const snapshots = [];
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  const operation = new AsyncFunction('context', `const { assert, first, report, readFile, firstPath,
    persist, packagedFirstOutcome, sourceHashes, existsSync, root } = context;
    let enteredPublication = false;
    try {
      ${runner.slice(gateStart, gateEnd)}
      enteredPublication = true;
    } catch (error) {
      ${runner.slice(catchStart + '} catch (error) {'.length, catchEnd)}
    }
    await persist();
    return { enteredPublication, report };`);
  const result = await operation({ assert, first, report, firstPath: 'owned-first.json',
    readFile: async () => transcript, persist: async () => snapshots.push(structuredClone(report)),
    packagedFirstOutcome: guards.packagedFirstOutcome,
    sourceHashes: async () => report.sourceHashes, existsSync: () => true, root: 'owned-case' });
  return { ...result, snapshots, original: JSON.parse(transcript) };
}

test('a genuine imported fixture and successful two-page MinerU result may enter publication', async () => {
  const result = await firstGate(sample());
  assert.equal(result.enteredPublication, true, result.report.failure);
  assert.equal(result.report.status, 'running');
  assert.deepEqual(result.snapshots[0].phases[0].transcript, result.original);
});

const firstFailures = [
  ['FORBIDDEN business route with exit 0 and successful summary', (r) => {
    const route = r.phases[0].transcript.steps[1].response.route;
    route.status = 'failed'; route.finalEngine = null; route.errorCode = 'FORBIDDEN';
    route.attempts[0].status = 'failed'; route.attempts[0].jobId = null; route.attempts[0].errorCode = 'FORBIDDEN';
    route.quality = null;
  }, /FORBIDDEN/u],
  ['wrong actual engine', (r) => { r.phases[0].transcript.steps[1].response.route.finalEngine = 'markitdown'; }],
  ['missing actual OCR job', (r) => { r.phases[0].transcript.steps[1].response.route.attempts[0].jobId = null; }],
  ['lost actual OCR page', (r) => { r.phases[0].transcript.steps[1].response.route.quality.pageCount = 1; }],
  ['duplicate actual quality page', (r) => { r.phases[0].transcript.steps[1].response.route.quality.pages[1].page = 1; }],
  ['wrong actual imported SHA', (r) => { r.phases[0].transcript.steps[0].response.imports.documents[0].sha256 = 'd'.repeat(64); }],
  ['wrong actual imported byte count', (r) => { r.phases[0].transcript.steps[0].response.imports.documents[0].bytes += 1; }],
  ['an extra unaccounted actual route', (r) => { r.phases[0].transcript.steps.push(structuredClone(r.phases[0].transcript.steps[1])); }],
  ['failed summarized route', (r) => { r.phases[0].transcript.routes[0].status = 'failed'; }],
];
for (const [label, mutate, message = /import|OCR|route|MinerU|fixture/iu] of firstFailures) {
  test(`first gate rejects ${label} before publication and retains the original receipt`, async () => {
    const fixture = sample(); mutate(fixture);
    assert.equal(fixture.phases[0].exitCode, 0);
    assert.equal(packagedReleaseOutcome(fixture).ok, false, 'final report must enforce the same actual first receipt');
    const result = await firstGate(fixture);
    assert.equal(result.enteredPublication, false, 'business refusal must stop before the publication loop');
    assert.equal(result.report.status, 'failed'); assert.match(result.report.failure, message);
    assert.equal(result.report.cleanup.preserved, true);
    assert.equal(result.report.phases.length, 1);
    assert.deepEqual(result.report.phases[0].transcript, result.original);
    assert.deepEqual(result.snapshots[0].phases[0].transcript, result.original);
    assert.equal(result.snapshots.at(-1).status, 'failed');
  });
}
