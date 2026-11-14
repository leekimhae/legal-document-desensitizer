import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import electron from 'electron';

test('the normal parsing panel displays quality reasons and the original OCR error in every result surface', { timeout: 60000 }, async () => {
  const directory = resolve('artifacts/WB-08/route-fallback-ui');
  await mkdir(directory, { recursive: true });
  const { build } = await import('vite');
  await build({ configFile: false, logLevel: 'error', esbuild: { jsx: 'automatic' }, define: { 'process.env.NODE_ENV': '"production"' },
    build: { outDir: directory, emptyOutDir: false, lib: { entry: resolve('tests/product/fixtures/route-fallback-browser.tsx'), name: 'FallbackUi', formats: ['iife'], fileName: () => 'panel.js', cssFileName: 'panel' } } });
  await writeFile(resolve(directory, 'index.html'), '<html lang="zh-CN"><head><meta charset="utf-8"><link rel="stylesheet" href="panel.css"></head><body><div id="root"></div><script src="panel.js"></script></body></html>');
  const result = await new Promise((done, reject) => {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [resolve('tests/product/fixtures/parsing-batch-electron.cjs'), directory], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    const timer = setTimeout(() => { child.kill(); reject(Error('Fallback UI timeout')); }, 45000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', code => { clearTimeout(timer); done({ code, output }); });
  });
  await writeFile(resolve(directory, 'process.log'), result.output);
  assert.equal(result.code, 0, result.output);
  assert.match(result.output, /batch-ui-passed/u);
});
