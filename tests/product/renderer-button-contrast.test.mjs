import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import electronPath from 'electron';

async function runButtonContrast(extraArgs = []) {
  const { build } = await import('vite');
  await mkdir('.task-work', { recursive: true });
  const output = await mkdtemp(resolve('.task-work/renderer-button-contrast-'));
  await build({ configFile: false, logLevel: 'error', esbuild: { jsx: 'automatic' },
    define: { 'process.env.NODE_ENV': '"production"' },
    build: { outDir: output, emptyOutDir: false, lib: {
      entry: resolve('tests/product/fixtures/button-contrast-browser.tsx'),
      name: 'ButtonContrast', formats: ['iife'], fileName: () => 'panel.js', cssFileName: 'panel',
    } } });
  await writeFile(join(output, 'index.html'), '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><link rel="stylesheet" href="panel.css"></head><body><div id="root"></div><script src="panel.js"></script></body></html>');
  const log = await new Promise((done, reject) => {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electronPath, [resolve('tests/product/fixtures/button-contrast-electron.cjs'), output, ...extraArgs],
      { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    child.stdout.on('data', data => { text += data; });
    child.stderr.on('data', data => { text += data; });
    const timer = setTimeout(() => { child.kill(); reject(new Error(`Button contrast timeout: ${text}`)); }, 45_000);
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', code => { clearTimeout(timer); if (code === 0) done(text); else reject(new Error(`Electron exit ${code}: ${text}`)); });
  });
  const report = JSON.parse(await readFile(join(output, 'computed-styles.json'), 'utf8'));
  return { output, report, log };
}

test('renderer button states keep white text readable in the production soft-card cascade', { timeout: 60_000 }, async () => {
  const { output, report, log } = await runButtonContrast();
  assert.ok(report.checks.length >= 35, 'all button states must be measured');
  assert.equal(report.failures.length, 0, `${report.failures.length} failures; report: ${output}; ${JSON.stringify(report.failures.slice(0, 3))}`);
  assert.match(log, /button-contrast-passed/);
  console.log(`Button contrast report and screenshot: ${output}`);
});

test('renderer work-area action hover and nested selection text stay readable', { timeout: 60_000 }, async () => {
  const { output, report, log } = await runButtonContrast(['--supplemental']);
  assert.ok(report.checks.length >= 30, 'supplemental work-area states must be measured');
  assert.equal(report.failures.length, 0, `${report.failures.length} failures; report: ${output}; ${JSON.stringify(report.failures.slice(0, 3))}`);
  assert.match(log, /button-contrast-passed/);
  console.log(`Supplemental work-area contrast report: ${output}`);
});
