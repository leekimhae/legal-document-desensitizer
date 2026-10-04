import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { publicationLogPaths } from '../../desktop/electron/paths/publisher-paths.ts';
import { runReleaseRollbackJob } from '../../desktop/electron/release/release-rollback-engine-session.ts';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { seedSyntheticAgentRelease } from '../../tools/acceptance/synthetic-agent-release.mjs';
import { recoverCaseEngineTestJobs } from './fixtures/case-engine-recovery.mjs';

for (const protectedVersion of [false, true]) {
test(`real isolated rollback switches to a previously published ${protectedVersion ? 'protected' : 'inheriting'} version`,
  { timeout: 120_000 }, async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'wb04a-rollback-job-'));
    const recoveryRoot = join(root, 'recovery');
    const internal = join(root, 'internal');
    const publication = join(root, 'publication');
    await mkdir(internal); await mkdir(publication);
    const store = new WorkspaceStore(internal, '0.1.0');
    t.after(async () => {
      recoverCaseEngineTestJobs(resolve('.'), recoveryRoot);
      await store.recover();
      await rm(root, { recursive: true, force: true });
    });
    const workspace = await store.create(publication, '合成回退作业');
    const publishRoot = join(publication, '02_Agent脱敏材料');
    const first = randomUUID(), second = randomUUID();
    const version = (id) => join(publishRoot, 'versions', id);
    const protections = [];
    if (protectedVersion) for (const id of [first, second]) {
      await mkdir(version(id), { recursive: true });
      const protection = spawnSync('pwsh.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass',
        '-File', resolve('tests/fixtures/protect-release-version.ps1'), '-Version', version(id)],
      { encoding: 'utf8', windowsHide: true, timeout: 30_000 });
      assert.equal(protection.status, 0, protection.stdout + protection.stderr);
      protections.push(protection.stdout.trim());
    }
    const old = await seedSyntheticAgentRelease(version(first), first);
    const current = await seedSyntheticAgentRelease(version(second), second);
    const pointer = (id, manifestSha256) => JSON.stringify({ schemaVersion: 1,
      releaseId: id, manifestSha256 }) + '\n';
    await writeFile(join(publishRoot, 'current.json'), pointer(second, current.manifestSha256));
    const { ledger } = await publicationLogPaths(publishRoot);
    await writeFile(ledger, JSON.stringify({ schemaVersion: 1,
      releaseVersion: 'atomic-release-v1', entries: [
        { kind: 'published', releaseId: first, previousReleaseId: null,
          manifestDigest: old.manifestSha256 },
        { kind: 'published', releaseId: second, previousReleaseId: first,
          manifestDigest: current.manifestSha256 },
      ] }) + '\n');
    const unrelated = join(publication, 'private.txt');
    await writeFile(unrelated, 'unchanged');

    const ownerProbe = spawnSync(resolve('.runtime/python/python.exe'), ['-c',
      'import json,sys; from pathlib import Path; sys.path.insert(0,str(Path.cwd())); from desensitizer_core.publish.atomic_release import _verify_version; print(json.dumps([_verify_version(sys.argv[1],v) for v in sys.argv[2:]]))',
      publishRoot, first, second], { cwd: resolve('python-core'), encoding: 'utf8', windowsHide: true });
    assert.equal(ownerProbe.status, 0, ownerProbe.stderr);
    assert.deepEqual(JSON.parse(ownerProbe.stdout), [[old.manifestSha256, null], [current.manifestSha256, null]]);
    let result, failure;
    try {
      result = await runReleaseRollbackJob({ store, installRoot: resolve('.'), recoveryRoot },
        { workspaceId: workspace.workspaceId, releaseId: first }, new AbortController().signal);
    } catch (error) { failure = error; }
    await mkdir(resolve('artifacts/WB-04'), { recursive: true });
    await writeFile(resolve(`artifacts/WB-04/rollback-minimal-${protectedVersion ? 'protected' : 'inheriting'}.json`),
      JSON.stringify({ observedAt: new Date().toISOString(), root, protectedVersion,
        protections, ownerVerification: JSON.parse(ownerProbe.stdout),
        ledger: JSON.parse(await readFile(ledger, 'utf8')),
        versions: await readdir(join(publishRoot, 'versions')),
        current: JSON.parse(await readFile(join(publishRoot, 'current.json'), 'utf8')),
        result, error: failure ? { code: failure.code, message: failure.message } : null }, null, 2) + '\n');
    if (failure) throw failure;
    assert.equal(result.current.releaseId, first);
    assert.equal(result.previousReleaseId, second);
    assert.deepEqual(JSON.parse(await readFile(join(publishRoot, 'current.json'), 'utf8')),
      { schemaVersion: 1, releaseId: first, manifestSha256: old.manifestSha256 });
    assert.equal(await readFile(unrelated, 'utf8'), 'unchanged');
  });
}
