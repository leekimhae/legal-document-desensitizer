import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import electronPath from 'electron';
import { createOwnedTestRoot } from '../../tools/regression/owned-test-temp.mjs';

async function runFixture(mode, verify) {
  const owned = await createOwnedTestRoot(`wb08-authorized-read-${mode}-`);
  try {
    await runInDirectory(owned.path, mode, verify);
  } finally {
    await owned.remove({ recursive: true });
  }
}

async function runInDirectory(dir, mode, verify) {
  const { build } = await import('vite');
  await build({ configFile: false, logLevel: 'error', esbuild: { jsx: 'automatic' },
    define: { 'process.env.NODE_ENV': '"production"' }, build: { outDir: dir,
      emptyOutDir: false, lib: { entry: resolve('tests/product/fixtures/wb08-authorized-read-browser.tsx'),
        name: 'WB08Read', formats: ['iife'], fileName: () => 'panel.js', cssFileName: 'panel' } } });
  await writeFile(resolve(dir, 'index.html'), '<html><head><meta charset="utf-8"><link rel="stylesheet" href="panel.css"></head><body><div id="root"></div><script src="panel.js"></script></body></html>');
  const exit = await new Promise((done, reject) => {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electronPath, [resolve('tests/product/fixtures/wb08-authorized-read-electron.cjs'), dir, mode],
      { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', value => { output += value; });
    child.stderr.on('data', value => { output += value; });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, 50000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', (code, signal) => { clearTimeout(timer); done({ code, signal, timedOut, output }); });
  });
  assert.equal(exit.timedOut, false, exit.output);
  assert.equal(exit.signal, null, exit.output);
  const receipt = JSON.parse(await readFile(resolve(dir, 'capture.json'), 'utf8').catch(error => {
    throw Error(`WB08 capture receipt unavailable: ${JSON.stringify(exit)}`, { cause: error });
  }));
  const browser = JSON.parse(await readFile(resolve(dir, 'result.json'), 'utf8').catch(error => {
    throw Error(`WB08 browser receipt unavailable: ${JSON.stringify({ receipt, exit })}`, { cause: error });
  }));
  assert.equal(browser.status, 'passed', JSON.stringify({ browser, exit }));
  assert.equal(browser.checks.length, 37);
  console.log(`WB08 authorized read ${mode} browser=${browser.checks.length} exit=${exit.code} ${exit.output.trim()}`);
  assert.equal(receipt.windowClosed, true);
  assert.equal(receipt.cleanupError, undefined);
  assert.match(receipt.electron, /^\d+\.\d+\.\d+/u);
  assert.ok(receipt.os);
  const screenshot = resolve(dir, 'authorized-read.png');
  await verify(exit, receipt, screenshot);
}

async function assertPng(exit, receipt, screenshot) {
  assert.equal(exit.code, 0, exit.output);
  assert.match(exit.output, /wb08-authorized-read-passed/u);
  assert.equal(receipt.error, null);
  assert.equal(receipt.attempts, receipt.vizErrors.length + 1);
  const png = await readFile(screenshot);
  assert.ok(png.length > 1000);
  assert.deepEqual(png.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  assert.equal(png.toString('ascii', 12, 16), 'IHDR');
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
  assert.ok(width > 0 && height > 0);
  assert.deepEqual(receipt.png, {
    bytes: png.length, width, height, sha256: createHash('sha256').update(png).digest('hex'),
  });
  console.log(`WB08 authorized read PNG ${JSON.stringify(receipt.png)}`);
}

test('WB08 authorized reading preserves source repetitions and clears stale or refused content', { timeout: 60000 }, async () => {
  await runFixture('normal', assertPng);
});

test('WB08 authorized reading captures the real page after a transient Viz failure', { timeout: 60000 }, async () => {
  await runFixture('transient', async (exit, receipt, screenshot) => {
    assert.ok(receipt.vizErrors.length >= 1);
    assert.equal(receipt.vizErrors[0].message, 'UnknownVizError');
    await assertPng(exit, receipt, screenshot);
  });
});

test('WB08 authorized reading keeps the original persistent Viz error and closes the window', { timeout: 60000 }, async () => {
  await runFixture('persistent', async (exit, receipt, screenshot) => {
    assert.equal(exit.code, 1, exit.output);
    assert.doesNotMatch(exit.output, /wb08-authorized-read-passed/u);
    assert.equal(receipt.error.phase, 'capture');
    assert.equal(receipt.error.message, 'UnknownVizError');
    assert.deepEqual(receipt.error.stack, receipt.vizErrors[0].stack);
    assert.match(receipt.error.stack, /injected attempt 1/u);
    assert.equal(receipt.vizErrors.length, 3);
    assert.equal(receipt.png, null);
    await assert.rejects(readFile(screenshot), { code: 'ENOENT' });
  });
});
