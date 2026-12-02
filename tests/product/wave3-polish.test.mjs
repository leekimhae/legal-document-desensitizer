import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { cachedRecognition, clearRecognitionCache, rememberRecognitionCache,
  rememberSingleRetry, singleRetryBatch, RECOGNITION_CACHE_LIMIT } from '../../desktop/renderer/src/recognition-cache.ts';
import { buildPortableLauncher } from '../../tools/windows/build-portable-launcher.mjs';
import { EXCLUSIONS, FORBIDDEN_ENTRY_PATTERNS } from '../../tools/portable/profile.mjs';

const empty = { documents: [], routes: [] };
test('recognition cache evicts workspace and its retry overrides together; removal is case-exact', () => {
  clearRecognitionCache();
  for (let i = 0; i <= RECOGNITION_CACHE_LIMIT; i++) {
    rememberRecognitionCache(`case-${i}`, empty);
    rememberSingleRetry(`case-${i}`, 'same-material', `batch-${i}`);
  }
  assert.equal(cachedRecognition('case-0'), undefined);
  assert.equal(singleRetryBatch('case-0', 'same-material'), undefined);
  assert.equal(singleRetryBatch('case-1', 'same-material'), 'batch-1');
  clearRecognitionCache('case-1');
  assert.equal(singleRetryBatch('case-1', 'same-material'), undefined);
  assert.equal(singleRetryBatch('case-10', 'same-material'), 'batch-10');
  rememberRecognitionCache('case-2', empty);
  for (let i = 0; i <= 1024; i++) rememberSingleRetry('case-2', `m-${i}`, 'b');
  assert.equal(singleRetryBatch('case-2', 'm-0'), undefined);
  assert.equal(singleRetryBatch('case-2', 'm-1024'), 'b');
  clearRecognitionCache();
  assert.equal(cachedRecognition('case-10'), undefined);
  assert.equal(singleRetryBatch('case-10', 'same-material'), undefined);
});

test('remove absent MarkItDown source exclusions without weakening legacy payload guards', () => {
  const sourceRule = EXCLUSIONS.find(rule => rule.id === 'legacy-ocr-backend');
  assert.ok(!sourceRule.pattern.test('python-core/desensitizer_core/markitdown_runtime.py'));
  assert.ok(sourceRule.pattern.test('python-core/desensitizer_core/mineru_adapter.py'));
  for (const residue of ['.runtime/markitdown-0.1.7/python.exe', 'mammoth/__init__.py',
    '.runtime/mineru-3.4.5-cpu/python/python.exe', '.runtime/paddleocr-cpu/python/Lib/site-packages/torch/core.py']) {
    assert.ok(FORBIDDEN_ENTRY_PATTERNS.some(rule => rule.pattern.test(residue)), residue);
  }
});

test('actual native launcher displays the portable script Chinese missing-manifest error',
  { skip: process.platform !== 'win32', timeout: 45000 }, t => {
    const root = mkdtempSync(join(tmpdir(), 'candidate11-启动失败-'));
    t.after(() => { assert.equal(dirname(resolve(root)), resolve(tmpdir())); rmSync(root, { recursive: true, force: true }); });
    mkdirSync(join(root, 'tools')); mkdirSync(join(root, 'runtime/electron'), { recursive: true });
    buildPortableLauncher({ outDir: root });
    const launcher = join(root, '材料脱敏助手.exe');
    renameSync(join(root, 'PortableLauncher.exe'), launcher);
    // A standalone real Node runtime exercises the unmodified JS error path;
    // this test does not claim a healthy Electron launch or independent guest.
    copyFileSync(process.execPath, join(root, 'runtime/electron/electron.exe'));
    copyFileSync('tools/portable/portable-start.mjs', join(root, 'tools/portable-start.mjs'));
    const direct = spawnSync(process.execPath, [join(root, 'tools/portable-start.mjs')], { encoding: 'utf8' });
    assert.equal(direct.status, 2); assert.match(direct.stderr, /包不完整.*请重新解压/);
    const probe = spawnSync('pwsh', ['-NoProfile', '-File', resolve('tests/product/fixtures/portable-error-dialog.ps1'),
      '-Launcher', launcher], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
    assert.equal(probe.error, undefined); assert.equal(probe.status, 0, probe.stderr);
    const result = JSON.parse(probe.stdout.trim());
    assert.equal(result.exitCode, 2);
    assert.match(result.text, /启动失败[\s\S]*包不完整.*请重新解压/);
    assert.doesNotMatch(result.text, /退出码：2/);
  });
