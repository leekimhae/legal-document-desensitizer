import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

test('T02.1 real window evidence matches current sources and screenshot bytes', async () => {
  const root = new URL('../..', import.meta.url);
  const evidence = JSON.parse(await readFile(new URL('artifacts/T02.1/workspace-acceptance.json', root)));
  assert.equal(evidence.status, 'passed'); assert.equal(evidence.task, 'T02.1');
  assert.equal(evidence.storageFormat,'activation-v2');
  assert.deepEqual(Object.keys(evidence.checks).sort(), ['cancelCreatesNothing', 'createWritesRealTrees', 'narrowBridge',
    'honestBoundaryAndNoInternalPaths', 'navigationAndReload', 'collisionPreservesCase', 'reopenFromNewWindow', 'corruptionFailsSafely'].sort());
  for (const value of Object.values(evidence.checks)) assert.equal(value, true);
  for (const file of ['desktop/electron/workspace/atomic-file.ts', 'desktop/electron/workspace/layout.ts',
    'desktop/electron/workspace/workspace-store.ts', 'desktop/electron/workspace/workspace-controller.ts', 'desktop/electron/workspace/register.ts',
    'desktop/shared/workspace-contract.ts', 'desktop/shared/workspace-client.ts', 'desktop/renderer/src/WorkspacePanel.tsx',
    'desktop/electron/workspace-acceptance.ts','desktop/electron/workspace/v2-workspace.ts',
    'desktop/shared/activation-contract.ts']) assert.ok(evidence.sourceSha256[file], file);
  for (const [file, sha256] of Object.entries(evidence.sourceSha256)) {
    const bytes = (await readFile(new URL(file, root), 'utf8')).replace(/\r\n/g, '\n');
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, `${file}: stale acceptance`);
  }
  assert.deepEqual(evidence.screenshots.map((shot) => [shot.width, shot.height]), [[1366, 768], [960, 640], [1920, 1080]]);
  for (const shot of evidence.screenshots) {
    const bytes = await readFile(new URL(`artifacts/T02.1/${shot.file}`, root));
    assert.equal(bytes.readUInt32BE(16), shot.width); assert.equal(bytes.readUInt32BE(20), shot.height);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), shot.sha256);
  }
});
