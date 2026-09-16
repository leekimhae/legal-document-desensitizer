import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

test('window boundary stays local and isolated', async () => {
  const mainSource = await readFile(join(repoRoot, 'desktop/electron/main.ts'), 'utf8');
  const windowSource = await readFile(join(repoRoot, 'desktop/electron/window.ts'), 'utf8');

  for (const rule of [
    'contextIsolation: true',
    'sandbox: true',
    'nodeIntegration: false',
    'webSecurity: true',
    'webviewTag: false',
  ]) {
    assert.ok(windowSource.includes(rule), `missing BrowserWindow rule: ${rule}`);
  }
  assert.match(mainSource, /rendererPath:\s*join\(__dirname, '\.\.\/renderer\/index\.html'\)/);
  assert.match(windowSource, /loadFile\(options\.rendererPath\)/);
  assert.doesNotMatch(windowSource, /child_process|https?:\/\//);
});

test('fixed Electron smoke reports one ready record after the renderer loads', async () => {
  const mainSource = await readFile(join(repoRoot, 'desktop/electron/main.ts'), 'utf8');

  for (const token of [
    "process.env.T011_SMOKE === '1'",
    'did-finish-load',
    't01.1-ready',
    'ELECTRON_RENDERER_URL',
    "'development'",
    "'production'",
    'JSON.stringify',
  ]) {
    assert.ok(mainSource.includes(token), `missing bounded smoke behavior: ${token}`);
  }
  assert.doesNotMatch(mainSource, /child_process|https?:\/\/|process\.argv/);
});
