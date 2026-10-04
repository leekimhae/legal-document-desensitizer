import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { publicationLogPaths, publisherPaths } from '../../desktop/electron/paths/publisher-paths.ts';
import { runReleaseRecoverJob } from '../../desktop/electron/release/release-recover-engine-session.ts';
import { runReleaseRollbackJob } from '../../desktop/electron/release/release-rollback-engine-session.ts';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { seedSyntheticAgentRelease } from '../../tools/acceptance/synthetic-agent-release.mjs';
import { recoverCaseEngineTestJobs } from './fixtures/case-engine-recovery.mjs';

const installRoot = resolve('.');

async function cleanupTestRoot(root, store) {
  const tempRoot = await realpath(tmpdir());
  assert.match(basename(root), /^wb04a-(?:rollback-job|adopt-witness|recover-job|adopt-job)-/u);
  assert.equal(await realpath(root), join(tempRoot, basename(root)), 'cleanup must stay inside its owned temporary root');
  recoverCaseEngineTestJobs(installRoot, join(root, 'recovery'));
  if (store) await store.recover();
  assert.equal(await realpath(root), join(tempRoot, basename(root)));
  await rm(root, { recursive: true, force: true });
  await assert.rejects(stat(root), error => error.code === 'ENOENT');
}

test('real isolated history repair handles ledger.next and preserves later rollback membership',
  { timeout: 360_000 }, async t => {
    const root = await mkdtemp(join(tmpdir(), 'wb04a-rollback-job-'));
    const internal = join(root, 'internal'), publication = join(root, 'publication');
    const recoveryRoot = join(root, 'recovery');
    await mkdir(internal); await mkdir(publication);
    const store = new WorkspaceStore(internal, '0.1.0');
    t.after(async () => cleanupTestRoot(root, store));
    const workspace = await store.create(publication, '合成已生效历史中断双版本');
    const publishRoot = join(publication, '02_Agent脱敏材料');
    const priorId = randomUUID(), appliedId = randomUUID();
    const prior = await seedSyntheticAgentRelease(join(publishRoot, 'versions', priorId), priorId);
    const applied = await seedSyntheticAgentRelease(join(publishRoot, 'versions', appliedId), appliedId);
    const pointer = Buffer.from(JSON.stringify({ schemaVersion: 1, releaseId: appliedId,
      manifestSha256: applied.manifestSha256 }) + '\n');
    await writeFile(join(publishRoot, 'current.json'), pointer);
    const { ledger } = await publicationLogPaths(publishRoot);
    await writeFile(ledger, JSON.stringify({ schemaVersion: 1, releaseVersion: 'atomic-release-v1',
      entries: [{ kind: 'published', releaseId: priorId, previousReleaseId: null,
        manifestDigest: prior.manifestSha256 }] }) + '\n');
    await writeFile(ledger + '.next', 'synthetic interrupted ledger append');
    const sha = bytes => createHash('sha256').update(bytes).digest('hex');
    const receipt = await runReleaseRecoverJob({ store, installRoot, recoveryRoot },
      { workspaceId: workspace.workspaceId, adopt: false, publishedWitness: {
        releaseId: appliedId, manifestSha256: applied.manifestSha256,
        expectedPointerSha256: sha(pointer), previousReleaseId: priorId } }, new AbortController().signal);
    assert.equal(receipt.pointerRepaired, false);
    assert.equal(receipt.current.releaseId, appliedId);
    assert.ok(receipt.actions.includes(`recorded-publication:${appliedId}`));
    assert.ok(receipt.actions.includes('removed-stray:.CaseRedactor.release-ledger.json.next'));
    assert.deepEqual(await readFile(join(publishRoot, 'current.json')), pointer);
    assert.equal((await readdir(dirname(ledger))).includes(ledger.split(/[\\/]/u).at(-1) + '.next'), false);
    const history = JSON.parse(await readFile(ledger, 'utf8'));
    assert.deepEqual(history.entries.map(entry => entry.releaseId), [priorId, appliedId]);
    assert.equal(history.entries[1].previousReleaseId, priorId);
    const previous = await runReleaseRollbackJob({ store, installRoot, recoveryRoot },
      { workspaceId: workspace.workspaceId, releaseId: priorId }, new AbortController().signal);
    assert.equal(previous.current.releaseId, priorId);
    const returned = await runReleaseRollbackJob({ store, installRoot, recoveryRoot },
      { workspaceId: workspace.workspaceId, releaseId: appliedId }, new AbortController().signal);
    assert.equal(returned.current.releaseId, appliedId);
    assert.deepEqual(await readFile(join(publishRoot, 'versions', priorId, 'manifest.json')), prior.manifest);
    assert.deepEqual(await readFile(join(publishRoot, 'versions', appliedId, 'manifest.json')), applied.manifest);
    assert.deepEqual(await readdir(recoveryRoot), []);
    await writeFile(resolve('artifacts/WB-04/history-current-native-dual-version-20261001.json'),
      JSON.stringify({ scope: 'actual Native/AppContainer recovery and rollback; synthetic interrupted fixture',
        observedAt: new Date().toISOString(), workspaceId: workspace.workspaceId,
        priorId, appliedId, receipt, previous, returned, history,
        nativeJournalCount: 0, pointerPreservedDuringRepair: true, status: 'passed' }, null, 2) + '\n');
  });

for (const protectedVersion of [false, true]) {
  test(`real isolated discard preserves both ${protectedVersion ? 'protected' : 'inheriting'} formed versions`,
    { timeout: 180_000 }, async (t) => {
      // The shared protected-version fixture accepts this owned temporary prefix.
      const root = await mkdtemp(join(tmpdir(), 'wb04a-rollback-job-'));
      const internal = join(root, 'internal'), publication = join(root, 'publication');
      const recoveryRoot = join(root, 'recovery');
      await mkdir(internal); await mkdir(publication);
      const store = new WorkspaceStore(internal, '0.1.0');
      t.after(async () => cleanupTestRoot(root, store));
      const workspace = await store.create(publication, '合成双版本丢弃对照');
      const publishRoot = join(publication, '02_Agent脱敏材料');
      const ids = [randomUUID(), randomUUID()].sort();
      const versions = new Map();
      const protections = [];
      for (const id of ids) {
        const version = join(publishRoot, 'versions', id);
        if (protectedVersion) {
          await mkdir(version, { recursive: true });
          const protection = spawnSync('pwsh.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass',
            '-File', resolve('tests/fixtures/protect-release-version.ps1'), '-Version', version],
          { encoding: 'utf8', windowsHide: true, timeout: 30_000 });
          assert.equal(protection.status, 0, protection.stdout + protection.stderr);
          protections.push(protection.stdout.trim());
        }
        await seedSyntheticAgentRelease(version, id);
        versions.set(id, await Promise.all(['manifest.json', 'safety-report.json', '案件材料索引.md']
          .map(async (name) => [name, await readFile(join(version, name))])));
      }
      const pointer = join(publishRoot, 'current.json'), before = await readFile(pointer);
      let receipt, failure;
      try {
        receipt = await runReleaseRecoverJob({ store, installRoot, recoveryRoot },
          { workspaceId: workspace.workspaceId, adopt: false }, new AbortController().signal);
      } catch (error) { failure = error; }
      const unchanged = [];
      for (const [id, files] of versions) for (const [name, bytes] of files) {
        const after = await readFile(join(publishRoot, 'versions', id, name));
        unchanged.push({ id, name, unchanged: after.equals(bytes) });
      }
      await mkdir(resolve('artifacts/WB-04'), { recursive: true });
      await writeFile(resolve(`artifacts/WB-04/discard-minimal-${protectedVersion ? 'protected' : 'inheriting'}.json`),
        JSON.stringify({ observedAt: new Date().toISOString(), protectedVersion, protections,
          pointerUnchanged: (await readFile(pointer)).equals(before), unchanged,
          versions: await readdir(join(publishRoot, 'versions')),
          nativeJournalCount: (await readdir(recoveryRoot)).length,
          receipt, error: failure ? { code: failure.code, message: failure.message } : null }, null, 2) + '\n');
      assert.deepEqual(await readFile(pointer), before);
      assert.ok(unchanged.every((file) => file.unchanged));
      assert.deepEqual(await readdir(join(publishRoot, 'versions')), ids);
      assert.deepEqual(await readdir(recoveryRoot), []);
      if (failure) throw failure;
      assert.equal(receipt.pointerRepaired, false);
      assert.equal(receipt.current, null);
      assert.deepEqual(receipt.unreferenced.sort(), ids);
    });
}

test('real isolated adoption refuses the wrong manifest witness with no pointer or candidate write',
  { timeout: 120_000 }, async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'wb04a-adopt-witness-'));
    const internal = join(root, 'internal'), publication = join(root, 'publication');
    const recoveryRoot = join(root, 'recovery');
    await mkdir(internal); await mkdir(publication);
    const store = new WorkspaceStore(internal, '0.1.0');
    t.after(async () => cleanupTestRoot(root, store));
    const workspace = await store.create(publication, '合成认领见证反例');
    const publishRoot = join(publication, '02_Agent脱敏材料'), releaseId = randomUUID();
    const version = join(publishRoot, 'versions', releaseId);
    await seedSyntheticAgentRelease(version, releaseId);
    const pointer = join(publishRoot, 'current.json'), before = await readFile(pointer);
    const names = ['manifest.json', 'safety-report.json', '案件材料索引.md'];
    const initial = await Promise.all(names.map(async (name) => [name, await readFile(join(version, name))]));
    await assert.rejects(runReleaseRecoverJob({ store, installRoot, recoveryRoot },
      { workspaceId: workspace.workspaceId, adopt: true, releaseId,
        expectedPointerSha256: createHash('sha256').update(before).digest('hex'),
        expectedManifestSha256: '0'.repeat(64) }, new AbortController().signal),
    (error) => error.code === 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
    assert.deepEqual(await readFile(pointer), before);
    assert.deepEqual(await readdir(join(publishRoot, 'versions')), [releaseId]);
    for (const [name, bytes] of initial) assert.deepEqual(await readFile(join(version, name)), bytes);
    assert.deepEqual(await readdir(recoveryRoot), []);
  });

test('real isolated recovery discards only its named old staging and next file',
  { timeout: 120_000 }, async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'wb04a-recover-job-'));
    let store;
    t.after(async () => cleanupTestRoot(root, store));
    const internal = join(root, 'internal');
    const publication = join(root, 'publication');
    await mkdir(internal); await mkdir(publication);
    store = new WorkspaceStore(internal, '0.1.0');
    const workspace = await store.create(publication, '合成恢复作业');
    const publishRoot = join(publication, '02_Agent脱敏材料');
    const names = await publisherPaths(publishRoot, randomUUID(), randomUUID());
    const unrelated = join(publication, 'private.txt');
    await mkdir(names.staging);
    await writeFile(join(names.staging, 'part.txt'), 'synthetic unfinished bytes');
    await writeFile(names.journalNext, 'synthetic half-written journal');
    await writeFile(unrelated, 'unchanged');

    const receipt = await runReleaseRecoverJob({ store, installRoot,
      recoveryRoot: join(root, 'recovery') },
      { workspaceId: workspace.workspaceId, adopt: false },
      new AbortController().signal);
    assert.equal(receipt.pointerRepaired, false);
    assert.equal(receipt.current, null);
    assert.ok(receipt.actions.some((action) => action.startsWith('removed-staging:')));
    assert.ok(receipt.actions.some((action) => action.startsWith('removed-stray:')));
    assert.equal(await readFile(unrelated, 'utf8'), 'unchanged');
    assert.deepEqual((await readdir(publication)).filter((name) =>
      name.startsWith('.CaseRedactor.publish-staging-') || name.endsWith('.next')), []);
  });

test('real isolated recovery adopts the exact unclaimed candidate behind a pointer witness',
  { timeout: 120_000 }, async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'wb04a-adopt-job-'));
    let store;
    t.after(async () => cleanupTestRoot(root, store));
    const internal = join(root, 'internal');
    const publication = join(root, 'publication');
    await mkdir(internal); await mkdir(publication);
    store = new WorkspaceStore(internal, '0.1.0');
    const workspace = await store.create(publication, '合成认领作业');
    const publishRoot = join(publication, '02_Agent脱敏材料');
    const releaseId = randomUUID();
    const { manifestSha256 } = await seedSyntheticAgentRelease(
      join(publishRoot, 'versions', releaseId), releaseId);
    const pointerPath = join(publishRoot, 'current.json');
    const initial = await readFile(pointerPath);
    const expectedPointerSha256 = createHash('sha256').update(initial).digest('hex');
    const unrelated = join(publication, 'private.txt');
    await writeFile(unrelated, 'unchanged');

    const receipt = await runReleaseRecoverJob({ store, installRoot,
      recoveryRoot: join(root, 'recovery') },
    { workspaceId: workspace.workspaceId, adopt: true, releaseId,
      expectedPointerSha256, expectedManifestSha256: manifestSha256 }, new AbortController().signal);
    assert.equal(receipt.pointerRepaired, true);
    assert.equal(receipt.current?.releaseId, releaseId);
    assert.ok(receipt.actions.includes(`repaired-pointer:${releaseId}`));
    assert.deepEqual(JSON.parse(await readFile(pointerPath, 'utf8')),
      { schemaVersion: 1, releaseId, manifestSha256 });
    assert.equal(await readFile(unrelated, 'utf8'), 'unchanged');
  });
