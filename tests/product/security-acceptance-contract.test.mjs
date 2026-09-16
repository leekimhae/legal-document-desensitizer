import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const artifactRoot = join(repoRoot, 'artifacts', 'T01.2');
const evidenceSources = [
  'desktop/electron/security.ts',
  'desktop/electron/window.ts',
  'desktop/electron/security-acceptance.ts',
  'desktop/electron/security-acceptance-preload.ts',
  'desktop/electron.vite.config.ts',
  'tools/acceptance/run-security-window.mjs',
  'tools/acceptance/security-index.js',
  'package.json',
];

test('T01.2 records real default-deny Electron behavior without machine-local paths', async () => {
  const result = JSON.parse(
    await readFile(join(artifactRoot, 'security-acceptance.json'), 'utf8'),
  );

  assert.equal(result.status, 'passed');
  assert.equal(result.workbenchVisible, true);
  assert.deepEqual(result.rendererSecurity, {
    contextIsolated: true,
    sandboxed: true,
    processType: 'undefined',
    requireType: 'undefined',
  });
  assert.deepEqual(result.windowOpen, {
    returnedNull: true,
    windowsBefore: 1,
    windowsAfter: 1,
    blocked: true,
  });
  assert.deepEqual(result.navigation, {
    attemptedProtocol: 'file:',
    attemptedQuery: '?security-acceptance-navigation=blocked',
    finalUrlUnchanged: true,
    blocked: true,
  });
  assert.deepEqual(result.frameNavigation, {
    attemptedProtocol: 'file:',
    attemptedQuery: '?security-acceptance-frame-navigation=blocked',
    finalUrl: 'about:blank',
    blocked: true,
  });
  assert.equal(result.permissions.notifications, 'denied');
  assert.equal(result.permissions.geolocation, 'denied');
  assert.equal(result.permissions.displayCapture.apiAvailable, true);
  assert.equal(result.permissions.displayCapture.granted, false);
  assert.equal(result.permissions.displayCapture.trackCount, 0);
  assert.equal(result.permissions.displayCapture.errorName, 'NotAllowedError');
  const screenshot = await readFile(join(artifactRoot, 'workbench-1366x768.png'));
  assert.deepEqual(result.screenshot, {
    file: 'workbench-1366x768.png',
    width: 1366,
    height: 768,
    bytes: screenshot.length,
  });
  assert.equal(result.runtime.electron, '44.1.1');
  assert.equal(result.runtime.platform, 'win32');
  assert.equal(result.runtime.arch, 'x64');
  assert.deepEqual(Object.keys(result.sourceSha256).sort(), evidenceSources.toSorted());

  for (const relativePath of evidenceSources) {
    const source = await readFile(join(repoRoot, relativePath));
    const canonicalSource = source.toString('utf8').replace(/\r\n/g, '\n');
    const digest = createHash('sha256').update(canonicalSource).digest('hex');
    assert.equal(result.sourceSha256[relativePath], digest, `${relativePath} evidence is stale`);
  }
});

test('T01.2 security screenshot has the checked production content size', async () => {
  const png = await readFile(join(artifactRoot, 'workbench-1366x768.png'));
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(png.subarray(12, 16).toString('ascii'), 'IHDR');
  assert.deepEqual(
    { width: png.readUInt32BE(16), height: png.readUInt32BE(20) },
    { width: 1366, height: 768 },
  );
});

test('T01.2 remains complete with passing security evidence as later stages advance', async () => {
  const result = JSON.parse(
    await readFile(join(artifactRoot, 'security-acceptance.json'), 'utf8'),
  );
  const taskBook = await readFile(
    join(repoRoot, 'docs', '产品设计与分阶段任务书.md'),
    'utf8',
  );
  const marksT012Complete =
    /\| T01\.2 \| 安全窗口配置 \| \*\*已完成/.test(taskBook);

  assert.equal(marksT012Complete, result.status === 'passed');
  if (marksT012Complete) {
    assert.match(taskBook, /\| T01\.2 \| 安全窗口配置 \| \*\*已完成/);
  }
});
