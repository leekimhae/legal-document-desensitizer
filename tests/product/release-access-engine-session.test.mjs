import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { issueReleaseAccessBinding, readReleaseBoundary,
  runReleaseAccessMaterialJob }
  from '../../desktop/electron/release/release-access-engine-session.ts';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { seedSyntheticAgentRelease } from '../../tools/acceptance/synthetic-agent-release.mjs';

test('Main boundary read returns canonical public pointer fields after Agent grant',
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'wb04a-access-boundary-'));
    t.after(async () => { await rm(root, { recursive: true, force: true }); });
    const internal = join(root, 'internal'), publication = join(root, 'publication');
    await mkdir(internal); await mkdir(publication);
    const store = new WorkspaceStore(internal, '0.1.0');
    const workspace = await store.create(publication, '合成授权边界');
    const { publishRoot } = await store.importContext(workspace.workspaceId);
    const releaseId = randomUUID(), documentId = randomUUID();
    const safeMarkdown = '# 合成标题\n\n合成安全正文\n';
    const { manifestSha256 } = await seedSyntheticAgentRelease(
      join(publishRoot, 'versions', releaseId), releaseId,
      { [`documents/${documentId}.md`]: safeMarkdown });
    const pointerPath = join(publishRoot, 'current.json');
    const pointer = { schemaVersion: 1, releaseId, manifestSha256 };
    await writeFile(pointerPath, JSON.stringify(pointer, null, 2) + '\n');
    const deps = { store, installRoot: resolve('.'), recoveryRoot: join(root, 'recovery') };
    const signal = new AbortController().signal;
    const bound = await issueReleaseAccessBinding(deps, workspace.workspaceId, signal);
    assert.deepEqual(bound, { releaseId, manifestSha256 });
    const actual = await readReleaseBoundary(deps, { ...bound,
      workspaceId: workspace.workspaceId, path: 'current.json' }, signal);
    const expected = Buffer.from(JSON.stringify(pointer) + '\n');
    assert.deepEqual(actual, expected);
    assert.notDeepEqual(actual, await readFile(pointerPath));
    const material = await runReleaseAccessMaterialJob(deps, { ...bound,
      workspaceId: workspace.workspaceId,
      path: `versions/${releaseId}/documents/${documentId}.md`,
    }, signal);
    assert.equal(material.path, `documents/${documentId}.md`);
    assert.equal(material.digest, createHash('sha256')
      .update(Buffer.from(safeMarkdown)).digest('hex'));
  });
