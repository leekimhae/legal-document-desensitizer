import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

test('T02.2 real Electron import evidence binds the implementation and three screenshots', async () => {
  const root = new URL('../..', import.meta.url);
  const evidence = JSON.parse(await readFile(new URL('artifacts/T02.2/import-acceptance.json', root)));
  assert.equal(evidence.task, 'T02.2'); assert.equal(evidence.status, 'passed'); assert.ok(evidence.runId);
  assert.equal(evidence.storageFormat,'activation-v2');
  assert.deepEqual(Object.keys(evidence.checks).sort(), ['narrowImportBridge', 'keyboardFileImport', 'originalUnchangedAndReadonlyCopy',
    'sha256SourceReceipt', 'cancelPreservesRecords', 'folderRejectsLinksAndDisguisedFiles', 'sameNamesPreserved', 'traversalRejected',
    'publishAreaEmpty', 'reopenRestoresVerifiedRecords', 'laterStagesUnavailable', 'busyWorkspaceCanRetry', 'tamperedCopyInvalidatesWorkspace'].sort());
  for (const value of Object.values(evidence.checks)) assert.equal(value, true);
  for (const file of ['desktop/electron/import/source-path.ts', 'desktop/electron/import/source-copy.ts', 'desktop/electron/import/file-kind.ts',
    'desktop/electron/import/import-store.ts', 'desktop/electron/import/collect-sources.ts', 'desktop/shared/import-contract.ts',
    'desktop/renderer/src/ImportPanel.tsx', 'desktop/electron/workspace/register.ts',
    'desktop/electron/workspace/v2-workspace.ts','desktop/shared/activation-contract.ts']) assert.ok(evidence.sourceSha256[file], file);
  for (const [file, sha256] of Object.entries(evidence.sourceSha256)) {
    const bytes = (await readFile(new URL(file, root), 'utf8')).replace(/\r\n/g, '\n');
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, `${file}: stale acceptance`);
  }
  assert.deepEqual(evidence.screenshots.map((shot) => [shot.file, shot.width, shot.height]), [
    ['import-1366x768.png', 1366, 768], ['rejections-960x640.png', 960, 640], ['reopened-1920x1080.png', 1920, 1080]]);
  for (const shot of evidence.screenshots) {
    const bytes = await readFile(new URL(`artifacts/T02.2/${shot.file}`, root));
    assert.equal(bytes.readUInt32BE(16), shot.width); assert.equal(bytes.readUInt32BE(20), shot.height);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), shot.sha256);
  }
});
