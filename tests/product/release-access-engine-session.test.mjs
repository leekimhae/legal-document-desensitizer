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
import { NativeHostTransport } from '../../desktop/electron/sidecar/host-transport.ts';
import { createRuntimePrivacy } from './wb05-runtime-privacy.mjs';

test('Main boundary read returns canonical public pointer fields after Agent grant',
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'wb04a-access-boundary-'));
    t.after(async () => { await rm(root, { recursive: true, force: true }); });
    const internal = join(root, 'internal'), publication = join(root, 'publication');
    await mkdir(internal); await mkdir(publication);
    const store = new WorkspaceStore(internal, '0.1.0');
    const workspace = await store.create(publication, '合成授权边界');
    const { caseRoot, publishRoot } = await store.importContext(workspace.workspaceId);
    const privateValue = 'WB05_SYNTHETIC_INTERNAL_MAPPING_PRIVATE';
    const recoveredPath = join(caseRoot, '04_审计与恢复', 'recovered-mapping.json');
    await writeFile(recoveredPath, JSON.stringify({ records: [{ values: [privateValue] }] }));
    const privacy = createRuntimePrivacy({ content: [privateValue] });
    const privacyWitness = privacy.observeNativeHost(t, NativeHostTransport);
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
    privacy.checkBytes('main-agent-pointer', actual);
    assert.notDeepEqual(actual, await readFile(pointerPath));
    const { material, headingOrigin } = await runReleaseAccessMaterialJob(deps, { ...bound,
      workspaceId: workspace.workspaceId,
      path: `versions/${releaseId}/documents/${documentId}.md`,
    }, signal);
    assert.equal(material.path, `documents/${documentId}.md`);
    assert.equal(material.digest, createHash('sha256')
      .update(Buffer.from(safeMarkdown)).digest('hex'));
    assert.equal(material.heading, '合成标题');
    assert.equal(headingOrigin, 'markdown');
    assert.deepEqual(material.paragraphs, ['合成安全正文']);
    privacy.checkValue('main-agent-material', material);
    await assert.rejects(runReleaseAccessMaterialJob(deps, { ...bound,
      workspaceId: workspace.workspaceId, path: '../04_审计与恢复/recovered-mapping.json' }, signal), error => {
      privacy.checkValue('main-agent-internal-refusal', error);
      return /^PATH_/u.test(error.code);
    });
    const cancelled = new AbortController(); cancelled.abort();
    await assert.rejects(issueReleaseAccessBinding(deps, workspace.workspaceId, cancelled.signal), error => {
      privacy.checkValue('main-agent-cancel', error); return error.code === 'CANCELLED';
    });
    assert.ok((await readFile(recoveredPath)).includes(Buffer.from(privateValue)));
    assert.equal(privacyWitness.hostCount, 1); assert.equal(privacyWitness.secretSends, 0);
    privacyWitness.check();
    await privacy.checkTree('case-metadata', caseRoot, { allowContentPaths: [recoveredPath] });
    await privacy.checkTree('publication', publishRoot);
    await privacy.checkTree('runtime-recovery', deps.recoveryRoot);
    privacy.emitReport();
  });
