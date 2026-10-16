import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import electronPath from 'electron';

test('WB08 authorized reading preserves source repetitions and clears stale or refused content', { timeout: 60000 }, async () => {
  const { build } = await import('vite');
  const dir = resolve('artifacts/WB-08/ui-unified-fix-20261016/authorized-read');
  await mkdir(dir, { recursive: true });
  await build({ configFile: false, logLevel: 'error', esbuild: { jsx: 'automatic' },
    define: { 'process.env.NODE_ENV': '"production"' }, build: { outDir: dir,
      emptyOutDir: false, lib: { entry: resolve('tests/product/fixtures/wb08-authorized-read-browser.tsx'),
        name: 'WB08Read', formats: ['iife'], fileName: () => 'panel.js', cssFileName: 'panel' } } });
  await writeFile(resolve(dir, 'index.html'), '<html><head><meta charset="utf-8"><link rel="stylesheet" href="panel.css"></head><body><div id="root"></div><script src="panel.js"></script></body></html>');
  const output = await new Promise((done, reject) => {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electronPath, [resolve('tests/product/fixtures/wb08-authorized-read-electron.cjs'), dir],
      { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', value => { output += value; });
    child.stderr.on('data', value => { output += value; });
    const timer = setTimeout(() => { child.kill(); reject(Error(`WB08 read UI timeout: ${output}`)); }, 50000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', code => { clearTimeout(timer); if (code === 0) done(output); else reject(Error(`Electron exit ${code}: ${output}`)); });
  });
  assert.match(output, /wb08-authorized-read-passed/);
});
