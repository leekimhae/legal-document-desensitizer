// Catches a hidden native passphrase dialog while its bridge awaits an answer.
// The spawn observer forwards the real arguments and child unchanged; all
// visibility and cancellation readings come from the actual owned native PID.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const python = process.env.CASE_REDACTOR_TEST_PYTHON ?? join(root, '.runtime/python/python.exe');
const helper = join(root, 'tests/product/fixtures/observe-owned-secret-prompt.py');
const executable = join(root, 'out/native/SecretPrompt.exe');
const childProcesses = createRequire(import.meta.url)('node:child_process');
const originalSpawn = childProcesses.spawn;
const deadline = (promise, milliseconds) => {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error('OWNED_PROMPT_TEST_DEADLINE')), milliseconds);
  })]).finally(() => clearTimeout(timer));
};
const pidExists = pid => {
  try { process.kill(pid, 0); return true; }
  catch (error) { if (error.code === 'ESRCH') return false; throw error; }
};

async function observeAndClose(pid) {
  const child = originalSpawn(python, [helper, '--pid', String(pid)], {
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '', stderr = '', closed = false;
  child.stdout.setEncoding('utf8'); child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.setEncoding('utf8'); child.stderr.on('data', chunk => { stderr += chunk; });
  const done = new Promise((accept, reject) => {
    child.once('error', reject);
    child.once('close', code => { closed = true; accept(code); });
  });
  try {
    assert.equal(await deadline(done, 8000), 0, `owned-PID observer failed: ${stderr}`);
    assert.equal(stderr, '');
    return JSON.parse(stdout.trim());
  } finally {
    if (!closed) { child.kill(); await deadline(done.catch(() => undefined), 3000); }
  }
}

test('native passphrase bridge shows two sequential prompts and cancels both without secret bytes or residue',
  { skip: process.platform !== 'win32', timeout: 30000 }, async t => {
    const beforeSha256 = createHash('sha256').update(await readFile(executable)).digest('hex');
    const owned = [];
    childProcesses.spawn = (...args) => {
      const child = originalSpawn(...args);
      if (basename(String(args[0])).toLowerCase() === 'secretprompt.exe') {
        const entry = { child, pid: child.pid, closed: false, stdout: '', stderrBytes: 0,
          secretChannelBytes: 0, errors: [], forcedKill: false };
        child.stdout.setEncoding('utf8'); child.stdout.on('data', chunk => { entry.stdout += chunk; });
        child.stderr.on('data', chunk => { entry.stderrBytes += chunk.length; });
        child.stdio[3].on('data', chunk => { entry.secretChannelBytes += chunk.length; });
        child.on('error', error => entry.errors.push(error.code ?? error.name));
        entry.done = new Promise(accept => child.once('close', (code, signal) => {
          entry.closed = true; accept({ code, signal });
        }));
        owned.push(entry);
      }
      return child;
    };
    syncBuiltinESMExports();
    const observations = [];
    try {
      const { nativeSecretPrompt } = await import('../../desktop/electron/case/secret-prompt.ts');
      for (let index = 0; index < 2; index++) {
        const owner = new AbortController();
        const start = owned.length;
        const result = nativeSecretPrompt({ signal: owner.signal });
        result.catch(() => undefined);
        const entry = owned[start];
        let observed, bridgeResult, exit;
        try {
          assert.ok(entry?.pid, 'the production bridge must spawn its own native prompt');
          observed = await observeAndClose(entry.pid);
          bridgeResult = await deadline(result, 5000);
          if (Buffer.isBuffer(bridgeResult)) bridgeResult.fill(0);
          exit = await deadline(entry.done, 3000);
        } finally {
          if (entry && !entry.closed) {
            owner.abort();
            try { await deadline(entry.done, 3000); }
            catch { entry.forcedKill = true; entry.child.kill(); await deadline(entry.done, 3000); }
          }
        }
        observations.push({ index: index + 1, pid: entry.pid, observation: observed,
          bridgeResult, exit, stderrBytes: entry.stderrBytes, secretChannelBytes: entry.secretChannelBytes,
          forcedKill: entry.forcedKill, errors: entry.errors, pidStillPresent: pidExists(entry.pid),
          publicReply: JSON.parse(entry.stdout.trim()) });
      }
    } finally {
      childProcesses.spawn = originalSpawn;
      syncBuiltinESMExports();
      for (const entry of owned) if (!entry.closed) {
        entry.forcedKill = true; entry.child.kill(); await deadline(entry.done, 3000);
      }
    }
    const afterSha256 = createHash('sha256').update(await readFile(executable)).digest('hex');
    t.diagnostic(JSON.stringify({ beforeSha256, afterSha256, observations }));
    assert.equal(afterSha256, beforeSha256, 'the visibility test must not rebuild or modify the native binary');
    assert.equal(observations.length, 2);
    for (const item of observations) {
      assert.equal(item.observation.pid, item.pid);
      assert.equal(item.observation.secretInputPerformed, false);
      assert.equal(item.observation.windows.length, 1, `prompt ${item.index} must own exactly one dialog`);
      assert.equal(item.observation.windows[0].closePosted, true);
      assert.equal(item.bridgeResult, null, 'normal close must reach the real bridge as cancellation');
      assert.deepEqual(item.exit, { code: 3, signal: null });
      assert.deepEqual(item.publicReply, { ok: false, code: 'CANCELLED' });
      assert.equal(item.stderrBytes, 0);
      assert.equal(item.secretChannelBytes, 0, 'cancelling must send no secret frame');
      assert.equal(item.forcedKill, false);
      assert.deepEqual(item.errors, []);
      assert.equal(item.pidStillPresent, false);
      assert.equal(item.observation.windows[0].visible, true,
        `prompt ${item.index} exists but is hidden; the lawyer must be able to see the native dialog`);
    }
  });
