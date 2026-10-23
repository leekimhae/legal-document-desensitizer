import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import electron from 'electron';

test('real App populated final preview, safe page and authorized long text remain reachable in soft cards',
  { timeout: 90000 }, async () => {
    const parent = resolve('.task-work/WB08-UI-INTEGRATION-20261023/populated');
    await mkdir(parent, { recursive: true });
    const directory = await mkdtemp(join(parent, 'run-'));
    const sources = ['desktop/renderer/src/App.tsx', 'desktop/renderer/src/styles.css',
      'desktop/renderer/src/RegionPlanPanel.tsx', 'desktop/renderer/src/ImageRegionPanel.tsx',
      'desktop/renderer/src/ReleasePanel.tsx', 'desktop/renderer/src/region.css',
      'desktop/renderer/src/release.css', 'tests/product/fixtures/preview-case.mjs',
      'tests/product/fixtures/preview-cleared-receipt.json', 'tests/product/wb08-ui-populated.test.mjs',
      'tests/product/fixtures/wb08-ui-populated-browser.tsx',
      'tests/product/fixtures/wb08-ui-populated-electron.cjs'];
    const bindings = await Promise.all(sources.map(async path => ({
      path, sha256: createHash('sha256').update(await readFile(path)).digest('hex'),
    })));
    await writeFile(join(directory, 'source-bindings.json'), JSON.stringify(bindings, null, 2));
    const { build } = await import('vite');
    await build({ configFile: false, logLevel: 'error', esbuild: { jsx: 'automatic' },
      define: { 'process.env.NODE_ENV': '"production"' },
      build: { outDir: directory, emptyOutDir: false, lib: {
        entry: resolve('tests/product/fixtures/wb08-ui-populated-browser.tsx'),
        name: 'Wb08Populated', formats: ['iife'], fileName: () => 'populated.js', cssFileName: 'populated',
      } } });
    await writeFile(join(directory, 'index.html'), '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="populated.css"></head><body><div id="root"></div><script src="populated.js"></script></body></html>');
    const result = await new Promise((done, reject) => {
      const environment = { ...process.env }; delete environment.ELECTRON_RUN_AS_NODE;
      const child = spawn(electron, [resolve('tests/product/fixtures/wb08-ui-populated-electron.cjs'), directory], {
        env: environment, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      });
      let output = '';
      child.stdout.on('data', chunk => { output += chunk; });
      child.stderr.on('data', chunk => { output += chunk; });
      const timer = setTimeout(() => {
        child.kill(); reject(new Error('Populated UI timeout; output directory: ' + directory + '\n' + output));
      }, 75000);
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('close', code => { clearTimeout(timer); done({ code, output }); });
    });
    await writeFile(join(directory, 'process.log'), result.output);
    assert.equal(result.code, 0, directory + '\n' + result.output);
    const report = JSON.parse(await readFile(join(directory, 'populated-report.json'), 'utf8'));
    assert.equal(report.scope, 'real-app-populated-mock-ipc-layout-only');
    assert.equal(report.scenarios.length, 4);
    assert.deepEqual(report.failures, []);
    assert.equal(report.scenarios.every(item => item.state.unexpected.length === 0), true);
    console.log('Populated UI source-bound evidence: ' + directory);
  });