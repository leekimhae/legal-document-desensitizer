import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, readdir, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve, isAbsolute } from 'node:path';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';

const moduleUrl = new URL('../../desktop/electron/workspace/atomic-file.ts', import.meta.url);
test('readers only see complete old/new JSON; immutable targets cannot be replaced; failed writes leave no temp', async (t) => {
  const { atomicWrite } = await import(moduleUrl);
  const root = await mkdtemp(join(tmpdir(), 't021-atomic-'));
  t.after(async () => { const child = relative(resolve(tmpdir()), resolve(root)); assert.ok(!isAbsolute(child) && child.startsWith('t021-atomic-') && !child.includes('..')); await rm(root, { recursive: true, force: true }); });
  const file = join(root, 'current.json'); const old = JSON.stringify({ n: 1, data: 'a'.repeat(100000) }); const next = JSON.stringify({ n: 2, data: 'b'.repeat(100000) });
  await atomicWrite(file, old, 'create');
  let reading = true; let observations = 0;
  const reader = (async () => { while (reading) { assert.ok([old, next].includes(await readFile(file, 'utf8'))); observations++; } })();
  try {
    for (let i = 0; i < 12; i++) {
      try { await atomicWrite(file, i % 2 ? old : next, 'replace'); }
      catch (error) { assert.equal(process.platform, 'win32'); assert.ok(['EPERM', 'EACCES', 'EBUSY'].includes(error.code)); }
    }
  } finally { reading = false; await reader; }
  // A continuously open Windows reader may block replacement. Once released, commit succeeds.
  await atomicWrite(file, next, 'replace');
  assert.equal(await readFile(file, 'utf8'), next);
  assert.ok(observations > 0);
  const before = await readFile(file);
  await assert.rejects(atomicWrite(file, 'overwrite', 'create'));
  assert.deepEqual(await readFile(file), before);
  await mkdir(join(root, 'blocked'));
  await assert.rejects(atomicWrite(join(root, 'blocked'), 'bad', 'replace'));
  assert.deepEqual((await readdir(root)).sort(), ['blocked', 'current.json']);
});

test('failed flush never commits new bytes and removes its temporary file', async (t) => {
  const { atomicWrite } = await import(moduleUrl);
  const root = await mkdtemp(join(tmpdir(), 't021-flush-'));
  const path = join(root, 'current.json');
  await atomicWrite(path, '{"old":true}', 'create');
  const realOpen = fs.open;
  try {
    t.mock.method(fs, 'open', async (...args) => {
      const handle = await realOpen(...args);
      if (args[1] === 'wx') handle.sync = async () => { throw Error('injected flush failure'); };
      return handle;
    });
    syncBuiltinESMExports();
    await assert.rejects(atomicWrite(path, '{"new":true}', 'replace'), /injected flush failure/);
    assert.equal(await readFile(path, 'utf8'), '{"old":true}');
    assert.deepEqual(await readdir(root), ['current.json']);
  } finally {
    t.mock.restoreAll(); syncBuiltinESMExports();
    const child = relative(resolve(tmpdir()), resolve(root));
    assert.ok(!isAbsolute(child) && child.startsWith('t021-flush-') && !child.includes('..'));
    await rm(root, { recursive: true, force: true });
  }
});
