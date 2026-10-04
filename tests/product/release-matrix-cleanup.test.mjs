import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { adoptionMatrixIds, adoptionMatrixOutcome, adoptionMatrixSources }
  from '../../tools/acceptance/release-adoption-matrix-report.mjs';
import { cancelMatrixOutcome } from '../../tools/acceptance/release-cancel-matrix-report.mjs';
import { finishReleaseMatrix } from '../../tools/acceptance/release-matrix-cleanup.mjs';

const digest = 'a'.repeat(64), external = 'b'.repeat(64);
const releaseId = '11111111-2222-4333-8444-555555555555';
import { good as cancel } from '../fixtures/WB-04/cancel-matrix-report.mjs';
const adoption = () => {
  const sourceHashes = Object.fromEntries(adoptionMatrixSources.map((path) => [path, digest]));
  return { status: 'passed', failure: null, releaseId, sourceHashes, compiledSha256: digest,
    sourceHashesAfter: { ...sourceHashes }, cleanup: { absent: true, nativeJournalCount: 0 },
    phases: [{ phase: 'prepare', pid: 100, exitCode: 0, signal: null, timedOut: false,
      reviewedCasePrepared: true }, { phase: 'matrix', pid: 200, exitCode: 0, signal: null, timedOut: false }],
    positive: { pointerRepaired: true, statusCurrentId: releaseId, actions: [`repaired-pointer:${releaseId}`] },
    rows: adoptionMatrixIds.map((id) => ({ id, mutation: { changedFiles: 1 }, nativeJournalCount: 0,
      response: { ok: false, error: { code: ['decision', 'policy', 'safe-image'].includes(id)
        ? 'SENSITIVE_RELEASE_PLAN_STALE' : id === 'pointer'
          ? 'SENSITIVE_PUBLISH_POINTER_DRIFT' : 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT',
      ...(id === 'safe-image' ? { blockers: ['IMAGE_STALE'] } : {}) } },
      candidate: { present: true, before: digest, after: digest },
      pointer: { before: digest, after: id === 'pointer' ? external : digest,
        externalWrites: id === 'pointer' ? 1 : 0, ...(id === 'pointer' ? { external } : {}) } })) };
};
// Execute the real runner's finalization against owned temporary files without
// importing its Electron/build/Native entry point or producing matrix evidence.
async function finalize(t, name, fixture, setup = async () => {}) {
  const repo = await mkdtemp(join(tmpdir(), 'wb04a-matrix-finalize-'));
  t.after(() => {
    assert.match(relative(tmpdir(), repo), /^wb04a-matrix-finalize-[A-Za-z0-9]+$/u);
    return rm(repo, { recursive: true, force: true });
  });
  const root = await mkdtemp(join(repo, '.wb04a-release-'));
  await writeFile(join(root, 'saved.json'), 'failed matrix evidence');
  const bundle = join(repo, 'owned-bundle.mjs'); await writeFile(bundle, 'owned test bundle');
  await setup(root, bundle);
  const path = resolve(`tools/acceptance/run-release-${name}-matrix.mjs`);
  const source = (await readFile(path, 'utf8')).replace(/\r\n?/gu, '\n');
  assert.ok(source.includes("'tools/acceptance/release-matrix-cleanup.mjs'"),
    'matrix evidence must bind the cleanup helper source');
  const start = source.indexOf('  after = await hashes().catch(() => null);');
  const close = source.indexOf('\n}\nconst report = ', start);
  const end = source.indexOf('const reportPath = ', close);
  assert.ok(start >= 0 && close > start && end > close, 'runner finalization boundaries');
  const imports = {};
  for (const match of source.matchAll(/import \{ (finishRelease\w+) \} from '(\.\/[^']+)';/gu)) {
    imports[match[1]] = (await import(new URL(match[2], pathToFileURL(path))))[match[1]];
  }
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  const operation = new AsyncFunction('context', `const { assert, existsSync, lstat, rm, join, relative,
    repo, root, bundle, phases, matrix, rows, engineContract, runtime, seed, firstPublicationRows, before, compiledSha256,
    hashes, runId, startedAt, adoptionMatrixOutcome, cancelMatrixOutcome, ...cleanupImports } = context;
    const { finishReleaseWindow, finishReleaseMatrix } = cleanupImports;
    let failure = null, absent = false, nativeJournalCount = null, after = null,
      caseLeaseCount = null, preserved = true;
    ${source.slice(start, close)}
    ${source.slice(close + 3, end)}
    return report;`);
  const report = await operation({ assert, existsSync, lstat, rm, join, relative,
    repo, root, bundle, phases: fixture.phases, matrix: fixture, rows: fixture.rows,
    engineContract: fixture.engineContract, runtime: fixture.runtime, seed: fixture.seed, firstPublicationRows: fixture.firstPublicationRows, before: fixture.sourceHashes,
    compiledSha256: fixture.compiledSha256, hashes: async () => fixture.sourceHashesAfter,
    runId: releaseId, startedAt: new Date().toISOString(), adoptionMatrixOutcome, cancelMatrixOutcome,
    ...imports });
  return { report, root };
}

for (const [name, create, outcome] of [['adoption', adoption, adoptionMatrixOutcome],
  ['cancel', cancel, cancelMatrixOutcome]]) {
  test(`${name}: a complete passing report removes its owner tree`, async (t) => {
    const fixture = create(); assert.equal(outcome(fixture).ok, true);
    const { report, root } = await finalize(t, name, fixture);
    assert.equal(report.status, 'passed', report.failure);
    assert.equal(outcome(report).ok, true);
    assert.equal(existsSync(root), false);
  });
  test(`${name}: owned bundle cleanup failure preserves the passing case evidence`, async (t) => {
    const { report, root } = await finalize(t, name, create(), async (_root, bundle) => {
      await rm(bundle); await mkdir(bundle);
    });
    assert.equal(report.status, 'failed'); assert.match(report.failure, /bundle cleanup/u);
    assert.equal(report.cleanup.absent, false);
    assert.equal(await readFile(join(root, 'saved.json'), 'utf8'), 'failed matrix evidence');
  });
  const cases = name === 'adoption' ? [
    ['wrong named refusal', (r) => { r.rows[3].response.error.code = 'UNEXPECTED'; }],
    ['changed pointer', (r) => { r.rows[0].pointer.after = external; }],
    ['failed positive adoption', (r) => { r.positive.pointerRepaired = false; }],
    ['changed source binding', (r) => { r.sourceHashesAfter[adoptionMatrixSources[0]] = external; }],
  ] : [
    ['wrong cancellation refusal', (r) => { r.rows[3].response.error.code = 'CANCELLED'; }],
    ['wrong restart pointer', (r) => { r.rows[5].restart.status.current = null; }],
    ['unfinished task state', (r) => { r.rows[0].discard.after.stagingCount = 1; }],
    ['changed source binding', (r) => { r.sourceHashesAfter.product = external; }],
  ];
  for (const [label, mutate] of cases) {
    test(`${name}: exit 0 with ${label} preserves the failed matrix`, async (t) => {
      const fixture = create(); mutate(fixture);
      assert.equal(fixture.phases.every((phase) => phase.exitCode === 0), true);
      assert.equal(outcome(fixture).ok, false);
      const { report, root } = await finalize(t, name, fixture);
      assert.equal(report.status, 'failed');
      assert.equal(report.cleanup.absent, false, 'failed matrix owner tree must remain');
      assert.equal(await readFile(join(root, 'saved.json'), 'utf8'), 'failed matrix evidence');
    });
  }
  for (const [label, journalPath, pattern] of [
    ['Native recovery', 'recovery/owned-job.sidecar.json', /Native recovery is incomplete/u],
    ['case lease', 'internal/00000000-0000-4000-8000-000000000001/04_审计与恢复/.path-lease.json', /case permission recovery/u],
  ]) {
    test(`${name}: ${label} guard preserves the otherwise passing matrix`, async (t) => {
      const { report, root } = await finalize(t, name, create(), async (path) => {
        const journal = join(path, journalPath);
        await mkdir(join(journal, '..'), { recursive: true }); await writeFile(journal, 'unfinished recovery');
      });
      assert.equal(report.status, 'failed'); assert.match(report.failure, pattern);
      assert.equal(await readFile(join(root, journalPath), 'utf8'), 'unfinished recovery');
    });
  }
}

test('pre-removal assessment receives measured cleanup facts and the existing failure', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'wb04a-matrix-facts-'));
  t.after(() => {
    assert.match(relative(tmpdir(), root), /^wb04a-matrix-facts-[A-Za-z0-9]+$/u);
    return rm(root, { recursive: true, force: true });
  });
  const audit = join(root, 'internal/00000000-0000-4000-8000-000000000001/04_审计与恢复');
  await mkdir(audit, { recursive: true }); await writeFile(join(audit, '.path-lease.json'), 'unfinished recovery');
  const report = { status: 'failed', failure: 'driver failed',
    cleanup: { absent: false, nativeJournalCount: 99, caseLeaseCount: 99 } };
  const result = await finishReleaseMatrix(root, report, (snapshot) => {
    assert.equal(existsSync(root), true);
    assert.equal(snapshot.status, 'failed'); assert.equal(snapshot.failure, 'driver failed');
    assert.equal(snapshot.cleanup.nativeJournalCount, 0);
    assert.equal(snapshot.cleanup.caseLeaseCount, 1);
    assert.equal(snapshot.cleanup.preserved, true);
    assert.equal(snapshot.cleanup.absent, true);
    return { ok: false, message: 'driver failed' };
  });
  assert.equal(result.cleanup.preserved, true); assert.equal(result.cleanup.caseLeaseCount, 1);
  assert.equal(report.cleanup.nativeJournalCount, 99);
});
