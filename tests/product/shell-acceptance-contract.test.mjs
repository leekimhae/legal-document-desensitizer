import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = new URL('../..', import.meta.url);
const artifacts = process.env.SHELL_EVIDENCE_DIR ?? fileURLToPath(new URL('artifacts/T01.4-five-step', root));
const sources = [
  'desktop/renderer/src/App.tsx', 'desktop/renderer/src/main.tsx', 'desktop/renderer/src/styles.css',
  'desktop/renderer/src/shell-model.ts', 'desktop/renderer/src/status-task.ts',
  'desktop/renderer/src/StepGuide.tsx', 'desktop/renderer/src/ReleasePanel.tsx',
  'desktop/renderer/src/ArtifactRestorePanel.tsx',
  'desktop/renderer/src/StatusPanel.tsx', 'desktop/renderer/src/ErrorNotice.tsx', 'desktop/renderer/src/ipc.ts',
  'desktop/shared/ipc-client.ts', 'desktop/shared/ipc-contract.ts', 'desktop/electron/window.ts',
  'desktop/electron/shell-acceptance.ts', 'desktop/renderer/src/acceptance/error-boundary.tsx',
  'desktop/renderer/error-boundary-acceptance.html', 'desktop/electron.vite.config.ts',
  'tools/acceptance/run-shell-window.mjs', 'tools/acceptance/shell-index.js', 'package.json', 'pnpm-lock.yaml',
];

test('T01.4 real Electron journeys and screenshots match the current shell sources', async () => {
  const result = JSON.parse(await readFile(join(artifacts, 'shell-acceptance.json'), 'utf8'));
  assert.equal(result.task, 'T01.4');
  assert.equal(result.status, 'passed');
  const taskBook = await readFile(new URL('docs/产品设计与分阶段任务书.md', root), 'utf8');
  assert.match(taskBook, /\| T01\.4 \| 应用外壳 \| \*\*已完成/);
  assert.deepEqual(Object.keys(result.checks).sort(), [
    'keyboardSkipAndNavigation', 'fiveStagesAndPrerequisites', 'historyAndReload', 'unknownRouteSafe',
    'realStatusSuccess', 'runningPersistsAcrossNavigation', 'cancelReachesMain', 'timeoutReachesMain',
    'safeErrorAndRetry', 'dismissRestoresFocus', 'offlineSignalAndLocalOperation', 'transportError',
    'renderBoundaryAndRecovery', 'responsiveWindows', 'noUnexpectedRendererErrors',
  ].sort());
  for (const [check, passed] of Object.entries(result.checks)) assert.equal(passed, true, check);
  assert.deepEqual(Object.keys(result.sourceSha256).sort(), sources.toSorted());
  for (const source of sources) {
    const bytes = (await readFile(new URL(source, root), 'utf8')).replace(/\r\n/g, '\n');
    assert.equal(result.sourceSha256[source], createHash('sha256').update(bytes).digest('hex'), `${source}: stale shell evidence`);
  }
  assert.deepEqual(result.screenshots.map((shot) => shot.file), [
    'restore-1366x768.png', 'workbench-1366x768.png', 'task-running-1366x768.png', 'error-1366x768.png',
    'error-960x640.png', 'publish-1920x1080.png', 'render-error-1366x768.png',
  ]);
  for (const shot of result.screenshots) {
    const png = await readFile(join(artifacts, shot.file));
    assert.equal(png.readUInt32BE(16), shot.width);
    assert.equal(png.readUInt32BE(20), shot.height);
    assert.equal(png.length, shot.bytes);
    assert.equal(createHash('sha256').update(png).digest('hex'), shot.sha256);
  }
});
