import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = new URL('../..', import.meta.url);
const requiredSources = [
  'desktop/shared/ipc-contract.ts', 'desktop/shared/ipc-client.ts', 'desktop/shared/sidecar-contract.ts',
  'desktop/electron/ipc/dispatcher.ts', 'desktop/electron/ipc/register.ts', 'desktop/electron/ipc/sender.ts',
  'desktop/electron/ipc/sidecar-codec.ts', 'desktop/electron/preload.ts', 'desktop/electron/window.ts',
  'desktop/electron/ipc-acceptance.ts', 'desktop/electron/ipc-acceptance-preload.ts',
  'desktop/electron.vite.config.ts', 'tools/acceptance/run-ipc-window.mjs', 'tools/acceptance/ipc-index.js',
  'tools/ipc/export-schemas.mjs', 'package.json', 'pnpm-lock.yaml',
];

test('IPC acceptance is bound to current sources and real production bridge behavior', async () => {
  const result = JSON.parse(await readFile(new URL('artifacts/T01.3/ipc-acceptance.json', root), 'utf8'));
  assert.equal(result.task, 'T01.3');
  assert.equal(result.status, 'passed');
  assert.deepEqual(Object.keys(result.checks).sort(), [
    'narrowProductionBridge', 'nodeGlobalsUnavailable', 'statusRoundTrip', 'preloadRejectsInvalidInput',
    'replayRejected', 'blockedNavigationPreservesReplayGuard', 'invalidOutputAndExceptionSanitized',
    'cancellationAndAcknowledgement', 'mainDeadline', 'abortReachedHandler',
    'crossWindowCancellationRejected', 'reloadCancelsPendingWork', 'mainRejectsRawInvalidRequests',
    'untrustedDocumentRejected', 'destroyCancelsPendingWork',
  ].sort());
  for (const [check, passed] of Object.entries(result.checks)) assert.equal(passed, true, check);
  assert.deepEqual(Object.keys(result.sourceSha256).sort(), requiredSources.toSorted());
  for (const source of requiredSources) {
    const bytes = (await readFile(new URL(source, root), 'utf8')).replace(/\r\n/g, '\n');
    assert.equal(result.sourceSha256[source], createHash('sha256').update(bytes).digest('hex'), `${source} evidence is stale`);
  }
  const png = await readFile(new URL('artifacts/T01.3/workbench-1366x768.png', root));
  assert.equal(png.readUInt32BE(16), 1366);
  assert.equal(png.readUInt32BE(20), 768);
  assert.equal(result.screenshot.sha256, createHash('sha256').update(png).digest('hex'));
  assert.equal(result.screenshot.bytes, png.length);
});

test('exported JSON Schemas match their executable runtime contracts', () => {
  const check = spawnSync(process.execPath, ['tools/ipc/export-schemas.mjs', '--check'], {
    cwd: fileURLToPath(root), encoding: 'utf8', windowsHide: true,
  });
  assert.equal(check.status, 0, check.stderr || check.stdout);
});
