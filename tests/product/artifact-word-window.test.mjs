import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'vite';
import electron from 'electron';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
test('normal production renderer/preload/restore IPC supports Word default, paste save, batch/folder, old choice and protected output', { timeout: 120000 }, async () => {
  const directory = resolve(process.env.WORD_EVIDENCE ?? 'artifacts/candidate-11-guide-word/window');
  await mkdir(directory, { recursive: true });
  // A separate bundle leaves production Main untouched. Only the install-root
  // locator is supplied so the same harness can run against the extracted ZIP.
  await build({ configFile: false, logLevel: 'error', plugins: [{ name: 'test-install-root',
    transform(code, id) {
      const path = id.replaceAll('\\', '/');
      if (path.endsWith('/sidecar/service.ts')) return code.replace(/export function installationRoot\(\)(?::\s*string)?\s*\{[\s\S]*?\n\}/, 'export function installationRoot() { return process.env.WORD_TEST_INSTALL; }');
      if (path.endsWith('/paths/native-broker.ts')) return code.replace(/function binaryPath\(\)(?::\s*string)?\s*\{[\s\S]*?\n\}/, "function binaryPath() { return process.env.WORD_TEST_INSTALL + '/out/native/PathBroker.exe'; }");
    } }],
    build: { outDir: directory, emptyOutDir: false, lib: { entry: resolve('desktop/electron/restore/register.ts'), formats: ['es'], fileName: () => 'register.mjs' },
      rollupOptions: { external: ['electron', /^node:/] } } });
  const env = { ...process.env, WORD_TEST_INSTALL: resolve(process.env.WORD_TEST_INSTALL ?? '.'), WORD_EVIDENCE: directory };
  delete env.ELECTRON_RUN_AS_NODE;
  const exe = process.env.WORD_TEST_INSTALL ? resolve(process.env.WORD_TEST_INSTALL, 'runtime/electron/electron.exe') : electron;
  const child = spawn(exe, [resolve('tests/product/fixtures/artifact-word-window.cjs')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = ''; child.stdout.on('data', d => output += d); child.stderr.on('data', d => output += d);
  const timer = setTimeout(() => child.kill(), 100000);
  const code = await new Promise((done, reject) => { child.once('error', reject); child.once('close', done); }); clearTimeout(timer);
  assert.equal(code, 0, output); assert.match(output, /WORD-WINDOW-OK/);
});
