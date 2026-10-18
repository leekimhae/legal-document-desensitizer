import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import electron from 'electron';

test('novice tools stay mounted, force busy feedback visible and keep final preview reachable', { timeout: 45000 }, async () => {
  const directory = resolve('artifacts/WB-08/novice-ui-disclosure');
  await mkdir(directory, { recursive: true });
  const { build } = await import('vite');
  await build({ configFile: false, logLevel: 'error', esbuild: { jsx: 'automatic' }, define: { 'process.env.NODE_ENV': '"production"' },
    build: { outDir: directory, emptyOutDir: false, lib: { entry: resolve('tests/product/fixtures/wb08-layout-browser.tsx'),
      name: 'NoviceUi', formats: ['iife'], fileName: () => 'panel.js', cssFileName: 'panel' } } });
  await writeFile(resolve(directory, 'index.html'), '<html lang="zh-CN"><head><meta charset="utf-8"><link rel="stylesheet" href="panel.css"></head><body><div id="root"></div><script src="panel.js"></script></body></html>');
  const result = await new Promise((done, reject) => {
    const environment = { ...process.env }; delete environment.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [resolve('tests/product/fixtures/novice-ui-electron.cjs'), directory], {
      env: environment, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', data => { output += data; }); child.stderr.on('data', data => { output += data; });
    const timer = setTimeout(() => { child.kill(); reject(new Error(`Novice UI timeout: ${output}`)); }, 35000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', code => { clearTimeout(timer); done({ code, output }); });
  });
  await writeFile(resolve(directory, 'latest-process.log'), result.output);
  assert.equal(result.code, 0, result.output);
  assert.match(result.output, /novice-disclosure-ui-passed/);
});
