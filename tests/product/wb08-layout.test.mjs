import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import electron from 'electron';

test('Demo4 soft cards preserve real panels, navigation, case context and scrollable layout', { timeout: 90000 }, async () => {
  const directory = resolve('.task-work/WB08-UI-INTEGRATION-20261023/layout');
  await mkdir(directory, { recursive: true });
  const { build } = await import('vite');
  await build({ configFile: false, logLevel: 'error', esbuild: { jsx: 'automatic' },
    define: { 'process.env.NODE_ENV': '"production"' },
    build: { outDir: directory, emptyOutDir: false, lib: {
      entry: resolve('tests/product/fixtures/wb08-layout-browser.tsx'), name: 'Wb08Layout',
      formats: ['iife'], fileName: () => 'layout.js', cssFileName: 'layout',
    } } });
  await writeFile(resolve(directory, 'index.html'), '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="layout.css"></head><body><div id="root"></div><script src="layout.js"></script></body></html>');
  const result = await new Promise((done, reject) => {
    const environment = { ...process.env }; delete environment.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [resolve('tests/product/fixtures/wb08-layout-electron.cjs'), directory], {
      env: environment, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; }); child.stderr.on('data', chunk => { output += chunk; });
    const timer = setTimeout(() => { child.kill(); reject(new Error('Soft cards layout window timeout')); }, 75000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', code => { clearTimeout(timer); done({ code, output }); });
  });
  await writeFile(resolve(directory, 'latest-process.log'), result.output);
  assert.equal(result.code, 0, result.output);
  const report = JSON.parse(await readFile(resolve(directory, 'layout-report.json'), 'utf8'));
  assert.equal(report.scope, 'local-electron-mock-ipc-layout-only');
  assert.equal(report.design, 'demo4-soft-cards');
  assert.equal(report.scenarios.length, 36);
  assert.deepEqual(report.navigationWrites, []);
  assert.deepEqual(report.failures, []);
});
