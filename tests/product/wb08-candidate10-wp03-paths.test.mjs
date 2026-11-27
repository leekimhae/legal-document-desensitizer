import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildPathBroker } from '../../tools/windows/build-path-broker.mjs';
import { buildSecretPrompt } from '../../tools/windows/build-secret-prompt.mjs';
import { launcherCommand, selfCheckCommand } from '../../tools/portable/build-portable.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const tempDirs = [];

after(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

test('WP-03: native host builders embed Win32 longPathAware manifest into built PE binaries', () => {
  const outDir = mkdtempSync(join(tmpdir(), 'c10-wp03-native-'));
  tempDirs.push(outDir);

  buildPathBroker({ outDir, rootDir: ROOT });
  buildSecretPrompt({ outDir, rootDir: ROOT });

  for (const exe of ['PathBroker.exe', 'SecretPrompt.exe']) {
    const peBytes = readFileSync(join(outDir, exe)).toString('latin1');
    assert.ok(peBytes.includes('longPathAware'), `${exe} must embed longPathAware Win32 manifest`);
  }
});

test('WP-03: portable launcher uses UTF-8 codepage and allows non-ASCII/Chinese install paths', () => {
  assert.match(launcherCommand(), /chcp 65001 >nul/);
  assert.match(selfCheckCommand(), /chcp 65001 >nul/);

  const startSrc = readFileSync(resolve(ROOT, 'tools/portable/portable-start.mjs'), 'utf8');
  assert.equal(startSrc.includes('OCR 安装路径必须只含 ASCII 字符'), false);

  const adapterSrc = readFileSync(resolve(ROOT, 'python-core/desensitizer_core/paddle_adapter.py'), 'utf8');
  assert.match(adapterSrc, /def _native_safe_dir\(/);
  assert.match(adapterSrc, /GetShortPathNameW/);
  assert.equal(adapterSrc.includes('not str(RUNTIME).isascii()'), false);
});
